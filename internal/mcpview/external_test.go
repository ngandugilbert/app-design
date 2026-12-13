package mcpview

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// fakeDesign is an in-memory stand-in for the app's canvas.
type fakeDesign struct {
	open     string
	files    map[string]string
	comments []map[string]any
	calls    []string
}

func (f *fakeDesign) ask(ctx context.Context, kind, arg string) (json.RawMessage, error) {
	switch kind {
	case "open":
		var a struct{ Dir string }
		_ = json.Unmarshal([]byte(arg), &a)
		f.open = a.Dir
		return json.RawMessage(`{"ok":true}`), nil
	case "files":
		out := map[string]string{}
		for n, c := range f.files {
			if arg == "" || arg == n {
				out[n] = c
			}
		}
		b, _ := json.Marshal(out)
		return b, nil
	case "write":
		var a struct{ File, Content string }
		_ = json.Unmarshal([]byte(arg), &a)
		f.files[a.File] = a.Content
		return json.RawMessage(`{"issues":"","busy":false}`), nil
	case "comments":
		b, _ := json.Marshal(f.comments)
		return b, nil
	case "comment":
		var a struct {
			N       int
			Text    string
			Resolve bool
		}
		_ = json.Unmarshal([]byte(arg), &a)
		for _, c := range f.comments {
			if c["n"] == a.N {
				c["resolved"] = a.Resolve
				return json.RawMessage(`{}`), nil
			}
		}
		return nil, errors.New("no comment")
	}
	return fakeAsk(ctx, kind, arg)
}

func newExternal(f *fakeDesign) *Server {
	return &Server{Ask: f.ask, External: &Host{
		Current: func() string { return f.open },
		Designs: func() []string { return []string{`C:\designs\pulse`, `C:\designs\shop`} },
		Create:  func(name string) (string, error) { return `C:\designs\` + strings.ToLower(name), nil },
		Spec:    func() string { return "UIL reference" },
		OnCall:  func(client, tool string) { f.calls = append(f.calls, client+":"+tool) },
	}}
}

func call(t *testing.T, s *Server, name string, args map[string]any) (string, bool) {
	t.Helper()
	res := rpc(t, s, "tools/call", map[string]any{"name": name, "arguments": args})
	var b strings.Builder
	for _, c := range res["content"].([]any) {
		if txt, ok := c.(map[string]any)["text"].(string); ok {
			b.WriteString(txt)
		}
	}
	isErr, _ := res["isError"].(bool)
	return b.String(), isErr
}

func TestExternalFlow(t *testing.T) {
	f := &fakeDesign{files: map[string]string{"app.ui": "app Pulse\n", "home.ui": "screen Home\n  text \"Hi\"\n  text \"Bye\"\n"}}
	s := newExternal(f)
	rpc(t, s, "initialize", map[string]any{"protocolVersion": "2025-06-18", "clientInfo": map[string]any{"name": "claude-code"}})

	tools := rpc(t, s, "tools/list", nil)["tools"].([]any)
	if len(tools) != len(externalTools)+len(tools0()) {
		t.Fatalf("want %d tools, got %d", len(externalTools)+len(tools0()), len(tools))
	}

	// nothing open yet: design tools explain how to link one
	if out, isErr := call(t, s, "read_file", nil); !isErr || !strings.Contains(out, "open_design") {
		t.Fatalf("read_file without a design: %v %q", isErr, out)
	}
	if out, isErr := call(t, s, "view_screen", map[string]any{"screen": "Home"}); !isErr || !strings.Contains(out, "list_designs") {
		t.Fatalf("view_screen without a design: %v %q", isErr, out)
	}
	if out, _ := call(t, s, "list_designs", nil); !strings.Contains(out, `C:\designs\shop`) {
		t.Fatalf("list_designs: %q", out)
	}
	if _, isErr := call(t, s, "open_design", map[string]any{"path": "relative/dir"}); !isErr {
		t.Fatal("relative path should be refused")
	}
	out, isErr := call(t, s, "open_design", map[string]any{"path": `C:\designs\pulse`})
	if isErr || f.open != `C:\designs\pulse` || !strings.Contains(out, `Design "Pulse"`) {
		t.Fatalf("open_design: %v %q", isErr, out)
	}

	if out, _ := call(t, s, "read_file", nil); !strings.Contains(out, "=== home.ui ===") || !strings.Contains(out, "=== app.ui ===") {
		t.Fatalf("read all: %q", out)
	}
	if _, isErr := call(t, s, "read_file", map[string]any{"file": "nope.ui"}); !isErr {
		t.Fatal("missing file should be an error")
	}

	// edit_file needs a unique match
	if out, isErr := call(t, s, "edit_file", map[string]any{"file": "home.ui", "old_text": "  text", "new_text": "x"}); !isErr || !strings.Contains(out, "2 times") {
		t.Fatalf("ambiguous edit: %v %q", isErr, out)
	}
	if _, isErr := call(t, s, "edit_file", map[string]any{"file": "home.ui", "old_text": `"Hi"`, "new_text": `"Hello"`}); isErr {
		t.Fatal("edit failed")
	}
	if !strings.Contains(f.files["home.ui"], `"Hello"`) {
		t.Fatalf("edit not applied: %q", f.files["home.ui"])
	}
	// CRLF files accept LF old_text
	f.files["crlf.ui"] = "screen A\r\n  text \"x\"\r\n"
	if _, isErr := call(t, s, "edit_file", map[string]any{"file": "crlf.ui", "old_text": "screen A\n  text", "new_text": "screen B\n  text"}); isErr {
		t.Fatal("CRLF edit failed")
	}
	if f.files["crlf.ui"] != "screen B\r\n  text \"x\"\r\n" {
		t.Fatalf("CRLF edit: %q", f.files["crlf.ui"])
	}

	if _, isErr := call(t, s, "write_file", map[string]any{"file": "notes.txt", "content": "x"}); !isErr {
		t.Fatal("non-.ui write should be refused")
	}
	if out, isErr := call(t, s, "write_file", map[string]any{"file": "settings.ui", "content": "screen Settings\n"}); isErr || !strings.Contains(out, "Issues: none") {
		t.Fatalf("write_file: %v %q", isErr, out)
	}

	f.comments = []map[string]any{
		{"n": 1, "screen": "Home", "label": "text Hi", "file": "home.ui", "line": 2, "text": "Bigger please", "resolved": false, "replies": []any{}},
		{"n": 2, "screen": "Home", "label": "button", "file": "home.ui", "line": 3, "text": "Old", "resolved": true, "replies": []any{}},
	}
	if out, _ := call(t, s, "list_comments", nil); !strings.Contains(out, "[C1]") || strings.Contains(out, "[C2]") {
		t.Fatalf("list_comments: %q", out)
	}
	if out, _ := call(t, s, "list_comments", map[string]any{"include_resolved": true}); !strings.Contains(out, "[C2] (resolved)") {
		t.Fatalf("list_comments resolved: %q", out)
	}
	if out, isErr := call(t, s, "reply_comment", map[string]any{"comment": 1, "text": "Done", "resolve": true}); isErr || !strings.Contains(out, "resolved") || f.comments[0]["resolved"] != true {
		t.Fatalf("reply_comment: %v %q", isErr, out)
	}

	if out, _ := call(t, s, "create_design", map[string]any{"name": "Shop", "platform": "web"}); f.open != `C:\designs\shop` || !strings.Contains(out, "Design") {
		t.Fatalf("create_design: %q (open %s)", out, f.open)
	}
	if _, isErr := call(t, s, "create_design", map[string]any{"name": "X", "platform": "tv"}); !isErr {
		t.Fatal("bad platform should be refused")
	}
	if out, _ := call(t, s, "get_language", nil); out != "UIL reference" {
		t.Fatalf("get_language: %q", out)
	}
	if len(f.calls) == 0 || !strings.HasPrefix(f.calls[0], "claude-code:") {
		t.Fatalf("activity not reported with the client name: %v", f.calls)
	}
}

func tools0() []map[string]any { return tools }

func TestOriginCheck(t *testing.T) {
	s := &Server{Token: "k", Ask: fakeAsk}
	body := `{"jsonrpc":"2.0","id":1,"method":"ping"}`
	for origin, want := range map[string]int{"": 200, "http://localhost:5173": 200, "http://127.0.0.1": 200, "https://evil.example": 403, "http://localhost.evil.com": 403} {
		req := httptest.NewRequest(http.MethodPost, "/mcp", strings.NewReader(body))
		req.Header.Set("Authorization", "Bearer k")
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		w := httptest.NewRecorder()
		s.ServeHTTP(w, req)
		if w.Code != want {
			t.Errorf("origin %q: got %d, want %d", origin, w.Code, want)
		}
	}
}
