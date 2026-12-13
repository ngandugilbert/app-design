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
	viewer   *viewer
	external externalHost
	updates  updater
	cloud    cloudHost
}

// NewApp creates a new App application struct.
func NewApp() *App {
	return &App{settings: newSettingsStore(), agents: agentHost{perms: map[string]chan string{}, status: AgentStatus{State: "idle"}}}
}

func (a *App) startup(ctx context.Context) {
	a.ctx = ctx
	a.startViewer()
	if a.settings.get().MCP.Enabled {
		_ = a.startExternal()
	}
	a.startCloud()
	a.startUpdater()
}

func (a *App) shutdown(ctx context.Context) {
	a.stopExternal()
	a.DisconnectAgent()
	a.closeProject()
}

// LanguageSpec returns the UIL reference shown in the help panel.
func (a *App) LanguageSpec() string { return lang.Spec }
