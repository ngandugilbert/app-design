package main

import (
	_ "embed"
	"encoding/json"
	"strings"
)

//go:embed wails.json
var wailsJSON []byte

// version is set by release builds: -ldflags "-X main.version=1.2.3".
// Otherwise the productVersion in wails.json is used.
var version = ""

// updateRepo is the GitHub repository releases are published to; release
// builds can override it with -ldflags "-X main.updateRepo=owner/name".
var updateRepo = "ngandugilbert/app-design"

func appVersion() string {
	if v := strings.TrimPrefix(strings.TrimSpace(version), "v"); v != "" {
		return v
	}
	var w struct {
		Info struct {
			ProductVersion string `json:"productVersion"`
		} `json:"info"`
	}
	_ = json.Unmarshal(wailsJSON, &w)
	if w.Info.ProductVersion == "" {
		return "0.0.0"
	}
	return w.Info.ProductVersion
}
