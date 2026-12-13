package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"app-design/internal/acp"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// AgentStatus is emitted as "agent:status".
type AgentStatus struct {
	State       string           `json:"state"` // idle|connecting|auth|connected|error
	AgentID     string           `json:"agentId"`
	Name        string           `json:"name"`
	Message     string           `json:"message,omitempty"`
	AuthMethods []acp.AuthMethod `json:"authMethods,omitempty"`
	Images      bool             `json:"images"`
	// Model in use and the models the agent offers (empty if it reports none).
	Model  string          `json:"model,omitempty"`
	Models []acp.ModelInfo `json:"models,omitempty"`
}

// PermissionRequest is emitted as "agent:permission".
type PermissionRequest struct {
	ID       string                 `json:"id"`
	ToolCall json.RawMessage        `json:"toolCall"`
	Options  []acp.PermissionOption `json:"options"`
}

// TurnEvent is emitted as "agent:turn".
type TurnEvent struct {
	State      string `json:"state"` // start|end
	StopReason string `json:"stopReason,omitempty"`
	Error      string `json:"error,omitempty"`
}

type agentSession struct {
	cfg      AgentConfig
	agent    *acp.Agent
	dir      string
	primed   bool // instructions delivered (system prompt or first turn)
	turnMu   sync.Mutex
	cancelFn context.CancelFunc
}

type agentHost struct {
	mu      sync.Mutex
	sess    *agentSession
	status  AgentStatus
	permMu  sync.Mutex
	perms   map[string]chan string
	permSeq atomic.Int64
}

// ---- callbacks from the ACP connection ----

type callbacks struct {
	a    *App
	sess *agentSession
}

// current reports whether these callbacks belong to the live agent session.
// Stale processes or sessions (e.g. after reconnect or "New chat") are ignored
// so their output never mixes into the visible conversation.
func (c callbacks) current(sessionID string) bool {
	if c.a.session() != c.sess {
		return false
	}
	return sessionID == "" || c.sess.agent == nil || c.sess.agent.SessionID == "" || sessionID == c.sess.agent.SessionID
}

func (c callbacks) OnUpdate(sessionID string, update json.RawMessage) {
	if !c.current(sessionID) {
		return
	}
	runtime.EventsEmit(c.a.ctx, "agent:update", update)
}

func (c callbacks) OnLog(line string) {
	runtime.EventsEmit(c.a.ctx, "agent:log", line)
}

func (c callbacks) OnReadFile(path string) (string, error) {
	b, err := os.ReadFile(path)
	return string(b), err
}

func (c callbacks) OnWriteFile(path, content string) error {
	p := c.a.project()
	if p == nil {
		return errors.New("no project open")
	}
	abs, err := p.resolve(path)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(abs, []byte(content), 0o644); err != nil {
		return err
	}
	c.a.syncFiles(p, "agent")
	return nil
}

func (c callbacks) OnPermission(ctx context.Context, req acp.RequestPermissionRequest) acp.PermissionOutcome {
	if !c.current(req.SessionID) {
		return acp.PermissionOutcome{Outcome: "cancelled"}
	}
	if c.a.settings.get().AutoApprove && c.a.safeToolCall(req.ToolCall) {
		for _, kind := range []string{"allow_once", "allow_always"} {
			for _, o := range req.Options {
				if o.Kind == kind {
					return acp.PermissionOutcome{Outcome: "selected", OptionID: o.OptionID}
				}
			}
		}
	}
	h := &c.a.agents
	id := fmt.Sprintf("perm-%d", h.permSeq.Add(1))
	ch := make(chan string, 1)
	h.permMu.Lock()
	h.perms[id] = ch
	h.permMu.Unlock()
	defer func() {
		h.permMu.Lock()
		delete(h.perms, id)
		h.permMu.Unlock()
		runtime.EventsEmit(c.a.ctx, "agent:permission:done", id)
	}()
	runtime.EventsEmit(c.a.ctx, "agent:permission", PermissionRequest{ID: id, ToolCall: req.ToolCall, Options: req.Options})
	select {
	case opt := <-ch:
		if opt == "" {
			return acp.PermissionOutcome{Outcome: "cancelled"}
		}
		return acp.PermissionOutcome{Outcome: "selected", OptionID: opt}
	case <-ctx.Done():
		return acp.PermissionOutcome{Outcome: "cancelled"}
	}
}

// safeToolCall auto-approves reads and edits that stay inside the project.
func (a *App) safeToolCall(raw json.RawMessage) bool {
	var tc struct {
		Kind      string `json:"kind"`
		Locations []struct {
			Path string `json:"path"`
		} `json:"locations"`
	}
	if json.Unmarshal(raw, &tc) != nil {
		return false
	}
	switch tc.Kind {
	case "read", "search", "think", "fetch":
		return true
	case "edit", "delete", "move":
	default:
		return false
	}
	p := a.project()
	if p == nil || len(tc.Locations) == 0 {
		return false
	}
	for _, l := range tc.Locations {
		if _, err := p.resolve(l.Path); err != nil {
			return false
		}
	}
	return true
}

// ---- bound methods ----

// GetSettings returns persisted settings (agents, auto-approve…).
func (a *App) GetSettings() Settings { return a.settings.get() }

// SaveAgents replaces the configured agent list.
func (a *App) SaveAgents(agents []AgentConfig) Settings {
	return a.settings.update(func(s *Settings) { s.Agents = agents })
}

// SetAutoApprove toggles automatic approval of in-project edits.
func (a *App) SetAutoApprove(v bool) Settings {
	return a.settings.update(func(s *Settings) { s.AutoApprove = v })
}

// AgentState returns the current connection status.
func (a *App) AgentState() AgentStatus {
	a.agents.mu.Lock()
	defer a.agents.mu.Unlock()
	return a.agents.status
}

func (a *App) setStatus(st AgentStatus) {
	a.agents.mu.Lock()
	a.agents.status = st
	a.agents.mu.Unlock()
	runtime.EventsEmit(a.ctx, "agent:status", st)
}

// ConnectAgent launches the configured agent and opens a session in the project.
func (a *App) ConnectAgent(id string) error {
	p := a.project()
	if p == nil {
		return errors.New("open a project first")
	}
	var cfg *AgentConfig
	for _, c := range a.settings.get().Agents {
		if c.ID == id {
			c := c
			cfg = &c
		}
	}
	if cfg == nil {
		return fmt.Errorf("unknown agent %q", id)
	}
	a.DisconnectAgent()
	a.settings.update(func(s *Settings) { s.LastAgent = id })
	a.setStatus(AgentStatus{State: "connecting", AgentID: id, Name: cfg.Name, Message: "Starting " + cfg.Command + "…"})

	sess := &agentSession{cfg: *cfg, dir: p.dir}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
	defer cancel()
	refreshPath()
	ag, err := acp.Start(ctx, cfg.Command, cfg.Args, cfg.Env, p.dir, callbacks{a: a, sess: sess})
	if err != nil {
		if errors.Is(err, exec.ErrNotFound) {
			err = notInstalled(cfg.Command)
		}
		a.setStatus(AgentStatus{State: "error", AgentID: id, Name: cfg.Name, Message: err.Error()})
		return err
	}
	sess.agent = ag
	a.agents.mu.Lock()
	a.agents.sess = sess
	a.agents.mu.Unlock()
	go func() {
		<-ag.Done()
		a.agents.mu.Lock()
		current := a.agents.sess == sess
		if current {
			a.agents.sess = nil
		}
		a.agents.mu.Unlock()
		if current {
			a.setStatus(AgentStatus{State: "error", AgentID: id, Name: cfg.Name, Message: "Agent process exited"})
		}
	}()
	return a.openSession(sess)
}

func (a *App) openSession(sess *agentSession) error {
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Minute)
	defer cancel()
	err := sess.agent.NewSession(ctx, sess.dir, a.instructions(), a.mcpServersFor(sess.agent))
	if sess.agent.MCPRejected != nil {
		runtime.EventsEmit(a.ctx, "agent:log", "agent rejected the app-design MCP server (visual tools unavailable): "+sess.agent.MCPRejected.Error())
	}
	name := sess.cfg.Name
	if ag := sess.agent.Init.AgentInfo; ag != nil && ag.Title != "" {
		name = ag.Title
	}
	if acp.IsAuthRequired(err) {
		a.setStatus(AgentStatus{State: "auth", AgentID: sess.cfg.ID, Name: name, Message: "This agent needs you to sign in.", AuthMethods: sess.agent.Init.AuthMethods})
		return nil
	}
	if err != nil {
		a.setStatus(AgentStatus{State: "error", AgentID: sess.cfg.ID, Name: name, Message: err.Error()})
		return err
	}
	sess.primed = sess.agent.SystemPromptApplied
	a.applyModel(sess)
	a.setStatus(a.connectedStatus(sess, name))
	return nil
}

func (a *App) connectedStatus(sess *agentSession, name string) AgentStatus {
	return AgentStatus{State: "connected", AgentID: sess.cfg.ID, Name: name, Images: sess.agent.Init.SupportsImages(), Model: sess.agent.CurrentModel, Models: sess.agent.Models}
}

// applyModel remembers the models the agent offers and switches the new
// session to the user's preferred one.
func (a *App) applyModel(sess *agentSession) {
	ag := sess.agent
	var want string
	a.settings.update(func(s *Settings) {
		for i := range s.Agents {
			if s.Agents[i].ID == sess.cfg.ID {
				if len(ag.Models) > 0 {
					s.Agents[i].Models = ag.Models
				}
				want = s.Agents[i].Model
			}
		}
	})
	if want == "" || want == ag.CurrentModel || len(ag.Models) == 0 {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := ag.SetModel(ctx, want); err != nil {
		runtime.EventsEmit(a.ctx, "agent:log", "could not switch to the preferred model: "+err.Error())
	}
}

// SetAgentModel saves an agent's preferred model ("" = its default) and
// switches the live session to it when that agent is connected.
func (a *App) SetAgentModel(agentID, model string) (Settings, error) {
	s := a.settings.update(func(s *Settings) {
		for i := range s.Agents {
			if s.Agents[i].ID == agentID {
				s.Agents[i].Model = model
			}
		}
	})
	sess := a.session()
	if sess == nil || sess.cfg.ID != agentID || model == "" {
		return s, nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	if err := sess.agent.SetModel(ctx, model); err != nil {
		return s, err
	}
	a.agents.mu.Lock()
	name := a.agents.status.Name
	a.agents.mu.Unlock()
	a.setStatus(a.connectedStatus(sess, name))
	return s, nil
}

// Authenticate runs an agent-advertised auth method, then retries the session.
func (a *App) Authenticate(methodID string) error {
	sess := a.session()
	if sess == nil {
		return errors.New("no agent connected")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	a.setStatus(AgentStatus{State: "connecting", AgentID: sess.cfg.ID, Name: sess.cfg.Name, Message: "Waiting for sign-in…"})
	if err := sess.agent.Authenticate(ctx, methodID); err != nil {
		a.setStatus(AgentStatus{State: "auth", AgentID: sess.cfg.ID, Name: sess.cfg.Name, Message: err.Error(), AuthMethods: sess.agent.Init.AuthMethods})
		return err
	}
	return a.openSession(sess)
}

// NewChat starts a fresh session with the connected agent.
func (a *App) NewChat() error {
	sess := a.session()
	if sess == nil {
		return nil
	}
	a.CancelPrompt()
	return a.openSession(sess)
}

func (a *App) session() *agentSession {
	a.agents.mu.Lock()
	defer a.agents.mu.Unlock()
	return a.agents.sess
}

// DisconnectAgent stops the agent process.
func (a *App) DisconnectAgent() {
	a.agents.mu.Lock()
	sess := a.agents.sess
	a.agents.sess = nil
	a.agents.mu.Unlock()
	if sess != nil {
		if sess.cancelFn != nil {
			sess.cancelFn()
		}
		sess.agent.Close()
		a.setStatus(AgentStatus{State: "idle"})
	}
}

// PromptInput is one user turn. Images are data URLs (pasted screenshots).
type PromptInput struct {
	Text   string   `json:"text"`
	Images []string `json:"images"`
}

// SendPrompt starts a prompt turn; progress arrives through events.
func (a *App) SendPrompt(in PromptInput) error {
	sess := a.session()
	if sess == nil || sess.agent.SessionID == "" {
		return errors.New("connect an agent first")
	}
	if !sess.turnMu.TryLock() {
		return errors.New("the agent is still working. Wait or press stop")
	}
	var blocks []acp.ContentBlock
	if !sess.primed {
		blocks = append(blocks, acp.ContentBlock{Type: "text", Text: "<app-design-instructions>\n" + a.instructions() + "\n</app-design-instructions>"})
		sess.primed = true
	}
	blocks = append(blocks, acp.ContentBlock{Type: "text", Text: in.Text})
	if sess.agent.Init.SupportsImages() {
		for _, img := range in.Images {
			if mime, data, ok := parseDataURL(img); ok {
				blocks = append(blocks, acp.ContentBlock{Type: "image", MimeType: mime, Data: data})
			}
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	sess.cancelFn = cancel
	runtime.EventsEmit(a.ctx, "agent:turn", TurnEvent{State: "start"})
	go func() {
		defer sess.turnMu.Unlock()
		defer cancel()
		stop, err := sess.agent.Prompt(ctx, blocks)
		ev := TurnEvent{State: "end", StopReason: stop}
		if err != nil {
			if errors.Is(err, context.Canceled) {
				ev.StopReason = "cancelled"
			} else {
				ev.Error = err.Error()
			}
		}
		if p := a.project(); p != nil {
			a.syncFiles(p, "agent")
		}
		runtime.EventsEmit(a.ctx, "agent:turn", ev)
	}()
	return nil
}

func parseDataURL(s string) (mime, data string, ok bool) {
	if !strings.HasPrefix(s, "data:") {
		return "", "", false
	}
	head, body, found := strings.Cut(s[5:], ",")
	if !found || !strings.HasSuffix(head, ";base64") {
		return "", "", false
	}
	return strings.TrimSuffix(head, ";base64"), body, true
}

// CancelPrompt cancels the running turn and any pending permission prompts.
func (a *App) CancelPrompt() {
	sess := a.session()
	if sess == nil {
		return
	}
	sess.agent.Cancel()
	a.agents.permMu.Lock()
	for _, ch := range a.agents.perms {
		select {
		case ch <- "":
		default:
		}
	}
	a.agents.permMu.Unlock()
	// Give the agent a moment to answer with stopReason=cancelled, then
	// stop waiting on our side.
	go func(cancel context.CancelFunc) {
		time.Sleep(8 * time.Second)
		if cancel != nil {
			cancel()
		}
	}(sess.cancelFn)
}

// ResolvePermission answers a pending permission request ("" = cancel).
func (a *App) ResolvePermission(id, optionID string) {
	a.agents.permMu.Lock()
	ch := a.agents.perms[id]
	a.agents.permMu.Unlock()
	if ch != nil {
		select {
		case ch <- optionID:
		default:
		}
	}
}

// notInstalled says what to install when an agent's command isn't on PATH.
func notInstalled(command string) error {
	what := command
	if command == "npx" || command == "node" || command == "npm" {
		what = "Node.js (from nodejs.org)"
	}
	return fmt.Errorf("%q was not found. Install %s, then press Reconnect", command, what)
}
