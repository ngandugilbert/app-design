package main

import (
	"encoding/json"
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
}

// Settings is persisted in the user config dir.
type Settings struct {
	Agents      []AgentConfig `json:"agents"`
	Recent      []string      `json:"recent"`
	AutoApprove bool          `json:"autoApprove"`
	LastAgent   string        `json:"lastAgent"`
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
	return st.s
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
