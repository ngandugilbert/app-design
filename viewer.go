package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/http"
	"os"
	"sync"
	"sync/atomic"
	"time"

	"app-design/internal/acp"
	"app-design/internal/mcpview"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// viewer exposes the canvas to agents as an MCP server so they can *see*
// screens (PNG renders), not just read the UIL source.
type viewer struct {
	url   string
	token string
	seq   atomic.Int64
	mu    sync.Mutex
	wait  map[string]chan viewReply
}

type viewReply struct {
	data json.RawMessage
	err  string
}

// ViewRequest is emitted to the frontend as "view:request".
type ViewRequest struct {
	ID   string `json:"id"`
	Kind string `json:"kind"` // list | render
	Arg  string `json:"arg"`
}

func (a *App) startViewer() {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		println("viewer: " + err.Error())
		return
	}
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	v := &viewer{token: hex.EncodeToString(b), wait: map[string]chan viewReply{}}
	v.url = fmt.Sprintf("http://%s/mcp", ln.Addr().String())
	srv := &mcpview.Server{Token: v.token, Ask: a.askUI, Skills: a.mcpSkills, Skill: a.mcpSkill}
	mux := http.NewServeMux()
	mux.Handle("/mcp", srv)
	a.viewer = v
	go func() { _ = http.Serve(ln, mux) }()
}

// askUI round-trips a request through the frontend, which owns the canvas.
func (a *App) askUI(ctx context.Context, kind, arg string) (json.RawMessage, error) {
	v := a.viewer
	if v == nil {
		return nil, errors.New("App Design's canvas server is not running")
	}
	if a.project() == nil && kind != "open" {
		return nil, errors.New("no design is open in App Design")
	}
	id := fmt.Sprintf("v%d", v.seq.Add(1))
	ch := make(chan viewReply, 1)
	v.mu.Lock()
	v.wait[id] = ch
	v.mu.Unlock()
	defer func() {
		v.mu.Lock()
		delete(v.wait, id)
		v.mu.Unlock()
	}()
	runtime.EventsEmit(a.ctx, "view:request", ViewRequest{ID: id, Kind: kind, Arg: arg})
	select {
	case r := <-ch:
		if r.err != "" {
			return nil, errors.New(r.err)
		}
		return r.data, nil
	case <-ctx.Done():
		return nil, errors.New("App Design did not answer in time (is the window open?)")
	case <-time.After(45 * time.Second):
		return nil, errors.New("render timed out")
	}
}

// ViewResult is called by the frontend with the answer to a view:request.
func (a *App) ViewResult(id, data, errMsg string) {
	v := a.viewer
	if v == nil {
		return
	}
	v.mu.Lock()
	ch := v.wait[id]
	v.mu.Unlock()
	if ch != nil {
		select {
		case ch <- viewReply{data: json.RawMessage(data), err: errMsg}:
		default:
		}
	}
}

// mcpServersFor returns the MCP server config to offer an agent at session/new.
func (a *App) mcpServersFor(ag *acp.Agent) []any {
	v := a.viewer
	if v == nil {
		return nil
	}
	if ag.Init.SupportsHTTPMCP() {
		return []any{map[string]any{
			"type":    "http",
			"name":    "app-design",
			"url":     v.url,
			"headers": []map[string]string{{"name": "Authorization", "value": "Bearer " + v.token}},
		}}
	}
	exe, err := os.Executable()
	if err != nil {
		return nil
	}
	// stdio is mandatory for every ACP agent: run ourselves as a bridge.
	return []any{map[string]any{
		"name":    "app-design",
		"command": exe,
		"args":    []string{"--mcp-bridge", v.url},
		"env":     []map[string]string{{"name": "APP_DESIGN_MCP_TOKEN", "value": v.token}},
	}}
}
