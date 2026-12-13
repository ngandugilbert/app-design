package main

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"sync"
	"time"

	"app-design/internal/mcpview"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// defaultMCPPort is tried first so most setups get the same address.
const defaultMCPPort = 47821

// externalHost runs the MCP server that agents outside the app (Claude Code,
// Cursor, Claude Desktop, a terminal agent in the user's code repo...) connect
// to. It binds to 127.0.0.1 only and needs the bearer token.
type externalHost struct {
	mu     sync.Mutex
	srv    *http.Server
	url    string
	err    string
	note   string
	client string
	tool   string
	last   time.Time
}

// MCPStatus is the external server's state for the settings panel.
type MCPStatus struct {
	Enabled  bool   `json:"enabled"`
	Running  bool   `json:"running"`
	URL      string `json:"url"`
	Token    string `json:"token"`
	Bridge   string `json:"bridge"` // this executable, for stdio-only clients
	Error    string `json:"error"`
	Note     string `json:"note"`
	Client   string `json:"client"`
	Tool     string `json:"tool"`
	LastUsed int64  `json:"lastUsed"` // unix ms, 0 if never
}

func newToken() string {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (a *App) startExternal() error {
	h := &a.external
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.srv != nil {
		return nil
	}
	cfg := a.settings.get().MCP
	if cfg.Token == "" {
		cfg.Token = newToken()
	}
	want := cfg.Port
	if want == 0 {
		want = defaultMCPPort
	}
	h.note = ""
	ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", want))
	if err != nil {
		// taken by another program: use a free port and say so
		ln, err = net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			h.err = err.Error()
			return err
		}
		if cfg.Port != 0 {
			h.note = fmt.Sprintf("Port %d was in use, so the address changed. Update your agent's config.", cfg.Port)
		}
	}
	port := ln.Addr().(*net.TCPAddr).Port
	a.settings.update(func(s *Settings) {
		s.MCP.Port = port
		s.MCP.Token = cfg.Token
	})
	srv := &mcpview.Server{
		Token:  cfg.Token,
		Ask:    a.askUI,
		Skills: a.mcpSkills,
		Skill:  a.mcpSkill,
		External: &mcpview.Host{
			Current: func() string {
				if p := a.project(); p != nil {
					return p.dir
				}
				return ""
			},
			Designs: a.RecentProjects,
			Create:  a.CreateProject,
			Spec:    a.instructions,
			OnCall:  a.noteExternalCall,
		},
	}
	mux := http.NewServeMux()
	mux.Handle("/mcp", srv)
	h.srv = &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	h.url = fmt.Sprintf("http://127.0.0.1:%d/mcp", port)
	h.err = ""
	go func(s *http.Server) {
		if err := s.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			h.mu.Lock()
			h.err = err.Error()
			h.mu.Unlock()
		}
	}(h.srv)
	return nil
}

func (a *App) stopExternal() {
	h := &a.external
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.srv != nil {
		_ = h.srv.Close()
		h.srv = nil
	}
}

func (a *App) noteExternalCall(client, tool string) {
	h := &a.external
	h.mu.Lock()
	if client != "" {
		h.client = client
	}
	h.tool = tool
	h.last = time.Now()
	h.mu.Unlock()
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "mcp:activity", a.ExternalMCPStatus())
	}
}

// ExternalMCPStatus reports the external MCP server's address and activity.
func (a *App) ExternalMCPStatus() MCPStatus {
	cfg := a.settings.get().MCP
	h := &a.external
	h.mu.Lock()
	defer h.mu.Unlock()
	st := MCPStatus{Enabled: cfg.Enabled, Running: h.srv != nil, Token: cfg.Token, Error: h.err, Note: h.note, Client: h.client, Tool: h.tool}
	if h.srv != nil {
		st.URL = h.url
	} else if cfg.Port != 0 {
		st.URL = fmt.Sprintf("http://127.0.0.1:%d/mcp", cfg.Port)
	}
	if !h.last.IsZero() {
		st.LastUsed = h.last.UnixMilli()
	}
	if exe, err := os.Executable(); err == nil {
		st.Bridge = exe
	}
	return st
}

// SetExternalMCP turns the external MCP server on or off.
func (a *App) SetExternalMCP(on bool) MCPStatus {
	a.settings.update(func(s *Settings) { s.MCP.Enabled = on })
	if on {
		_ = a.startExternal()
	} else {
		a.stopExternal()
	}
	return a.ExternalMCPStatus()
}

// ResetExternalMCPToken issues a new key; agents set up with the old one lose access.
func (a *App) ResetExternalMCPToken() MCPStatus {
	a.settings.update(func(s *Settings) { s.MCP.Token = newToken() })
	if a.settings.get().MCP.Enabled {
		a.stopExternal()
		_ = a.startExternal()
	}
	return a.ExternalMCPStatus()
}
