package api_test

import (
	"compress/gzip"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"tunflare/internal/api"
	"tunflare/internal/config"
)

func TestFrontendFallback(t *testing.T) {
	dir := t.TempDir()
	check(t, os.Mkdir(filepath.Join(dir, "assets"), 0o700))
	for name, data := range map[string]string{"index.html": "<!doctype html><title>panel</title>", "assets/app.js": "export default 1", "assets/style.css": "body {}", "assets/icon.svg": "<svg/>"} {
		check(t, os.WriteFile(filepath.Join(dir, name), []byte(data), 0o600))
	}
	cfg := config.Config{
		DataDir:       t.TempDir(),
		SessionTTL:    time.Hour,
		LogRingSize:   20,
		AdminUser:     "admin",
		AdminPassword: "test-password",
	}
	panel, e := api.NewServer(cfg, os.DirFS(dir))
	check(t, e)
	defer func() { check(t, panel.Close()) }()
	server := httptest.NewServer(panel)
	defer server.Close()
	for _, tt := range []struct {
		path                 string
		status               int
		mime, cache, content string
	}{
		{"/", 200, "text/html", "no-cache", "<title>panel</title>"},
		{"/tunnels/tun1", 200, "text/html", "no-cache", "<title>panel</title>"},
		{"/assets/app.js", 200, "javascript", "immutable", "export default"},
		{"/assets/style.css", 200, "text/css", "immutable", "body"},
		{"/assets/icon.svg", 200, "image/svg+xml", "immutable", "<svg"},
		{"/assets/missing.js", 404, "text/plain", "", "404"},
		{"/assets/", 404, "text/plain", "", "404"},
		{"/api/v1/missing", 404, "application/json", "", "NOT_FOUND"},
		{"/api", 404, "application/json", "", "NOT_FOUND"},
		{"/healthz", 200, "application/json", "", "ok"},
	} {
		t.Run(tt.path, func(t *testing.T) {
			resp, err := server.Client().Get(server.URL + tt.path)
			check(t, err)
			defer func() { _ = resp.Body.Close() }()
			b, err := io.ReadAll(resp.Body)
			check(t, err)
			if resp.StatusCode != tt.status || !strings.Contains(resp.Header.Get("Content-Type"), tt.mime) ||
				!strings.Contains(resp.Header.Get("Cache-Control"), tt.cache) ||
				!strings.Contains(string(b), tt.content) {
				t.Fatalf("响应错误 %d %v %s", resp.StatusCode, resp.Header, b)
			}
		})
	}
}

func TestStaticGzipCompression(t *testing.T) {
	dir := t.TempDir()
	check(t, os.Mkdir(filepath.Join(dir, "assets"), 0o700))
	payload := strings.Repeat("export const value = 'tunflare-static-payload';\n", 80)
	check(t, os.WriteFile(filepath.Join(dir, "index.html"), []byte("<!doctype html><title>panel</title>"), 0o600))
	check(t, os.WriteFile(filepath.Join(dir, "assets", "bundle.js"), []byte(payload), 0o600))
	cfg := config.Config{
		DataDir:       t.TempDir(),
		SessionTTL:    time.Hour,
		LogRingSize:   20,
		AdminUser:     "admin",
		AdminPassword: "test-password",
	}
	panel, e := api.NewServer(cfg, os.DirFS(dir))
	check(t, e)
	defer func() { check(t, panel.Close()) }()
	server := httptest.NewServer(panel)
	defer server.Close()
	rawClient := &http.Client{Transport: &http.Transport{DisableCompression: true}}
	defer rawClient.CloseIdleConnections()

	req, e := http.NewRequest(http.MethodGet, server.URL+"/assets/bundle.js", nil)
	check(t, e)
	req.Header.Set("Accept-Encoding", "gzip, deflate")
	resp, e := rawClient.Do(req)
	check(t, e)
	defer func() { _ = resp.Body.Close() }()
	compressed, e := io.ReadAll(resp.Body)
	check(t, e)
	if resp.StatusCode != 200 || resp.Header.Get("Content-Encoding") != "gzip" ||
		!strings.Contains(resp.Header.Get("Vary"), "Accept-Encoding") ||
		!strings.Contains(resp.Header.Get("Content-Type"), "javascript") ||
		len(compressed) >= len(payload) {
		t.Fatalf("静态资源 gzip 响应异常 status=%d header=%v len=%d", resp.StatusCode, resp.Header, len(compressed))
	}
	gr, e := gzip.NewReader(strings.NewReader(string(compressed)))
	check(t, e)
	plain, e := io.ReadAll(gr)
	check(t, e)
	check(t, gr.Close())
	if string(plain) != payload {
		t.Fatal("gzip 解压内容不一致")
	}

	req2, e := http.NewRequest(http.MethodGet, server.URL+"/assets/bundle.js", nil)
	check(t, e)
	req2.Header.Set("Accept-Encoding", "gzip;q=0")
	resp2, e := rawClient.Do(req2)
	check(t, e)
	defer func() { _ = resp2.Body.Close() }()
	body2, e := io.ReadAll(resp2.Body)
	check(t, e)
	if resp2.Header.Get("Content-Encoding") != "" || string(body2) != payload {
		t.Fatalf("禁用 gzip 响应异常 header=%v", resp2.Header)
	}
}
