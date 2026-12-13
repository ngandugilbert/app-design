package main

import (
	"context"
	"sync"

	"app-design/internal/lang"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// App is the backend service the frontend calls.
type App struct {
	ctx      context.Context // valid while the app runs; cancelled at shutdown
	app      *application.App
	win      *application.WebviewWindow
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

// ServiceStartup runs once the application starts (Wails service lifecycle).
func (a *App) ServiceStartup(ctx context.Context, _ application.ServiceOptions) error {
	a.startup(ctx)
	return nil
}

// ServiceShutdown runs as the application quits.
func (a *App) ServiceShutdown() error {
	a.shutdown()
	return nil
}

// emit sends an event to the frontend; its listeners receive data.
func (a *App) emit(name string, data any) {
	if a.app != nil {
		a.app.Event.Emit(name, data)
	}
}

// setTitle sets the window title.
func (a *App) setTitle(title string) {
	if a.win != nil {
		a.win.SetTitle(title)
	}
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

func (a *App) shutdown() {
	a.stopExternal()
	a.DisconnectAgent()
	a.closeProject()
}

// LanguageSpec returns the UIL reference shown in the help panel.
func (a *App) LanguageSpec() string { return lang.Spec }
