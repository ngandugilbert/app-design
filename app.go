package main

import (
	"context"
	"sync"

	"app-design/internal/lang"
)

// App is the Wails-bound backend.
type App struct {
	ctx      context.Context
	settings *settingsStore
	pmu      sync.Mutex
	proj     *project
	agents   agentHost
}

// NewApp creates a new App application struct.
func NewApp() *App {
	return &App{settings: newSettingsStore(), agents: agentHost{perms: map[string]chan string{}, status: AgentStatus{State: "idle"}}}
}

func (a *App) startup(ctx context.Context) { a.ctx = ctx }

func (a *App) shutdown(ctx context.Context) {
	a.DisconnectAgent()
	a.closeProject()
}

// LanguageSpec returns the UIL reference shown in the help panel.
func (a *App) LanguageSpec() string { return lang.Spec }
