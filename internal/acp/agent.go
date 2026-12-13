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
	// MCPRejected is set when the agent refused our MCP servers (session was
	// created without them).
	MCPRejected error
	// Models the agent offers for this session and the one in use (empty if
	// the agent doesn't report models).
	Models       []ModelInfo
	CurrentModel string
	// modelConfig is the session config option that selects the model, when
	// the agent uses configOptions instead of the models API.
	modelConfig string
	closeOnce   sync.Once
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
// mcpServers are offered to the agent; if the agent rejects the session with
// them, it is retried without.
func (a *Agent) NewSession(ctx context.Context, cwd, systemPrompt string, mcpServers []any) error {
	err := a.newSession(ctx, cwd, systemPrompt, mcpServers)
	if err != nil && len(mcpServers) > 0 && !IsAuthRequired(err) {
		a.MCPRejected = err
		return a.newSession(ctx, cwd, systemPrompt, nil)
	}
	return err
}

func (a *Agent) newSession(ctx context.Context, cwd, systemPrompt string, mcpServers []any) error {
	if mcpServers == nil {
		mcpServers = []any{}
	}
	req := NewSessionRequest{Cwd: cwd, McpServers: mcpServers}
	if systemPrompt != "" && a.Init.SupportsSystemPrompt() {
		req.SystemPrompt = map[string]any{
			"mode":    "append",
			"content": []ContentBlock{{Type: "text", Text: systemPrompt}},
		}
		var res NewSessionResponse
		if err := a.conn.Call(ctx, "session/new", req, &res); err == nil {
			a.SessionID, a.SystemPromptApplied = res.SessionID, true
			a.readModels(res)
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
	a.readModels(res)
	return nil
}

// readModels picks up the session's model choices, from configOptions (a
// "model" select) or the older models field.
func (a *Agent) readModels(res NewSessionResponse) {
	a.Models, a.CurrentModel, a.modelConfig = nil, "", ""
	if id, models, cur, ok := modelConfigOption(res.ConfigOptions); ok {
		a.Models, a.CurrentModel, a.modelConfig = models, cur, id
		return
	}
	var m struct {
		Available []struct {
			ModelID     string `json:"modelId"`
			Name        string `json:"name"`
			Description string `json:"description"`
		} `json:"availableModels"`
		Current string `json:"currentModelId"`
	}
	if len(res.Models) == 0 || json.Unmarshal(res.Models, &m) != nil {
		return
	}
	for _, x := range m.Available {
		a.Models = append(a.Models, ModelInfo{ID: x.ModelID, Name: firstNonEmpty(x.Name, x.ModelID), Description: x.Description})
	}
	a.CurrentModel = m.Current
}

func modelConfigOption(raw json.RawMessage) (id string, models []ModelInfo, current string, ok bool) {
	type opt struct {
		Value       string `json:"value"`
		Name        string `json:"name"`
		Description string `json:"description"`
		Options     []struct {
			Value       string `json:"value"`
			Name        string `json:"name"`
			Description string `json:"description"`
		} `json:"options"` // grouped options
	}
	var opts []struct {
		ID           string `json:"id"`
		Category     string `json:"category"`
		Type         string `json:"type"`
		CurrentValue string `json:"currentValue"`
		Options      []opt  `json:"options"`
	}
	if len(raw) == 0 || json.Unmarshal(raw, &opts) != nil {
		return "", nil, "", false
	}
	for _, o := range opts {
		if o.Category != "model" && o.ID != "model" {
			continue
		}
		for _, v := range o.Options {
			if v.Value != "" {
				models = append(models, ModelInfo{ID: v.Value, Name: firstNonEmpty(v.Name, v.Value), Description: v.Description})
			}
			for _, g := range v.Options {
				models = append(models, ModelInfo{ID: g.Value, Name: firstNonEmpty(g.Name, g.Value), Description: g.Description})
			}
		}
		if len(models) > 0 {
			return o.ID, models, o.CurrentValue, true
		}
	}
	return "", nil, "", false
}

// SetModel switches the session to one of Models.
func (a *Agent) SetModel(ctx context.Context, id string) error {
	known := false
	for _, m := range a.Models {
		known = known || m.ID == id
	}
	if !known {
		return fmt.Errorf("model %q is not offered by this agent", id)
	}
	var err error
	if a.modelConfig != "" {
		err = a.conn.Call(ctx, "session/set_config_option", map[string]string{"sessionId": a.SessionID, "configId": a.modelConfig, "value": id}, nil)
	} else {
		err = a.conn.Call(ctx, "session/set_model", map[string]string{"sessionId": a.SessionID, "modelId": id}, nil)
	}
	if err == nil {
		a.CurrentModel = id
	}
	return err
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if s != "" {
			return s
		}
	}
	return ""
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
