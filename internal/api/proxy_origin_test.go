package api_test

import (
	"bytes"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"strings"
	"testing"

	cf "tunflare/internal/cloudflare"
)

func TestSameOriginThroughProxy(t *testing.T) {
	p := newPanel(t, true)
	upstream, err := url.Parse(p.url)
	check(t, err)
	proxy := &httputil.ReverseProxy{
		Rewrite: func(r *httputil.ProxyRequest) { r.SetURL(upstream) },
	}
	for _, origin := range []string{"https://first.example.com", "https://second.example.org:8443", "http://localhost:8080"} {
		t.Run(origin, func(t *testing.T) {
			external, err := url.Parse(origin)
			check(t, err)
			secure := external.Scheme == "https"
			start := httptest.NewServer
			if secure {
				start = httptest.NewTLSServer
			}
			gateway := start(proxy)
			defer gateway.Close()
			client := gateway.Client()
			client.Jar, err = cookiejar.New(nil)
			check(t, err)

			send := func(method, path string, data M, site string, status int) []*http.Cookie {
				t.Helper()
				req, e := http.NewRequest(method, gateway.URL+"/api/v1"+path, bytes.NewReader(cf.JSON(data)))
				check(t, e)
				req.Host = external.Host
				req.Header.Set("Origin", origin)
				req.Header.Set("Sec-Fetch-Site", site)
				req.Header.Set("X-CF-Panel-Request", "1")
				res, e := client.Do(req)
				check(t, e)
				check(t, res.Body.Close())
				equal(t, res.StatusCode, status)
				return res.Cookies()
			}
			const same = "same-origin"
			login := M{"username": p.c.AdminUser, "password": p.c.AdminPassword}
			cookies := send("POST", "/auth/login", login, same, 200)
			equal(t, len(cookies), 1)
			equal(t, cookies[0].Secure, secure)
			equal(t, cookies[0].HttpOnly, true)
			equal(t, cookies[0].SameSite, http.SameSiteLaxMode)
			path := profiles + "/" + p.id
			send("DELETE", path, M{}, "same-site", 403)
			send("PUT", path, M{"name": "updated"}, "cross-site", 403)
			send("PUT", path, M{"name": "updated"}, same, 200)
			send("POST", "/auth/logout", M{}, "cross-site", 403)
			cookies = send("POST", "/auth/logout", M{}, same, 200)
			equal(t, cookies[0].Secure, secure)
			send("POST", "/auth/logout", M{}, same, 401)
		})
	}
}

func TestRequestOriginGuards(t *testing.T) {
	p := newPanel(t, true)
	https := strings.Replace(p.url, "http:", "https:", 1)
	same := []string{"same-origin"}
	marker := []string{"1"}
	origin := []string{p.url}
	for _, test := range []struct {
		name                    string
		origins, sites, markers []string
	}{
		{"missing marker", origin, same, nil},
		{"duplicate marker", origin, same, []string{"1", "1"}},
		{"duplicate site", origin, []string{"same-origin", "same-origin"}, marker},
		{"empty site", origin, []string{""}, marker},
		{"unknown site", origin, []string{"unknown"}, marker},
		{"no initiator", origin, []string{"none"}, marker},
		{"cross site without origin", nil, []string{"cross-site"}, marker},
		{"same site", origin, []string{"same-site"}, marker},
		{"opaque origin", []string{"null"}, same, marker},
		{"empty origin", []string{""}, same, marker},
		{"duplicate origin", []string{p.url, p.url}, same, marker},
		{"combined origins", []string{p.url + ", https://other.example.com"}, same, marker},
		{"credentials", []string{"https://user@example.com"}, same, marker},
		{"path", []string{p.url + "/login"}, same, marker},
		{"unsupported scheme", []string{"ftp://example.com"}, same, marker},
		{"untrusted forwarded scheme", []string{https}, nil, marker},
		{"untrusted forwarded host", []string{"https://other.example.com"}, nil, marker},
	} {
		t.Run(test.name, func(t *testing.T) {
			req, err := http.NewRequest("POST", p.base+"/auth/logout", nil)
			check(t, err)
			req.Header["Origin"] = test.origins
			req.Header["Sec-Fetch-Site"] = test.sites
			req.Header["X-Cf-Panel-Request"] = test.markers
			req.Header.Set("X-Forwarded-Proto", "https")
			req.Header.Set("X-Forwarded-Host", "other.example.com")
			res, err := p.client.Do(req)
			check(t, err)
			check(t, res.Body.Close())
			equal(t, res.StatusCode, 403)
			equal(t, len(res.Cookies()), 0)
		})
	}
	p.call("POST", "/auth/logout", nil, 200)
}
