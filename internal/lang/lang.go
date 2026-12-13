// Package lang embeds the UIL language reference that is handed to agents.
package lang

import (
	_ "embed"
	"regexp"
	"strings"
)

//go:embed LANGUAGE.md
var Spec string

var (
	onlyRe   = regexp.MustCompile(`(?s)<!-- only:([a-z,]+) -->\r?\n(.*?)<!-- /only -->\r?\n?`)
	deviceRe = regexp.MustCompile(`(?m)^app\b.*?\bdevice=(\w+)`)
	flagRe   = regexp.MustCompile(`(?m)^app\b[^\n]*?\s(ios|android|web|desktop)(\s|$)`)
)

// Platform maps a device to its section group: phone, web or desktop.
func Platform(device string) string {
	switch device {
	case "web", "desktop":
		return device
	}
	return "phone"
}

// For returns the reference with only the sections for the project's device,
// so the agent's instructions stay short. Spec itself keeps every section.
func For(device string) string {
	p := Platform(device)
	return onlyRe.ReplaceAllStringFunc(Spec, func(block string) string {
		m := onlyRe.FindStringSubmatch(block)
		for _, want := range strings.Split(m[1], ",") {
			if want == p {
				return m[2]
			}
		}
		return ""
	})
}

// DeviceOf reads the platform from an app.ui file ("ios" when unset).
func DeviceOf(appUI string) string {
	if m := deviceRe.FindStringSubmatch(appUI); m != nil {
		return m[1]
	}
	if m := flagRe.FindStringSubmatch(appUI); m != nil {
		return m[1]
	}
	return "ios"
}

// Starter is written to app.ui for new projects.
const Starter = `app "My App" device=ios
theme
  primary #5B5BF0
  accent #FF7A59
  font Inter
  radius 14

screen Welcome
  col p24 g16 hf jc ac tc
    icon sparkles size=48 c=primary
    h1 : Describe your app
    text c=muted maxw=420 : Tell your agent what to build in the chat. Screens appear here as it works.
    btn "Get started" lg
`
