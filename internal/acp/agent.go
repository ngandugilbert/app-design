package acp

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"sync"
)

// Callbacks receive agent-initiated traffic.
type Callbacks interface {
	OnUpdate(sessionID string, update json.RawMessage)
	OnPermission(ctx context.Context, req RequestPermissionRequest) PermissionOutcome
	OnReadFile(path string) (string, error)
	OnWriteFile(path, content string) error
	OnLog(line string)
}

// Agent is a running ACP agent subprocess.
type Agent struct {
	cmd       *exec.Cmd
	conn      *Conn
	cb        Callbacks
	Init      InitializeResponse
	SessionID string
	// SystemPromptApplied is true when the session was created with our
	// instructions as an ACP system prompt.
	SystemPromptApplied bool
	closeOnce           sync.Once
}

type handler struct{ a *Agent }

func (h handler) HandleNotification(method string, params json.RawMessage) {
	if method == "session/update" {
		var n SessionNotification
		if json.Unmarshal(params, &n) == nil {
			h.a.cb.OnUpdate(n.SessionID, n.Update)
		}
	}
}

func (h handler) HandleRequest(ctx context.Context, method string, params json.RawMessage) (any, error) {
	switch method {
	case "session/request_permission":
		var req RequestPermissionRequest
		if err := json.Unmarshal(params, &req); err != nil {
			return nil, err
		}
		return RequestPermissionResponse{Outcome: h.a.cb.OnPermission(ctx, req)}, nil
	case "fs/read_text_file":
		var req ReadTextFileRequest
		if err := json.Unmarshal(params, &req); err != nil {
			return nil, err
		}
		content, err := h.a.cb.OnReadFile(req.Path)
		if err != nil {
			return nil, err
		}
		return ReadTextFileResponse{Content: sliceLines(content, req.Line, req.Limit)}, nil
	case "fs/write_text_file":
		var req WriteTextFileRequest
		if err := json.Unmarshal(params, &req); err != nil {
			return nil, err
		}
		if err := h.a.cb.OnWriteFile(req.Path, req.Content); err != nil {
			return nil, err
		}
		return nil, nil
	}
	return nil, &RPCError{Code: CodeMethodNotFound, Message: "method not found: " + method}
}

func sliceLines(content string, line, limit *int) string {
	if line == nil && limit == nil {
		return content
	}
	lines := strings.SplitAfter(content, "\n")
	start := 0
	if line != nil && *line > 0 {
		start = *line - 1
	}
	if start > len(lines) {
		start = len(lines)
	}
	end := len(lines)
	if limit != nil && start+*limit < end {
		end = start + *limit
	}
	return strings.Join(lines[start:end], "")
}

// Start launches the agent command in cwd and performs the ACP handshake.
func Start(ctx context.Context, command string, args []string, env map[string]string, cwd string, cb Callbacks) (*Agent, error) {
	cmd := exec.Command(command, args...)
	cmd.Dir = cwd
	cmd.Env = os.Environ()
	for k, v := range env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	prepareCmd(cmd)
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	stderr, err := cmd.StderrPipe()
	if err != nil {
		return nil, err
	}
	if err := cmd.Start(); err != nil {
		return nil, fmt.Errorf("could not start %q: %w", command, err)
	}
	a := &Agent{cmd: cmd, cb: cb}
	a.conn = NewConn(stdout, stdin, handler{a})
	go func() {
		sc := bufio.NewScanner(stderr)
		sc.Buffer(make([]byte, 0, 4096), 1<<20)
		for sc.Scan() {
			cb.OnLog(sc.Text())
		}
	}()
	go func() { _ = cmd.Wait() }()

	err = a.conn.Call(ctx, "initialize", InitializeRequest{
		ProtocolVersion:    ProtocolVersion,
		ClientCapabilities: ClientCapabilities{FS: FSCapabilities{ReadTextFile: true, WriteTextFile: true}},
		ClientInfo:         &Implementation{Name: "app-design", Title: "App Design", Version: "0.1.0"},
	}, &a.Init)
	if err != nil {
		a.Close()
		return nil, fmt.Errorf("initialize failed: %w", err)
	}
	return a, nil
}

// Done is closed when the agent's stdout closes.
func (a *Agent) Done() <-chan struct{} { return a.conn.Done() }

// IsAuthRequired reports whether err is an ACP auth_required error.
func IsAuthRequired(err error) bool {
	var re *RPCError
	return errors.As(err, &re) && re.Code == CodeAuthRequired
}

// Authenticate runs the given auth method.
func (a *Agent) Authenticate(ctx context.Context, methodID string) error {
	return a.conn.Call(ctx, "authenticate", map[string]string{"methodId": methodID}, nil)
}

// NewSession creates a session rooted at cwd. If systemPrompt is non-empty
// and the agent supports it, it is sent as an appended system prompt.
func (a *Agent) NewSession(ctx context.Context, cwd, systemPrompt string) error {
	req := NewSessionRequest{Cwd: cwd, McpServers: []any{}}
	if systemPrompt != "" && a.Init.SupportsSystemPrompt() {
		req.SystemPrompt = map[string]any{
			"mode":    "append",
			"content": []ContentBlock{{Type: "text", Text: systemPrompt}},
		}
		var res NewSessionResponse
		if err := a.conn.Call(ctx, "session/new", req, &res); err == nil {
			a.SessionID, a.SystemPromptApplied = res.SessionID, true
			return nil
		} else if IsAuthRequired(err) {
			return err
		}
		req.SystemPrompt = nil
	}
	var res NewSessionResponse
	if err := a.conn.Call(ctx, "session/new", req, &res); err != nil {
		return err
	}
	a.SessionID = res.SessionID
	return nil
}

// Prompt runs one prompt turn and returns the stop reason.
func (a *Agent) Prompt(ctx context.Context, blocks []ContentBlock) (string, error) {
	var res PromptResponse
	err := a.conn.Call(ctx, "session/prompt", PromptRequest{SessionID: a.SessionID, Prompt: blocks}, &res)
	return res.StopReason, err
}

// Cancel asks the agent to stop the current turn.
func (a *Agent) Cancel() {
	_ = a.conn.Notify("session/cancel", map[string]string{"sessionId": a.SessionID})
}

// Close kills the agent process tree.
func (a *Agent) Close() {
	a.closeOnce.Do(func() { killTree(a.cmd) })
}
