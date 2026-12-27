package api

import (
	"context"
	"encoding/json"
	"net/http"
	"sync"
	"time"

	cf "tunflare/internal/cloudflare"
	"tunflare/internal/store"
)

type cacheEntry struct {
	raw     json.RawMessage
	account string
	tunnel  string
	expires time.Time
}

type flightCall struct {
	done chan struct{}
	raw  json.RawMessage
	err  error
}

type readCache struct {
	mu      sync.RWMutex
	ttl     time.Duration
	gen     uint64
	entries map[string]cacheEntry
	flights map[string]*flightCall
	ctx     context.Context
	cancel  context.CancelFunc
	wg      sync.WaitGroup
}

func newReadCache(ttl time.Duration) *readCache {
	ctx, cancel := context.WithCancel(context.Background())
	return &readCache{
		ttl:     ttl,
		entries: map[string]cacheEntry{},
		flights: map[string]*flightCall{},
		ctx:     ctx,
		cancel:  cancel,
	}
}

func (c *readCache) close() {
	if c == nil {
		return
	}
	c.cancel()
	c.wg.Wait()
}

func profileScope(p store.Profile) string { return p.ID + ":" + p.Updated }

func wantRefresh(r *http.Request) bool {
	v := r.URL.Query().Get("refresh")
	return v == "1" || v == "true"
}

func (c *readCache) enabled() bool { return c != nil && c.ttl > 0 }

func (c *readCache) version() uint64 {
	if !c.enabled() {
		return 0
	}
	c.mu.RLock()
	g := c.gen
	c.mu.RUnlock()
	return g
}

func (c *readCache) getRaw(key string) (json.RawMessage, bool) {
	if !c.enabled() {
		return nil, false
	}
	c.mu.RLock()
	e, ok := c.entries[key]
	c.mu.RUnlock()
	if !ok || time.Now().After(e.expires) {
		return nil, false
	}
	return e.raw, true
}

func (c *readCache) decodeMap(raw json.RawMessage) (M, bool) {
	v, err := cf.Decode(raw)
	if err != nil {
		return nil, false
	}
	m := cf.Obj(v)
	return m, m != nil
}

func (c *readCache) setRawIfCurrent(gen uint64, key, account, tunnel string, raw json.RawMessage) {
	c.setIfCurrent(gen, true, key, account, tunnel, raw)
}

func (c *readCache) setIfCurrent(gen uint64, checkGen bool, key, account, tunnel string, value any) {
	if !c.enabled() {
		return
	}
	var raw json.RawMessage
	if r, ok := value.(json.RawMessage); ok {
		raw = r
	} else {
		raw = json.RawMessage(cf.JSON(value))
	}
	now := time.Now()
	c.mu.Lock()
	defer c.mu.Unlock()
	if checkGen && c.gen != gen {
		return
	}
	if len(c.entries) >= 512 {
		for k, v := range c.entries {
			if now.After(v.expires) {
				delete(c.entries, k)
			}
		}
		if len(c.entries) >= 512 {
			clear(c.entries)
		}
	}
	c.entries[key] = cacheEntry{raw: raw, account: account, tunnel: tunnel, expires: now.Add(c.ttl)}
}

func (c *readCache) do(
	ctx context.Context,
	key string,
	refresh bool,
	fn func(context.Context, uint64) (json.RawMessage, error),
) (json.RawMessage, error) {
	if !refresh {
		if raw, ok := c.getRaw(key); ok {
			return raw, nil
		}
	}
	if !c.enabled() || refresh {
		return fn(ctx, c.version())
	}
	c.mu.Lock()
	if e, ok := c.entries[key]; ok && !time.Now().After(e.expires) {
		c.mu.Unlock()
		return e.raw, nil
	}
	if call, ok := c.flights[key]; ok {
		c.mu.Unlock()
		select {
		case <-call.done:
			return call.raw, call.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}
	call := &flightCall{done: make(chan struct{})}
	gen := c.gen
	c.flights[key] = call
	c.wg.Add(1)
	c.mu.Unlock()
	go func() {
		defer c.wg.Done()
		fctx, cancel := context.WithTimeout(c.ctx, 25*time.Second)
		defer cancel()
		raw, err := fn(fctx, gen)
		c.mu.Lock()
		call.raw, call.err = raw, err
		delete(c.flights, key)
		close(call.done)
		c.mu.Unlock()
	}()
	select {
	case <-call.done:
		return call.raw, call.err
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

func (c *readCache) invalidateAll() {
	if !c.enabled() {
		return
	}
	c.mu.Lock()
	c.gen++
	clear(c.entries)
	c.mu.Unlock()
}

func (c *readCache) invalidateAccount(account string) {
	if !c.enabled() {
		return
	}
	c.mu.Lock()
	c.gen++
	for k, v := range c.entries {
		if v.account == account {
			delete(c.entries, k)
		}
	}
	c.mu.Unlock()
}

func (c *readCache) invalidateTunnel(account, tunnel string) {
	if !c.enabled() {
		return
	}
	c.mu.Lock()
	c.gen++
	for k, v := range c.entries {
		if v.account == account && (v.tunnel == "" || v.tunnel == tunnel) {
			delete(c.entries, k)
		}
	}
	c.mu.Unlock()
}
