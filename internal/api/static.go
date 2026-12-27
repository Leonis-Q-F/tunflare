package api

import (
	"bytes"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"strings"
	"sync"
	"time"
)

type compressedAsset struct {
	data []byte
	mod  time.Time
	ct   string
}

func frontend(static fs.FS) http.HandlerFunc {
	files := http.FileServerFS(static)
	var cache sync.Map
	serveCompressed := func(w http.ResponseWriter, r *http.Request, name string, info fs.FileInfo) bool {
		if !compressibleExt(name) {
			return false
		}
		ct := mime.TypeByExtension(path.Ext(name))
		if ct == "" {
			return false
		}
		w.Header().Add("Vary", "Accept-Encoding")
		if r.Header.Get("Range") != "" || !acceptsGzip(r) || info.Size() < 512 {
			return false
		}
		cached, ok := cache.Load(name)
		var entry compressedAsset
		if ok {
			entry = cached.(compressedAsset)
		} else {
			raw, err := fs.ReadFile(static, name)
			if err != nil {
				return false
			}
			if gz, smaller := compressBytes(raw); smaller {
				entry = compressedAsset{data: gz, mod: info.ModTime(), ct: ct}
			}
			cache.Store(name, entry)
		}
		if len(entry.data) == 0 {
			return false
		}
		w.Header().Set("Content-Type", entry.ct)
		w.Header().Set("Content-Encoding", "gzip")
		http.ServeContent(w, r, path.Base(name), entry.mod, bytes.NewReader(entry.data))
		return true
	}
	return func(w http.ResponseWriter, r *http.Request) {
		if static == nil || r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.NotFound(w, r)
			return
		}
		file := strings.TrimPrefix(r.URL.Path, "/")
		if file == "assets" || strings.HasPrefix(file, "assets/") {
			info, err := fs.Stat(static, file)
			if err != nil || !info.Mode().IsRegular() {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
			if serveCompressed(w, r, file, info) {
				return
			}
			files.ServeHTTP(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-cache")
		if info, err := fs.Stat(static, "index.html"); err == nil && info.Mode().IsRegular() {
			if serveCompressed(w, r, "index.html", info) {
				return
			}
		}
		r.URL.Path = "/"
		files.ServeHTTP(w, r)
	}
}
