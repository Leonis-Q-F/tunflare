package api_test

import (
	"bytes"
	"compress/gzip"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"tunflare/internal/api"
	"tunflare/internal/config"
	"tunflare/internal/testutil/fakecloudflare"
	"tunflare/internal/webassets"

	cf "tunflare/internal/cloudflare"
)

func TestJSONGzipAndSSENoGzip(t *testing.T) {
	p := newPanel(t, true)
	for range 20 {
		p.call("POST", tunnel+"/probe", M{"service": "hello_world"}, 200)
	}
	rawClient := &http.Client{
		Jar:       p.client.Jar,
		Transport: &http.Transport{DisableCompression: true},
	}
	defer rawClient.CloseIdleConnections()

	req, e := http.NewRequest(http.MethodGet, p.base+"/audit?limit=50", nil)
	check(t, e)
	req.Header.Set("Accept-Encoding", "gzip")
	resp, e := rawClient.Do(req)
	check(t, e)
	defer func() { _ = resp.Body.Close() }()
	body, e := io.ReadAll(resp.Body)
	check(t, e)
	if resp.StatusCode != 200 || resp.Header.Get("Content-Encoding") != "gzip" ||
		!strings.Contains(resp.Header.Get("Vary"), "Accept-Encoding") {
		t.Fatalf("JSON 响应未按预期压缩 status=%d header=%v", resp.StatusCode, resp.Header)
	}
	gr, e := gzip.NewReader(bytes.NewReader(body))
	check(t, e)
	plain, e := io.ReadAll(gr)
	check(t, e)
	check(t, gr.Close())
	if !strings.Contains(string(plain), `"items"`) {
		t.Fatalf("JSON 解压结果异常 %s", plain)
	}

	sseReq, e := http.NewRequest(http.MethodGet, p.base+tunnel+"/runner/logs/stream", nil)
	check(t, e)
	sseReq.Header.Set("Accept-Encoding", "gzip")
	sseResp, e := rawClient.Do(sseReq)
	check(t, e)
	defer func() { _ = sseResp.Body.Close() }()
	if sseResp.Header.Get("Content-Type") != "text/event-stream" || sseResp.Header.Get("Content-Encoding") != "" {
		t.Fatalf("SSE 响应头异常 %v", sseResp.Header)
	}
}

func TestReadCacheSingleflight(t *testing.T) {
	upstream := fakecloudflare.New()
	var hits atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/client/v4/accounts" && r.URL.Query().Get("page") == "1" {
			hits.Add(1)
			time.Sleep(120 * time.Millisecond)
		}
		upstream.ServeHTTP(w, r)
	}))
	defer proxy.Close()

	dir := t.TempDir()
	cfg := config.Config{
		DataDir:              dir,
		CACertDir:            dir,
		CloudflaredBinary:    filepath.Join(dir, "cloudflared"),
		CloudflareAPIBaseURL: proxy.URL + "/client/v4",
		SessionTTL:           time.Hour,
		ProbeTimeout:         2 * time.Second,
		ReadCacheTTL:         30 * time.Second,
		LogRingSize:          8,
		AllowLoopbackProbe:   true,
		AdminUser:            "admin",
		AdminPassword:        "strong-password",
	}
	srv, e := api.NewServer(cfg, webassets.FS)
	check(t, e)
	web := httptest.NewServer(srv)
	defer func() {
		web.Close()
		check(t, srv.Close())
	}()

	jar, e := cookiejar.New(nil)
	check(t, e)
	client := &http.Client{Jar: jar, Timeout: 5 * time.Second}
	post := func(path string, body M) int {
		req, err := http.NewRequest(http.MethodPost, web.URL+"/api/v1"+path, bytes.NewReader(cf.JSON(body)))
		check(t, err)
		req.Header.Set("X-CF-Panel-Request", "1")
		req.Header.Set("Content-Type", "application/json")
		resp, err := client.Do(req)
		check(t, err)
		_ = resp.Body.Close()
		return resp.StatusCode
	}
	if code := post("/auth/login", M{"username": "admin", "password": "strong-password"}); code != 200 {
		t.Fatalf("登录失败 %d", code)
	}
	if code := post(profiles, M{"name": "main", "api_token": token}); code != 201 {
		t.Fatalf("创建凭据失败 %d", code)
	}

	const concurrency = 6
	var wg sync.WaitGroup
	errs := make(chan error, concurrency)
	for range concurrency {
		wg.Go(func() {
			resp, err := client.Get(web.URL + "/api/v1/cloudflare/accounts")
			if err != nil {
				errs <- err
				return
			}
			defer func() { _ = resp.Body.Close() }()
			if resp.StatusCode != 200 {
				errs <- fmt.Errorf("status %d", resp.StatusCode)
			}
		})
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		t.Fatal(err)
	}
	if got := hits.Load(); got != 1 {
		t.Fatalf("并发读缓存未合并，上游命中 %d 次", got)
	}
}

func TestBatchProbeConcurrent(t *testing.T) {
	p := newPanel(t, true)

	origins := make([]*httptest.Server, 4)
	ingress := make([]any, 0, 5)
	for i := range origins {
		idx := i
		origins[i] = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			time.Sleep(150 * time.Millisecond)
			w.WriteHeader(200 + idx)
		}))
		defer origins[i].Close()
		ingress = append(ingress, M{
			"hostname": fmt.Sprintf("svc-%d.example.com", idx),
			"service":  origins[i].URL,
		})
	}
	ingress = append(ingress, M{"service": "http_status:404"})
	p.raw(
		"PUT",
		p.c.CloudflareAPIBaseURL+"/accounts/"+account+"/cfd_tunnel/tun1/configurations",
		cf.JSON(M{"config": M{"ingress": ingress}}),
		"",
		"",
		200,
	)

	start := time.Now()
	out := p.call("POST", tunnel+"/probe", M{"probe_all_rules": true}, 200)
	elapsed := time.Since(start)
	results := cf.Array(out["results"])
	if len(results) != 4 {
		t.Fatalf("批量探测返回数量错误 %d", len(results))
	}
	for i, item := range results {
		row := cf.Obj(item)
		wantHost := fmt.Sprintf("svc-%d.example.com", i)
		if cf.Str(row, "hostname") != wantHost || row["reachable"] != true {
			t.Fatalf("第 %d 条探测结果异常 %v", i, row)
		}
		if code, ok := cf.Integer(row["status_code"]); !ok || code != 200+i {
			t.Fatalf("第 %d 条状态码异常 %v", i, row["status_code"])
		}
	}
	if elapsed >= 450*time.Millisecond {
		t.Fatalf("批量探测未并发执行，耗时 %s", elapsed)
	}
}
