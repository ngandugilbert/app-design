package main

import (
	"embed"
	"os"

	"app-design/internal/mcpview"
	"app-design/internal/update"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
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
	err := wails.Run(&options.App{
		Title:     "App Design",
		Width:     1440,
		Height:    900,
		MinWidth:  960,
		MinHeight: 600,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 17, G: 18, B: 22, A: 1},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind:             []interface{}{app},
	})
	if err != nil {
		println("Error:", err.Error())
	}
}
