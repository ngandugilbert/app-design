package mcpview

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// 1x1 transparent PNG
const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII="

func fakeAsk(_ context.Context, kind, arg string) (json.RawMessage, error) {
	switch kind {
	case "list":
		return json.RawMessage(`{"app":"Pulse","device":"ios","screens":[{"name":"Home","file":"home.ui"},{"name":"Profile","file":"profile.ui"},{"name":"Site","file":"site.ui","device":"web"}],"issues":"No issues."}`), nil
	case "render":
		if strings.HasPrefix(arg, "Site") {
			b, _ := json.Marshal(RenderResult{PNG: pixel, Width: 1, Height: 1, Label: arg})
			return b, nil
		}
		if arg != "Home" && arg != "Profile" && arg != "@ds" {
			return nil, errors.New(`no screen named "` + arg + `"`)
		}
		b, _ := json.Marshal(RenderResult{PNG: pixel, Width: 390, Height: 844, Label: arg})
		return b, nil
	}
	return nil, errors.New("bad kind")
}

func rpc(t *testing.T, s *Server, method string, params any) map[string]any {
	t.Helper()
	p, _ := json.Marshal(params)
	req, _ := json.Marshal(map[string]any{"jsonrpc": "2.0", "id": 1, "method": method, "params": json.RawMessage(p)})
	out, ok := s.Handle(context.Background(), req)
	if !ok {
		t.Fatalf("%s: no reply", method)
	}
	var m map[string]any
	if err := json.Unmarshal(out, &m); err != nil {
		t.Fatal(err)
	}
	if m["error"] != nil {
		t.Fatalf("%s: error %v", method, m["error"])
	}
	return m["result"].(map[string]any)
}

func TestTools(t *testing.T) {
	s := &Server{Ask: fakeAsk}
	init := rpc(t, s, "initialize", map[string]any{"protocolVersion": "2025-03-26"})
	if init["protocolVersion"] != "2025-03-26" {
		t.Fatalf("version not negotiated: %v", init["protocolVersion"])
	}
	if n := len(rpc(t, s, "tools/list", nil)["tools"].([]any)); n != 7 {
		t.Fatalf("want 7 tools, got %d", n)
	}
	res := rpc(t, s, "tools/call", map[string]any{"name": "view_screen", "arguments": map[string]any{"screen": "Home"}})
	content := res["content"].([]any)
	img := content[1].(map[string]any)
	if img["type"] != "image" || img["mimeType"] != "image/png" || img["data"] == "" {
		t.Fatalf("bad image block: %v", img)
	}
	all := rpc(t, s, "tools/call", map[string]any{"name": "view_all_screens"})
	if n := len(all["content"].([]any)); n != 6 { // 3 screens × (caption + image)
		t.Fatalf("view_all_screens: want 6 blocks, got %d", n)
	}
	bad := rpc(t, s, "tools/call", map[string]any{"name": "view_screen", "arguments": map[string]any{"screen": "Nope"}})
	if bad["isError"] != true {
		t.Fatalf("unknown screen should be a tool error: %v", bad)
	}
	// notifications get no reply
	if _, ok := s.Handle(context.Background(), []byte(`{"jsonrpc":"2.0","method":"notifications/initialized"}`)); ok {
		t.Fatal("notification should not be answered")
	}
}

func TestHTTPAuthAndBridge(t *testing.T) {
	s := &Server{Token: "secret", Ask: fakeAsk}
	ts := httptest.NewServer(s)
	defer ts.Close()

	resp, _ := http.Post(ts.URL, "application/json", strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
	if resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("want 401 without token, got %d", resp.StatusCode)
	}

	in := strings.NewReader(strings.Join([]string{
		`{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}`,
		`{"jsonrpc":"2.0","method":"notifications/initialized"}`,
		`{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"view_design_system","arguments":{}}}`,
	}, "\n"))
	var out bytes.Buffer
	if err := RunBridge(ts.URL, "secret", in, &out); err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("want 2 replies (notification has none), got %d: %s", len(lines), out.String())
	}
	if !strings.Contains(out.String(), `"type":"image"`) {
		t.Fatalf("bridge reply missing image: %s", out.String())
	}

	// bridge reports an unreachable app as a JSON-RPC error instead of hanging
	out.Reset()
	_ = RunBridge("http://127.0.0.1:1/mcp", "x", strings.NewReader(`{"jsonrpc":"2.0","id":7,"method":"ping"}`), &out)
	if !strings.Contains(out.String(), `"id":7`) || !strings.Contains(out.String(), "not reachable") {
		t.Fatalf("want error reply, got %q", out.String())
	}
}

func TestWidthAndResponsive(t *testing.T) {
	s := &Server{Ask: fakeAsk}
	res := rpc(t, s, "tools/call", map[string]any{"name": "view_screen", "arguments": map[string]any{"screen": "Site", "width": 768}})
	if txt := res["content"].([]any)[0].(map[string]any)["text"].(string); !strings.Contains(txt, "Site@768") {
		t.Fatalf("width not passed to the UI: %q", txt)
	}
	res = rpc(t, s, "tools/call", map[string]any{"name": "view_responsive", "arguments": map[string]any{"screen": "Site"}})
	content := res["content"].([]any)
	if len(content) != 6 {
		t.Fatalf("want 3 renders (text+image each), got %d items", len(content))
	}
	for i, w := range []string{"Site@390", "Site@768", "Site@1440"} {
		if txt := content[i*2].(map[string]any)["text"].(string); !strings.Contains(txt, w) {
			t.Fatalf("render %d: want %s, got %q", i, w, txt)
		}
	}
	res = rpc(t, s, "tools/call", map[string]any{"name": "view_responsive", "arguments": map[string]any{"screen": "Home"}})
	if res["isError"] != true {
		t.Fatal("phone screens should be refused by view_responsive")
	}
	res = rpc(t, s, "tools/call", map[string]any{"name": "view_screen", "arguments": map[string]any{"screen": "Site", "width": 100}})
	if res["isError"] != true {
		t.Fatal("out-of-range width should be an error")
	}
}
