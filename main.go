package main

import (
	"embed"
	"log"
	"os"

	"app-design/internal/mcpview"
	"app-design/internal/update"

	"github.com/wailsapp/wails/v3/pkg/application"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	// Stdio MCP bridge mode, launched by agents: app-design --mcp-bridge <url>
	if len(os.Args) >= 3 && os.Args[1] == "--mcp-bridge" {
		if err := mcpview.RunBridge(os.Args[2], os.Getenv("APP_DESIGN_MCP_TOKEN"), os.Stdin, os.Stdout); err != nil {
			os.Exit(1)
		}
		return
	}
	// Update helper mode (Windows), started from a copy in the download folder.
	if len(os.Args) >= 3 && os.Args[1] == update.HelperFlag {
		os.Exit(update.RunHelper(os.Args[2]))
	}
	app := NewApp()
	wapp := application.New(application.Options{
		Name:        "App Design",
		Description: "Design apps with your coding agent",
		Services:    []application.Service{application.NewService(app)},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: true,
		},
		Windows: application.WindowsOptions{
			AdditionalBrowserArgs: debugArgs(),
		},
	})
	app.app = wapp
	app.win = wapp.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:            "App Design",
		Width:            1440,
		Height:           900,
		MinWidth:         960,
		MinHeight:        600,
		BackgroundColour: application.NewRGB(17, 18, 22),
		URL:              "/",
	})
	if err := wapp.Run(); err != nil {
		log.Fatal(err)
	}
}

// debugArgs opens the WebView2 DevTools protocol on APP_DESIGN_DEBUG_PORT
// (Windows), for profiling the interface: memory snapshots, performance.
func debugArgs() []string {
	if p := os.Getenv("APP_DESIGN_DEBUG_PORT"); p != "" {
		return []string{"--remote-debugging-port=" + p}
	}
	return nil
}
