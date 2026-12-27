package api

import (
	"bytes"
	"compress/gzip"
	"io"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
)

var gzipPool = sync.Pool{
	New: func() any {
		return gzip.NewWriter(io.Discard)
	},
}

func acceptsGzip(r *http.Request) bool {
	if r == nil {
		return false
	}
	for _, header := range r.Header.Values("Accept-Encoding") {
		for _, part := range strings.Split(header, ",") {
			token, params, _ := strings.Cut(strings.TrimSpace(part), ";")
			if !strings.EqualFold(strings.TrimSpace(token), "gzip") {
				continue
			}
			if qualityZero(params) {
				return false
			}
			return true
		}
	}
	return false
}

func qualityZero(params string) bool {
	for _, param := range strings.Split(params, ";") {
		k, v, ok := strings.Cut(strings.TrimSpace(param), "=")
		if !ok || !strings.EqualFold(strings.TrimSpace(k), "q") {
			continue
		}
		q, err := strconv.ParseFloat(strings.TrimSpace(v), 64)
		return err == nil && q <= 0
	}
	return false
}

func compressBytes(data []byte) ([]byte, bool) {
	var buf bytes.Buffer
	gw := gzipPool.Get().(*gzip.Writer)
	gw.Reset(&buf)
	_, err := gw.Write(data)
	closeErr := gw.Close()
	gw.Reset(io.Discard)
	gzipPool.Put(gw)
	if err != nil || closeErr != nil || buf.Len() >= len(data) {
		return nil, false
	}
	return buf.Bytes(), true
}

func compressibleExt(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".js", ".mjs", ".css", ".html", ".svg", ".json", ".txt", ".xml":
		return true
	default:
		return false
	}
}
