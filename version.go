package main

import (
	_ "embed"
	"regexp"
	"strings"
)

//go:embed build/config.yml
var buildConfig []byte

// version is set by release builds: -ldflags "-X main.version=1.2.3".
// Otherwise the info.version in build/config.yml is used.
var version = ""

// updateRepo is the GitHub repository releases are published to; release
// builds can override it with -ldflags "-X main.updateRepo=owner/name".
var updateRepo = "ngandugilbert/app-design"

// configVersion matches `  version: "1.2.3"` in the info block of build/config.yml.
var configVersion = regexp.MustCompile(`(?m)^  version:\s*"?([^"#\s]+)"?`)

func appVersion() string {
	if v := strings.TrimPrefix(strings.TrimSpace(version), "v"); v != "" {
		return v
	}
	if m := configVersion.FindSubmatch(buildConfig); m != nil {
		return string(m[1])
	}
	return "0.0.0"
}
