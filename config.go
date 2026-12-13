package main

import (
	"encoding/json"

	"app-design/internal/acp"
	"maps"
	"os"
	"path/filepath"
	"sync"
)

// AgentConfig describes how to launch a local ACP agent.
type AgentConfig struct {
	ID      string            `json:"id"`
	Name    string            `json:"name"`
	Command string            `json:"command"`
	Args    []string          `json:"args"`
	Env     map[string]string `json:"env,omitempty"`
	// Model is the preferred model id, applied to every new session ("" =
	// the agent's default). Models caches what the agent offered last time,
	// so the choice can be made before connecting.
	Model  string          `json:"model,omitempty"`
	Models []acp.ModelInfo `json:"models,omitempty"`
}

// Settings is persisted in the user config dir.
type Settings struct {
	Agents      []AgentConfig `json:"agents"`
	Recent      []string      `json:"recent"`
	AutoApprove bool          `json:"autoApprove"`
	LastAgent   string        `json:"lastAgent"`
	// CloudDirs maps cloud project ids to their folders on this device.
	CloudDirs map[string]string `json:"cloudDirs,omitempty"`
	// MCP is the server that agents outside the app connect to.
	MCP ExternalMCP `json:"mcp"`
	// Updates: the background check is on unless NoUpdateCheck; a skipped
	// version doesn't show its notice.
	NoUpdateCheck  bool   `json:"noUpdateCheck,omitempty"`
	SkippedVersion string `json:"skippedVersion,omitempty"`
}

// ExternalMCP keeps the external server's address and key stable across
// restarts, so agent configs keep working.
type ExternalMCP struct {
	Enabled bool   `json:"enabled"`
	Port    int    `json:"port,omitempty"`
	Token   string `json:"token,omitempty"`
}

func defaultAgents() []AgentConfig {
	return []AgentConfig{
		{ID: "claude", Name: "Claude Code", Command: "npx", Args: []string{"-y", "@agentclientprotocol/claude-agent-acp"}},
		{ID: "codex", Name: "Codex", Command: "npx", Args: []string{"-y", "@zed-industries/codex-acp"}},
		{ID: "gemini", Name: "Gemini CLI", Command: "gemini", Args: []string{"--acp"}},
		{ID: "copilot", Name: "GitHub Copilot", Command: "copilot", Args: []string{"--acp", "--stdio"}},
		{ID: "opencode", Name: "OpenCode", Command: "opencode", Args: []string{"acp"}},
		{ID: "cursor", Name: "Cursor Agent", Command: "cursor-agent", Args: []string{"acp"}},
	}
}

type settingsStore struct {
	mu   sync.Mutex
	path string
	s    Settings
}

func newSettingsStore() *settingsStore {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	st := &settingsStore{path: filepath.Join(dir, "app-design", "settings.json")}
	st.s = Settings{Agents: defaultAgents(), AutoApprove: true}
	if b, err := os.ReadFile(st.path); err == nil {
		var s Settings
		if json.Unmarshal(b, &s) == nil {
			if len(s.Agents) == 0 {
				s.Agents = defaultAgents()
			}
			st.s = s
		}
	}
	return st
}

func (st *settingsStore) get() Settings {
	st.mu.Lock()
	defer st.mu.Unlock()
	s := st.s
	s.CloudDirs = maps.Clone(s.CloudDirs) // updated while callers hold the copy
	return s
}

func (st *settingsStore) update(fn func(*Settings)) Settings {
	st.mu.Lock()
	defer st.mu.Unlock()
	fn(&st.s)
	_ = os.MkdirAll(filepath.Dir(st.path), 0o755)
	if b, err := json.MarshalIndent(st.s, "", "  "); err == nil {
		_ = os.WriteFile(st.path, b, 0o644)
	}
	return st.s
}
