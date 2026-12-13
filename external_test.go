package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"app-design/internal/mcpview"
)

func testApp(t *testing.T) *App {
	t.Helper()
	st := &settingsStore{path: filepath.Join(t.TempDir(), "settings.json"), s: Settings{Agents: defaultAgents()}}
	st.s.Recent = []string{t.TempDir()}
	return &App{settings: st}
}

func post(t *testing.T, url, token, body string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, url, strings.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var b bytes.Buffer
	_, _ = b.ReadFrom(resp.Body)
	return resp.StatusCode, b.String()
}

func TestExternalMCPServer(t *testing.T) {
	a := testApp(t)
	if st := a.ExternalMCPStatus(); st.Running || st.Enabled {
		t.Fatalf("should start off: %+v", st)
	}
	st := a.SetExternalMCP(true)
	defer a.SetExternalMCP(false)
	if !st.Running || st.Error != "" || !strings.HasPrefix(st.URL, "http://127.0.0.1:") || len(st.Token) < 32 {
		t.Fatalf("not running: %+v", st)
	}
	if !a.settings.get().MCP.Enabled || a.settings.get().MCP.Port == 0 {
		t.Fatal("setting, port and key should be saved")
	}

	if code, _ := post(t, st.URL, "", `{"jsonrpc":"2.0","id":1,"method":"ping"}`); code != 401 {
		t.Fatalf("no key: got %d", code)
	}
	if code, _ := post(t, st.URL, "wrong", `{"jsonrpc":"2.0","id":1,"method":"ping"}`); code != 401 {
		t.Fatalf("wrong key: got %d", code)
	}
	code, body := post(t, st.URL, st.Token, `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"test-client"}}}`)
	if code != 200 || !strings.Contains(body, "open_design") {
		t.Fatalf("initialize: %d %s", code, body)
	}
	_, body = post(t, st.URL, st.Token, `{"jsonrpc":"2.0","id":2,"method":"tools/list"}`)
	for _, want := range []string{"get_design", "write_file", "edit_file", "list_comments", "view_screen", "get_theme"} {
		if !strings.Contains(body, `"`+want+`"`) {
			t.Errorf("tools/list is missing %s", want)
		}
	}
	// no design is open: a clear pointer to open one
	_, body = post(t, st.URL, st.Token, `{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_design","arguments":{}}}`)
	if !strings.Contains(body, "list_designs") || !strings.Contains(body, `"isError":true`) {
		t.Fatalf("get_design with nothing open: %s", body)
	}
	_, body = post(t, st.URL, st.Token, `{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"list_designs","arguments":{}}}`)
	if !strings.Contains(body, filepath.Base(a.settings.get().Recent[0])) {
		t.Fatalf("list_designs: %s", body)
	}
	if s := a.ExternalMCPStatus(); s.Client != "test-client" || s.Tool != "list_designs" || s.LastUsed == 0 {
		t.Fatalf("activity not tracked: %+v", s)
	}

	// the stdio bridge (for Claude Desktop) reaches the same server
	var out bytes.Buffer
	in := strings.NewReader(`{"jsonrpc":"2.0","id":7,"method":"tools/list"}` + "\n")
	if err := mcpview.RunBridge(st.URL, st.Token, in, &out); err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(out.Bytes(), &m); err != nil || m["result"] == nil {
		t.Fatalf("bridge: %v %s", err, out.String())
	}

	// a new key locks out the old one; address stays
	old := st.Token
	st2 := a.ResetExternalMCPToken()
	if st2.Token == old || st2.URL != st.URL || !st2.Running {
		t.Fatalf("reset: %+v", st2)
	}
	if code, _ := post(t, st.URL, old, `{"jsonrpc":"2.0","id":1,"method":"ping"}`); code != 401 {
		t.Fatalf("old key still works: %d", code)
	}

	// off really stops listening; on again reuses the same address
	a.SetExternalMCP(false)
	fresh := &http.Client{Transport: &http.Transport{DisableKeepAlives: true}}
	if _, err := fresh.Post(st.URL, "application/json", strings.NewReader("{}")); err == nil {
		t.Fatal("server still answering after turning it off")
	}
	if st3 := a.SetExternalMCP(true); st3.URL != st.URL {
		t.Fatalf("address changed after restart: %s vs %s", st3.URL, st.URL)
	}
}
