package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

// When FAKE_ACP_AGENT=1 the test binary acts as a minimal ACP agent.
func TestMain(m *testing.M) {
	if os.Getenv("FAKE_ACP_AGENT") == "1" {
		fakeAgent()
		return
	}
	os.Exit(m.Run())
}

func fakeAgent() {
	in := bufio.NewScanner(os.Stdin)
	in.Buffer(make([]byte, 0, 1<<16), 1<<24)
	out := json.NewEncoder(os.Stdout)
	nextID := 1000
	send := func(v any) { _ = out.Encode(v) }
	// call sends a request and waits for its response (agents are sequential here).
	call := func(method string, params any) json.RawMessage {
		nextID++
		id := nextID
		send(map[string]any{"jsonrpc": "2.0", "id": id, "method": method, "params": params})
		for in.Scan() {
			var msg inbound
			_ = json.Unmarshal(in.Bytes(), &msg)
			if msg.Method == "" && string(msg.ID) == fmt.Sprint(id) {
				if msg.Error != nil {
					return json.RawMessage(`"error:` + msg.Error.Message + `"`)
				}
				return msg.Result
			}
		}
		return nil
	}
	fmt.Fprintln(os.Stderr, "fake agent ready")
	for in.Scan() {
		var msg inbound
		if json.Unmarshal(in.Bytes(), &msg) != nil {
			continue
		}
		switch msg.Method {
		case "initialize":
			send(map[string]any{"jsonrpc": "2.0", "id": msg.ID, "result": map[string]any{
				"protocolVersion":   1,
				"agentCapabilities": map[string]any{"sessionCapabilities": map[string]any{"systemPrompt": map[string]any{}}},
				"agentInfo":         map[string]any{"name": "fake", "title": "Fake Agent"},
			}})
		case "session/new":
			var p struct {
				SystemPrompt *struct {
					Mode string `json:"mode"`
				} `json:"systemPrompt"`
			}
			_ = json.Unmarshal(msg.Params, &p)
			sid := "s-plain"
			if p.SystemPrompt != nil && p.SystemPrompt.Mode == "append" {
				sid = "s-sys"
			}
			send(map[string]any{"jsonrpc": "2.0", "id": msg.ID, "result": map[string]any{"sessionId": sid}})
		case "session/prompt":
			var p PromptRequest
			_ = json.Unmarshal(msg.Params, &p)
			send(map[string]any{"jsonrpc": "2.0", "method": "session/update", "params": map[string]any{
				"sessionId": p.SessionID,
				"update":    map[string]any{"sessionUpdate": "agent_message_chunk", "content": map[string]any{"type": "text", "text": "echo:" + p.Prompt[len(p.Prompt)-1].Text}},
			}})
			perm := call("session/request_permission", map[string]any{
				"sessionId": p.SessionID,
				"toolCall":  map[string]any{"toolCallId": "t1", "title": "Edit home.ui", "kind": "edit"},
				"options":   []map[string]any{{"optionId": "yes", "name": "Allow", "kind": "allow_once"}, {"optionId": "no", "name": "Reject", "kind": "reject_once"}},
			})
			call("fs/write_text_file", map[string]any{"sessionId": p.SessionID, "path": "/proj/home.ui", "content": "screen Home\n"})
			read := call("fs/read_text_file", map[string]any{"sessionId": p.SessionID, "path": "/proj/home.ui", "line": 2, "limit": 1})
			send(map[string]any{"jsonrpc": "2.0", "method": "session/update", "params": map[string]any{
				"sessionId": p.SessionID,
				"update":    map[string]any{"sessionUpdate": "agent_message_chunk", "content": map[string]any{"type": "text", "text": "|perm=" + string(perm) + "|read=" + string(read)}},
			}})
			send(map[string]any{"jsonrpc": "2.0", "id": msg.ID, "result": map[string]any{"stopReason": "end_turn"}})
		}
	}
}

type recorder struct {
	mu      sync.Mutex
	text    strings.Builder
	writes  map[string]string
	permReq RequestPermissionRequest
}

func (r *recorder) OnUpdate(_ string, u json.RawMessage) {
	var v struct {
		Content struct {
			Text string `json:"text"`
		} `json:"content"`
	}
	_ = json.Unmarshal(u, &v)
	r.mu.Lock()
	r.text.WriteString(v.Content.Text)
	r.mu.Unlock()
}
func (r *recorder) OnPermission(_ context.Context, req RequestPermissionRequest) PermissionOutcome {
	r.permReq = req
	return PermissionOutcome{Outcome: "selected", OptionID: req.Options[0].OptionID}
}
func (r *recorder) OnReadFile(path string) (string, error) {
	return "line1\nline2\nline3\n", nil
}
func (r *recorder) OnWriteFile(path, content string) error {
	r.mu.Lock()
	r.writes[path] = content
	r.mu.Unlock()
	return nil
}
func (r *recorder) OnLog(string) {}

func TestAgentRoundTrip(t *testing.T) {
	exe, _ := os.Executable()
	t.Setenv("FAKE_ACP_AGENT", "1")
	rec := &recorder{writes: map[string]string{}}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	a, err := Start(ctx, exe, nil, nil, t.TempDir(), rec)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	if a.Init.AgentInfo == nil || a.Init.AgentInfo.Title != "Fake Agent" {
		t.Fatalf("bad init: %+v", a.Init)
	}
	if err := a.NewSession(ctx, t.TempDir(), "SPEC"); err != nil {
		t.Fatal(err)
	}
	if a.SessionID != "s-sys" || !a.SystemPromptApplied {
		t.Fatalf("system prompt not applied: %q", a.SessionID)
	}
	stop, err := a.Prompt(ctx, []ContentBlock{{Type: "text", Text: "hi"}})
	if err != nil || stop != "end_turn" {
		t.Fatalf("prompt: %v %q", err, stop)
	}
	rec.mu.Lock()
	defer rec.mu.Unlock()
	got := rec.text.String()
	want := `echo:hi|perm={"outcome":{"outcome":"selected","optionId":"yes"}}|read={"content":"line2\n"}`
	if got != want {
		t.Fatalf("stream mismatch\n got: %s\nwant: %s", got, want)
	}
	if rec.writes["/proj/home.ui"] != "screen Home\n" {
		t.Fatalf("write not received: %v", rec.writes)
	}
	if rec.permReq.ToolCall == nil {
		t.Fatal("no permission request")
	}
}
