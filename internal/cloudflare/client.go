package cloudflare

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strings"
	"time"

	"tunflare/internal/crypto"
)

type (
	M     = map[string]any
	Error struct {
		Status        int
		Code, Message string
		Details       any
	}
)

func (e *Error) Error() string  { return e.Message }
func Invalid(msg string) error  { return &Error{400, "VALIDATION_ERROR", msg, M{}} }
func Upstream(msg string) error { return &Error{502, "UPSTREAM_ERROR", msg, M{}} }
func Readonly() error {
	return &Error{422, "LOCAL_CONFIG_READONLY", "仅支持远程托管的可写配置", M{}}
}
func Str(m M, k string) string { s, _ := m[k].(string); return s }
func Obj(v any) M              { m, _ := v.(M); return m }
func Array(v any) []any        { a, _ := v.([]any); return a }
func JSON(v any) []byte        { b, _ := json.Marshal(v); return b }

var accountID = regexp.MustCompile("^[a-fA-F0-9]{32}$")

func ValidAccount(s string) bool { return accountID.MatchString(s) }

var validID = regexp.MustCompile("^[a-zA-Z0-9_-]{1,128}$")

func Valid(s string) bool { return validID.MatchString(s) }

type Key struct{ Account, Tunnel string }

func (k Key) Path() string { return "/accounts/" + k.Account + "/cfd_tunnel/" + k.Tunnel }

type Client struct {
	base, token string
	ProfileID   string
	http        *http.Client
	red         *crypto.Redactor
}

func New(base, token string, r *crypto.Redactor) *Client {
	return NewWithTransport(base, token, r, nil)
}

func NewWithTransport(base, token string, r *crypto.Redactor, transport http.RoundTripper) *Client {
	return &Client{
		base: strings.TrimRight(base, "/"), token: token,
		http: &http.Client{
			Timeout:       15 * time.Second,
			Transport:     transport,
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
		red: r,
	}
}

func (c *Client) Clean(s string) string { return c.red.CleanWith(s, c.token) }

func (c *Client) IsSecret(s string) bool {
	return s != "" && (s == c.token || c.red.IsSecret(s))
}

func (c *Client) ValidID(id string) bool { return Valid(id) && !c.IsSecret(id) }

func (c *Client) displayID(id string) string {
	if !c.ValidID(id) {
		return ""
	}
	return id
}

func (c *Client) Enum(value string, allowed ...string) string {
	if slices.Contains(allowed, value) && !c.IsSecret(value) {
		return value
	}
	return "unknown"
}

type pageInfo struct {
	Page    int
	Count   *int
	PerPage int
	Pages   int
	Total   int
}

type envelope struct {
	Success   bool
	HasResult bool
	Result    any
	ErrorCode int
	HasError  bool
	Info      pageInfo
}

func parseInt(v any) (int, bool) {
	n, ok := v.(json.Number)
	if !ok {
		return 0, false
	}
	i, err := n.Int64()
	if err != nil || i < -2147483648 || i > 2147483647 {
		return 0, false
	}
	return int(i), true
}

func parseEnvelope(v any) (envelope, bool) {
	m := Obj(v)
	if m == nil {
		return envelope{}, false
	}
	var res envelope
	if raw, exists := m["success"]; exists && raw != nil {
		b, ok := raw.(bool)
		if !ok {
			return envelope{}, false
		}
		res.Success = b
	}
	res.Result, res.HasResult = m["result"]
	if raw, exists := m["errors"]; exists && raw != nil {
		errs, ok := raw.([]any)
		if !ok {
			return envelope{}, false
		}
		if len(errs) > 0 {
			if e0 := Obj(errs[0]); e0 != nil {
				if code, ok := parseInt(e0["code"]); ok {
					res.ErrorCode, res.HasError = code, true
				}
			}
		}
	}
	if raw, exists := m["result_info"]; exists && raw != nil {
		info := Obj(raw)
		if info == nil {
			return envelope{}, false
		}
		for _, field := range []struct {
			key string
			dst *int
		}{
			{"page", &res.Info.Page},
			{"per_page", &res.Info.PerPage},
			{"total_pages", &res.Info.Pages},
			{"total_count", &res.Info.Total},
		} {
			if fv, ok := info[field.key]; ok && fv != nil {
				n, valid := parseInt(fv)
				if !valid {
					return envelope{}, false
				}
				*field.dst = n
			}
		}
		if fv, ok := info["count"]; ok && fv != nil {
			n, valid := parseInt(fv)
			if !valid {
				return envelope{}, false
			}
			res.Info.Count = &n
		}
	}
	return res, true
}

func (c *Client) request(ctx context.Context, method, path string, body any) (envelope, error) {
	var data []byte
	if raw, ok := body.(json.RawMessage); ok {
		data = raw
	} else if body != nil {
		data = JSON(body)
	}
	var res envelope
	req, e := http.NewRequestWithContext(ctx, method, c.base+path, bytes.NewReader(data))
	if e != nil {
		return res, Upstream("Cloudflare 地址无效")
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Content-Type", "application/json")
	resp, e := c.http.Do(req)
	if e != nil {
		return res, Upstream("Cloudflare 请求失败或超时")
	}
	defer func() { _ = resp.Body.Close() }()
	b, e := io.ReadAll(io.LimitReader(resp.Body, 16<<20+1))
	if e != nil || len(b) > 16<<20 {
		return res, Upstream("读取 Cloudflare 响应失败")
	}
	v, parse := Decode(b)
	if parse == nil {
		var ok bool
		res, ok = parseEnvelope(v)
		if !ok {
			parse = Upstream("Cloudflare 响应无效")
		}
	}
	if resp.StatusCode >= 200 && resp.StatusCode < 300 && parse == nil && res.Success && res.HasResult {
		return res, nil
	}
	code, status, msg := "UPSTREAM_ERROR", 502, "Cloudflare 请求失败"
	if resp.StatusCode == 403 || resp.StatusCode == 401 {
		code, status, msg = "UPSTREAM_PERMISSION_DENIED", 403, "Cloudflare 拒绝访问"
	}
	details := M{"upstream_status": resp.StatusCode}
	if res.HasError {
		details["upstream_code"] = res.ErrorCode
	}
	return res, &Error{status, code, msg, details}
}

func (c *Client) Do(ctx context.Context, method, path string, body, out any) error {
	res, e := c.request(ctx, method, path, body)
	if e != nil {
		return e
	}
	if out == nil {
		return nil
	}
	switch dst := out.(type) {
	case *M:
		if res.Result == nil {
			*dst = nil
			return nil
		}
		m := Obj(res.Result)
		if m == nil {
			return Upstream("Cloudflare 数据格式错误")
		}
		*dst = m
		return nil
	case *string:
		if res.Result == nil {
			*dst = ""
			return nil
		}
		s, ok := res.Result.(string)
		if !ok {
			return Upstream("Cloudflare 数据格式错误")
		}
		*dst = s
		return nil
	case *any:
		*dst = res.Result
		return nil
	}
	dec := json.NewDecoder(bytes.NewReader(JSON(res.Result)))
	dec.UseNumber()
	if dec.Decode(out) != nil {
		return Upstream("Cloudflare 数据格式错误")
	}
	return nil
}

func (c *Client) Get(ctx context.Context, path string) (M, error) {
	var m M
	e := c.Do(ctx, "GET", path, nil, &m)
	if e == nil && m == nil {
		e = Upstream("Cloudflare 返回空对象")
	}
	return m, e
}

type ListResult struct {
	Items    []M
	Complete bool
	Warning  string
}

func (c *Client) listPage(
	ctx context.Context,
	path string,
	query url.Values,
	page, perPage int,
) ([]M, envelope, error) {
	q := make(url.Values, len(query)+2)
	for k, v := range query {
		q[k] = v
	}
	q.Set("page", fmt.Sprint(page))
	q.Set("per_page", fmt.Sprint(perPage))
	r, e := c.request(ctx, "GET", path+"?"+q.Encode(), nil)
	if e != nil {
		return nil, r, e
	}
	var chunk []M
	if r.Result != nil {
		arr, ok := r.Result.([]any)
		if !ok {
			return nil, r, Upstream("分页响应无效")
		}
		chunk = make([]M, len(arr))
		for idx, elem := range arr {
			if elem == nil {
				continue
			}
			m := Obj(elem)
			if m == nil {
				return nil, r, Upstream("分页响应无效")
			}
			chunk[idx] = m
		}
	}
	i := r.Info
	if i.Page != 0 && i.Page != page || i.Pages < 0 || i.Total < 0 || i.PerPage < 0 {
		return nil, r, Upstream("分页响应无效")
	}
	return chunk, r, nil
}

func (c *Client) ListPage(ctx context.Context, path string, q url.Values, perPage int) ([]M, error) {
	rows, r, e := c.listPage(ctx, path, q, 1, perPage)
	if e != nil {
		return nil, e
	}
	if rows == nil {
		rows = []M{}
	}
	if len(rows) == 0 && (r.Info.Total > 0 || r.Info.Pages > 1) ||
		r.Info.Count != nil && *r.Info.Count != len(rows) {
		return nil, Upstream("分页响应无效")
	}
	return rows, nil
}

func (c *Client) List(ctx context.Context, path string, q url.Values) ([]M, error) {
	result, e := c.list(ctx, path, q, strictPages)
	if e != nil {
		return nil, e
	}
	if !result.Complete {
		return nil, Upstream("分页响应不完整")
	}
	return result.Items, nil
}

func (c *Client) ListTolerant(ctx context.Context, path string, q url.Values) (ListResult, error) {
	return c.list(ctx, path, q, displayPages)
}

type paginationMode uint8

const (
	strictPages paginationMode = iota
	displayPages
)

func (c *Client) list(ctx context.Context, path string, q url.Values, mode paginationMode) (ListResult, error) {
	const perPage = 50
	result := ListResult{Items: []M{}, Warning: "隧道列表响应不完整，请稍后刷新。"}
	seen := map[string]bool{}
	total, pages := 0, 0
	duplicate := false
	for page := 1; page <= 10000; page++ {
		chunk, r, e := c.listPage(ctx, path, q, page, perPage)
		if e != nil {
			return ListResult{}, e
		}
		i := r.Info
		total, pages = max(total, i.Total), max(pages, i.Pages)
		if chunk == nil {
			return result, nil
		}
		before := len(result.Items)
		for _, row := range chunk {
			key := Str(row, "id")
			if key == "" {
				key = string(JSON(row))
			}
			if seen[key] {
				duplicate = true
				continue
			}
			seen[key] = true
			result.Items = append(result.Items, row)
		}
		if i.Count != nil && *i.Count != len(chunk) {
			return result, nil
		}
		if duplicate && mode == strictPages || len(chunk) > 0 && len(result.Items) == before {
			return result, nil
		}
		effectivePerPage := perPage
		if i.PerPage > 0 {
			effectivePerPage = i.PerPage
		}
		more := page < i.Pages ||
			i.Pages == 0 && (len(result.Items) < i.Total || i.Total == 0 && len(chunk) >= effectivePerPage)
		if len(chunk) > 0 && more {
			continue
		}
		if duplicate || page < pages || len(result.Items) < total || len(chunk) == 0 && page > 1 && page == pages {
			return result, nil
		}
		result.Complete = true
		result.Warning = ""
		return result, nil
	}
	return result, nil
}

func (c *Client) Remote(ctx context.Context, k Key) error {
	m, e := c.Get(ctx, k.Path())
	if e != nil {
		return e
	}
	if m["config_src"] != "cloudflare" {
		return Readonly()
	}
	return nil
}

func (c *Client) Connections(ctx context.Context, k Key) ([]M, error) {
	rows, e := c.List(ctx, k.Path()+"/connections", url.Values{})
	if e != nil {
		return nil, e
	}
	out := []M{}
	for _, r := range rows {
		conns, ok := r["conns"].([]any)
		if !ok {
			return nil, Upstream("连接器状态未知")
		}
		for _, item := range conns {
			v := Obj(item)
			if v == nil {
				return nil, Upstream("连接器信息无效")
			}
			out = append(
				out,
				M{
					"id":                   c.displayID(Str(v, "id")),
					"client_id":            c.displayID(Str(r, "id")),
					"client_version":       c.Clean(Str(r, "version")),
					"origin_ip":            c.Clean(Str(v, "origin_ip")),
					"colo_name":            c.Clean(Str(v, "colo_name")),
					"opened_at":            c.Clean(Str(v, "opened_at")),
					"is_pending_reconnect": v["is_pending_reconnect"] == true,
				},
			)
		}
	}
	return out, nil
}
