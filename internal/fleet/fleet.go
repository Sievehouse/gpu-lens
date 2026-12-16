// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The GPU Lens Authors

// Package fleet aggregates several GPU Lens instances into one view. A hub instance polls the read-only
// GET /api/v1/live/summary endpoint of each peer (one GPU Lens per cluster or GPU host) and reports their health
// side by side. Peers keep doing their own collection, rules and alerting; the hub only reads their summaries.
package fleet

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/Sievehouse/gpu-lens/internal/live"
	"github.com/Sievehouse/gpu-lens/internal/source"
)

// Peer is one remote GPU Lens instance.
type Peer struct {
	Name string
	URL  string // base URL, e.g. https://gpulens.cluster-a.example.com (may embed user:pass for basic auth)
}

var peerName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,62}$`)

// ParsePeers parses "name=url" items (comma-separated or repeated).
func ParsePeers(items []string) ([]Peer, error) {
	var out []Peer
	seen := map[string]bool{}
	for _, raw := range items {
		for _, item := range strings.Split(raw, ",") {
			item = strings.TrimSpace(item)
			if item == "" {
				continue
			}
			name, rawURL, ok := strings.Cut(item, "=")
			name, rawURL = strings.TrimSpace(name), strings.TrimSpace(rawURL)
			if !ok || !peerName.MatchString(name) {
				return nil, fmt.Errorf("fleet: peer %q must look like name=https://host:port", item)
			}
			u, err := url.Parse(rawURL)
			if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
				return nil, fmt.Errorf("fleet: peer %s has an invalid URL", name)
			}
			if seen[name] {
				return nil, fmt.Errorf("fleet: duplicate peer name %s", name)
			}
			seen[name] = true
			u.Path = strings.TrimRight(u.Path, "/")
			out = append(out, Peer{Name: name, URL: u.String()})
		}
	}
	return out, nil
}

// Redact hides credentials embedded in a peer URL.
func Redact(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "(invalid URL)"
	}
	if u.User != nil {
		u.User = url.User("***")
	}
	return u.String()
}

// Member is one entry of the fleet view.
type Member struct {
	Name      string        `json:"name"`
	Kind      string        `json:"kind"` // local | peer
	URL       string        `json:"url"`
	Reachable bool          `json:"reachable"`
	Error     string        `json:"error"`
	LastOKAt  *time.Time    `json:"last_ok_at"`
	LatencyMs float64       `json:"latency_ms"`
	Summary   *live.Summary `json:"summary"`
	// LicenseLimited marks a configured peer the current licence does not allow polling.
	LicenseLimited bool `json:"license_limited,omitempty"`
}

// Totals add up the reachable members.
type Totals struct {
	Members          int `json:"members"`
	Reachable        int `json:"reachable"`
	GPUsTotal        int `json:"gpus_total"`
	GPUsFresh        int `json:"gpus_fresh"`
	Critical         int `json:"critical"`
	Warning          int `json:"warning"`
	Info             int `json:"info"`
	Unhealthy        int `json:"unhealthy"`
	SourcesConnected int `json:"sources_connected"`
}

// View is the payload of GET /api/v1/fleet.
type View struct {
	Enabled         bool      `json:"enabled"`
	IntervalSeconds float64   `json:"interval_seconds"`
	Members         []Member  `json:"members"`
	Totals          Totals    `json:"totals"`
	GeneratedAt     time.Time `json:"generated_at"`
	Note            string    `json:"note"`
	// ClusterCap is how many clusters (this instance included) the licence allows.
	ClusterCap int `json:"cluster_cap"`
	// LicenseLimitedPeers names the configured peers that are not being polled because of the licence.
	LicenseLimitedPeers []string `json:"license_limited_peers,omitempty"`
}

// Hub polls peers in the background.
type Hub struct {
	local    *live.Engine
	peers    []Peer
	interval time.Duration
	client   *http.Client

	mu    sync.Mutex
	state map[string]*Member

	// active are the peers the current licence allows polling; limited are the names it does not.
	active      []Peer
	limited     []string
	clusterCap  int
	capOverride int
}

// NewHub builds a hub. With no peers it still reports the local instance, and Enabled is false.
func NewHub(local *live.Engine, peers []Peer, interval time.Duration, timeout time.Duration) (*Hub, error) {
	if interval <= 0 {
		interval = 15 * time.Second
	}
	if timeout <= 0 {
		timeout = 5 * time.Second
	}
	base, err := source.NewBaseTransport("")
	if err != nil {
		return nil, err
	}
	h := &Hub{
		local: local, peers: peers, interval: interval, state: map[string]*Member{},
		client: &http.Client{
			Timeout:   timeout,
			Transport: source.NewReadOnlyRoundTripper(base), // GET only, like every other source
			CheckRedirect: func(*http.Request, []*http.Request) error {
				return http.ErrUseLastResponse
			},
		},
	}
	for _, p := range peers {
		h.state[p.Name] = &Member{Name: p.Name, Kind: "peer", URL: Redact(p.URL), Error: "not polled yet"}
	}
	h.applyLicenseLimit()
	return h, nil
}

// applyLicenseLimit trims the polled peer list to what the licence allows.
//
// The cap counts the local instance, so Free (ClusterCap 1) means "this instance only". Peers beyond the
// cap are kept in the list and shown as licence-limited rather than hidden: an operator who configured
// five clusters and sees three must be told why, not left to wonder whether the config took effect.
func (h *Hub) applyLicenseLimit() {
	cap := h.capOverride
	if cap == 0 {
		cap = 1
		if h.local != nil {
			cap = h.local.License().ClusterCap()
		}
	}
	allowed := cap - 1 // the local instance occupies one slot
	if cap < 0 {
		// Negative means "no cap": used by the hub-only deployment, where there is no local engine to
		// read a licence from, and by tests.
		allowed = len(h.peers)
	}
	if allowed < 0 {
		allowed = 0
	}
	h.clusterCap = cap
	h.active = nil
	h.limited = nil
	for i, p := range h.peers {
		if i < allowed {
			h.active = append(h.active, p)
			continue
		}
		h.limited = append(h.limited, p.Name)
		if m := h.state[p.Name]; m != nil {
			m.Reachable = false
			m.Error = "not polled: the multi-cluster fleet needs a GPU Lens Pro licence"
			m.LicenseLimited = true
		}
	}
}

// Enabled reports whether any peer is configured.
func (h *Hub) Enabled() bool { return h != nil && len(h.peers) > 0 }

// SetClusterCap overrides how many clusters (this instance included) may be polled.
// A negative value removes the cap. Pass 0 to go back to reading the local engine's licence.
func (h *Hub) SetClusterCap(n int) {
	if h == nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	h.capOverride = n
	h.applyLicenseLimit()
}

// ClusterCap is how many clusters (local included) the current licence allows.
func (h *Hub) ClusterCap() int {
	if h == nil {
		return 1
	}
	return h.clusterCap
}

// Run polls every peer until ctx is done.
func (h *Hub) Run(ctx context.Context) {
	if !h.Enabled() {
		return
	}
	h.PollOnce(ctx)
	t := time.NewTicker(h.interval)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			h.PollOnce(ctx)
		}
	}
}

// PollOnce polls all peers concurrently.
func (h *Hub) PollOnce(ctx context.Context) {
	// Re-apply the cap each round: a licence can expire while the process is running.
	h.mu.Lock()
	h.applyLicenseLimit()
	active := append([]Peer(nil), h.active...)
	h.mu.Unlock()

	var wg sync.WaitGroup
	for _, p := range active {
		wg.Add(1)
		go func(p Peer) {
			defer wg.Done()
			h.poll(ctx, p)
		}(p)
	}
	wg.Wait()
}

func (h *Hub) poll(ctx context.Context, p Peer) {
	start := time.Now()
	sum, err := h.fetch(ctx, p)
	lat := float64(time.Since(start).Microseconds()) / 1000
	h.mu.Lock()
	defer h.mu.Unlock()
	m := h.state[p.Name]
	m.LatencyMs = lat
	if err != nil {
		m.Reachable, m.Error = false, err.Error()
		return
	}
	now := time.Now().UTC()
	m.Reachable, m.Error, m.LastOKAt, m.Summary = true, "", &now, sum
}

func (h *Hub) fetch(ctx context.Context, p Peer) (*live.Summary, error) {
	u, err := url.Parse(p.URL)
	if err != nil {
		return nil, errors.New("invalid URL")
	}
	user := u.User
	u.User = nil
	u.Path += "/api/v1/live/summary"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return nil, errors.New("invalid URL")
	}
	if user != nil {
		pass, _ := user.Password()
		req.SetBasicAuth(user.Username(), pass)
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "gpu-lens-fleet/"+live.Version)
	resp, err := h.client.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			if ue.Timeout() {
				return nil, errors.New("timed out")
			}
			return nil, fmt.Errorf("unreachable: %v", ue.Err)
		}
		return nil, errors.New("unreachable")
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 256*1024))
	if err != nil {
		return nil, errors.New("could not read the response")
	}
	switch {
	case resp.StatusCode == http.StatusUnauthorized:
		return nil, errors.New("HTTP 401: the peer requires credentials (put user:password in the peer URL)")
	case resp.StatusCode == http.StatusNotFound:
		return nil, errors.New("HTTP 404: the peer is an older GPU Lens without the fleet API, or its live console is disabled")
	case resp.StatusCode != http.StatusOK:
		return nil, fmt.Errorf("HTTP %d", resp.StatusCode)
	}
	var s live.Summary
	if err := json.Unmarshal(body, &s); err != nil || s.Schema != live.SummarySchema {
		return nil, errors.New("the response is not a GPU Lens summary")
	}
	return &s, nil
}

// View returns the local instance followed by every peer, with totals.
func (h *Hub) View() View {
	v := View{Enabled: h.Enabled(), IntervalSeconds: h.interval.Seconds(), GeneratedAt: time.Now().UTC(), Members: []Member{}}
	if h.local != nil {
		s := h.local.Summary()
		now := time.Now().UTC()
		v.Members = append(v.Members, Member{Name: s.Cluster, Kind: "local", URL: "(this instance)", Reachable: true, LastOKAt: &now, Summary: &s})
	}
	h.mu.Lock()
	names := make([]string, 0, len(h.state))
	for n := range h.state {
		names = append(names, n)
	}
	sort.Strings(names)
	for _, n := range names {
		m := *h.state[n]
		v.Members = append(v.Members, m)
	}
	h.mu.Unlock()
	for _, m := range v.Members {
		v.Totals.Members++
		if !m.Reachable || m.Summary == nil {
			v.Totals.Unhealthy++
			continue
		}
		s := m.Summary
		v.Totals.Reachable++
		v.Totals.GPUsTotal += s.GPUsTotal
		v.Totals.GPUsFresh += s.GPUsFresh
		v.Totals.Critical += s.Incidents["critical"]
		v.Totals.Warning += s.Incidents["warning"]
		v.Totals.Info += s.Incidents["info"]
		v.Totals.SourcesConnected += s.SourcesConnected
		if s.Incidents["critical"] > 0 || s.Verdict == "blocked" {
			v.Totals.Unhealthy++
		}
	}
	h.mu.Lock()
	v.ClusterCap = h.clusterCap
	v.LicenseLimitedPeers = append([]string(nil), h.limited...)
	h.mu.Unlock()

	if v.Enabled {
		v.Note = "Each peer is a separate GPU Lens instance that runs its own collection, rules and alerts. The hub reads their summaries every " + fmt.Sprintf("%gs", v.IntervalSeconds) + " (read-only GET)."
		if n := len(v.LicenseLimitedPeers); n > 0 {
			v.Note += fmt.Sprintf(" %d configured peer(s) are not being polled: the multi-cluster fleet needs a GPU Lens Pro licence (this licence allows %d cluster(s) in total).", n, v.ClusterCap)
		}
	} else {
		v.Note = "Add other GPU Lens instances with -peer name=https://host:8080 (repeatable) or GPULENS_PEERS to see every cluster here."
	}
	return v
}
