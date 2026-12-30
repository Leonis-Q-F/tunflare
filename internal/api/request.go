package api

import (
	"net/http"
	"net/url"
	"strings"
)

func (q *request) isWrite() bool {
	return q.Method != http.MethodGet && q.Method != http.MethodHead
}

func (s *Server) secureTransport(r *http.Request) bool {
	if r.TLS != nil {
		return true
	}
	if !s.cfg.TrustProxy {
		return false
	}
	chain := strings.Join(r.Header.Values("X-Forwarded-Proto"), ",")
	return strings.EqualFold(strings.TrimSpace(chain[strings.LastIndexByte(chain, ',')+1:]), "https")
}

func (s *Server) validateRequest(q *request) error {
	if !q.isWrite() {
		return nil
	}
	if marker := q.Header.Values("X-CF-Panel-Request"); len(marker) != 1 || marker[0] != "1" {
		return problem(403, "CSRF_REJECTED", "缺少或无效的 X-CF-Panel-Request 请求头")
	}
	secure := s.secureTransport(q.Request)
	if !s.validOrigin(q.Request, secure) {
		return problem(403, "CSRF_REJECTED", "请求来源无效，请检查代理是否保留浏览器的来源信息")
	}
	q.secureCookie = secure || strings.HasPrefix(q.Header.Get("Origin"), "https://")
	return nil
}

func (s *Server) validOrigin(r *http.Request, secure bool) bool {
	sites, origins := r.Header.Values("Sec-Fetch-Site"), r.Header.Values("Origin")
	if len(sites) > 1 || len(origins) > 1 || s.origins.Check(r) != nil {
		return false
	}
	if len(sites) == 1 && (sites[0] == "none" || sites[0] == "") {
		return false
	}
	if len(origins) == 0 {
		return true
	}
	u, err := url.Parse(origins[0])
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" ||
		strings.ContainsAny(u.Host, "*,") || origins[0] != u.Scheme+"://"+u.Host {
		return false
	}
	// 缺少 Fetch Metadata 时，标准库只比较主机和端口。
	return len(sites) == 1 || (u.Scheme == "https") == secure
}
