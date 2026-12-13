// Package mcpview is a tiny MCP server (Streamable HTTP, JSON responses) that
// lets agents *see* the design: it returns PNG renders of screens and the
// design-system board, produced by the running App Design canvas.
package mcpview

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

// AskFunc asks the UI for something: kind "list" (arg ignored) returns
// ListResult JSON; kind "render" (arg = screen name, "name@width" for a
// website / desktop screen at another frame width, or "@ds") returns
// RenderResult JSON.
type AskFunc func(ctx context.Context, kind, arg string) (json.RawMessage, error)

// ListResult is the UI's answer to a "list" request.
type ListResult struct {
	App     string `json:"app"`
	Device  string `json:"device"`
	Screens []struct {
		Name   string `json:"name"`
		File   string `json:"file"`
		Title  string `json:"title,omitempty"`
		Device string `json:"device,omitempty"`
	} `json:"screens"`
	Issues string `json:"issues"` // human-readable issue summary
	Busy   bool   `json:"busy"`   // the in-app agent is mid-turn
}

// RenderResult is the UI's answer to a "render" request.
type RenderResult struct {
	PNG    string `json:"png"` // data URL
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Label  string `json:"label"`
}

// Server implements MCP over HTTP POST (one JSON-RPC message per request).
type Server struct {
	Token string
	Ask   AskFunc
	// Skills lists enabled skills; Skill returns one skill's markdown.
	Skills func() []struct{ Name, Description string }
	Skill  func(name string) (string, error)
	// External is set on the server that agents outside the app connect to:
	// it adds tools to pick, read and edit designs.
	External *Host

	client atomic.Value // last clientInfo.name seen in initialize
}

// Host is what the external server needs from the app.
type Host struct {
	Current func() string                     // open design folder, "" if none
	Designs func() []string                   // recently opened design folders
	Create  func(name string) (string, error) // makes a new design folder
	Spec    func() string                     // UIL reference for the open design
	OnCall  func(client, tool string)         // activity, for the settings panel
}

type rpcMsg struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type rpcErr struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
}

var supportedVersions = []string{"2025-06-18", "2025-03-26", "2024-11-05"}

var tools = []map[string]any{
	{
		"name":        "view_screen",
		"title":       "View screen",
		"description": "Render one screen of the current App Design project to a PNG, exactly as the user sees it on the canvas (its viewport, real colors/fonts/icons). Use it after creating or changing a screen to check layout, spacing, alignment, contrast and overflow. Don't rely on the UIL source alone. For websites and desktop apps, pass width to see another frame size (breakpoints follow it).",
		"inputSchema": map[string]any{
			"type": "object",
			"properties": map[string]any{
				"screen": map[string]any{"type": "string", "description": "Screen name as declared with `screen <Name>` (see list_screens)."},
				"width":  map[string]any{"type": "integer", "description": "Websites and desktop apps only: frame width in px, e.g. 390 (mobile), 768 (tablet), 1440 (desktop). Omit for the size shown on the canvas.", "minimum": 320, "maximum": 2560},
			},
			"required": []string{"screen"},
		},
	},
	{
		"name":        "view_responsive",
		"title":       "View screen at several widths",
		"description": "Websites and desktop apps: render one screen at mobile, tablet and desktop widths (websites 390/768/1440, desktop apps 800/1024/1280) to check that the layout adapts at each breakpoint.",
		"inputSchema": map[string]any{
			"type":       "object",
			"properties": map[string]any{"screen": map[string]any{"type": "string", "description": "Screen name (see list_screens)."}},
			"required":   []string{"screen"},
		},
	},
	{
		"name":        "view_design_system",
		"title":       "View design system",
		"description": "Render the design-system board (color palette, typography scale, corners and elevation) generated from the theme in app.ui.",
		"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
	},
	{
		"name":        "view_all_screens",
		"title":       "View all screens",
		"description": "Render every screen (up to 8) so you can check consistency across the flow. Prefer view_screen for a single screen.",
		"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
	},
	{
		"name":        "list_skills",
		"title":       "List design skills",
		"description": "List the design skills available in this project (focused guides on layout, typography, platform patterns, forms, checkout…) with when to use each.",
		"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
	},
	{
		"name":        "get_skill",
		"title":       "Load a design skill",
		"description": "Load the full guide for a design skill before working on a matching task. Returns markdown with rules and UIL examples.",
		"inputSchema": map[string]any{
			"type":       "object",
			"properties": map[string]any{"name": map[string]any{"type": "string", "description": "Skill name from list_skills, e.g. forms-input."}},
			"required":   []string{"name"},
		},
	},
	{
		"name":        "list_screens",
		"title":       "List screens",
		"description": "List the screens in the design (name and file) plus the current lint issues.",
		"inputSchema": map[string]any{"type": "object", "properties": map[string]any{}},
	},
}

// ServeHTTP handles POST /mcp.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if !localOrigin(r) {
		http.Error(w, "forbidden origin", http.StatusForbidden)
		return
	}
	if !s.authorized(r) {
		http.Error(w, "unauthorized", http.StatusUnauthorized)
		return
	}
	if r.Method != http.MethodPost {
		// no server-initiated stream
		w.Header().Set("Allow", "POST")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	resp, ok := s.Handle(r.Context(), body)
	if !ok {
		w.WriteHeader(http.StatusAccepted)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(resp)
}

func (s *Server) authorized(r *http.Request) bool {
	if s.Token == "" {
		return true
	}
	got := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if got == "" {
		got = r.URL.Query().Get("token")
	}
	return subtle.ConstantTimeCompare([]byte(got), []byte(s.Token)) == 1
}

// Handle processes one JSON-RPC message. ok=false means it was a
// notification/response and needs no reply.
func (s *Server) Handle(ctx context.Context, raw []byte) (resp []byte, ok bool) {
	var m rpcMsg
	if err := json.Unmarshal(raw, &m); err != nil {
		return reply(nil, nil, &rpcErr{-32700, "parse error"}), true
	}
	if len(m.ID) == 0 || m.Method == "" {
		return nil, false // notification or a response to us
	}
	result, rerr := s.dispatch(ctx, m)
	return reply(m.ID, result, rerr), true
}

func reply(id json.RawMessage, result any, e *rpcErr) []byte {
	out := map[string]any{"jsonrpc": "2.0", "id": id}
	if id == nil {
		out["id"] = nil
	}
	if e != nil {
		out["error"] = e
	} else {
		out["result"] = result
	}
	b, _ := json.Marshal(out)
	return b
}

func (s *Server) dispatch(ctx context.Context, m rpcMsg) (any, *rpcErr) {
	switch m.Method {
	case "initialize":
		var p struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(m.Params, &p)
		var ci struct {
			ClientInfo struct {
				Name  string `json:"name"`
				Title string `json:"title"`
			} `json:"clientInfo"`
		}
		_ = json.Unmarshal(m.Params, &ci)
		if n := firstNonEmpty(ci.ClientInfo.Title, ci.ClientInfo.Name); n != "" {
			s.client.Store(n)
		}
		version := supportedVersions[0]
		for _, v := range supportedVersions {
			if v == p.ProtocolVersion {
				version = v
			}
		}
		return map[string]any{
			"protocolVersion": version,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "app-design", "title": "App Design canvas", "version": "0.1.0"},
			"instructions":    s.instructions(),
		}, nil
	case "ping":
		return map[string]any{}, nil
	case "tools/list":
		if s.External != nil {
			return map[string]any{"tools": append(append([]map[string]any{}, externalTools...), tools...)}, nil
		}
		return map[string]any{"tools": tools}, nil
	case "tools/call":
		var p struct {
			Name      string         `json:"name"`
			Arguments map[string]any `json:"arguments"`
		}
		if err := json.Unmarshal(m.Params, &p); err != nil {
			return nil, &rpcErr{-32602, "invalid params"}
		}
		if s.External != nil && s.External.OnCall != nil {
			c, _ := s.client.Load().(string)
			s.External.OnCall(c, p.Name)
		}
		content, err := s.call(ctx, p.Name, p.Arguments)
		if err != nil {
			// tool errors are results, so the model can see and react to them
			return map[string]any{"content": []map[string]any{{"type": "text", "text": err.Error()}}, "isError": true}, nil
		}
		return map[string]any{"content": content}, nil
	case "resources/list":
		return map[string]any{"resources": []any{}}, nil
	case "prompts/list":
		return map[string]any{"prompts": []any{}}, nil
	}
	return nil, &rpcErr{-32601, "method not found: " + m.Method}
}

func (s *Server) list(ctx context.Context) (*ListResult, error) {
	raw, err := s.Ask(ctx, "list", "")
	if err != nil {
		return nil, err
	}
	var l ListResult
	if err := json.Unmarshal(raw, &l); err != nil {
		return nil, err
	}
	return &l, nil
}

func (s *Server) render(ctx context.Context, target string) ([]map[string]any, error) {
	raw, err := s.Ask(ctx, "render", target)
	if err != nil {
		return nil, err
	}
	var r RenderResult
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil, err
	}
	data, mime, err := splitDataURL(r.PNG)
	if err != nil {
		return nil, err
	}
	return []map[string]any{
		{"type": "text", "text": fmt.Sprintf("%s: %dx%d px render", r.Label, r.Width, r.Height)},
		{"type": "image", "data": data, "mimeType": mime},
	}, nil
}

func (s *Server) call(ctx context.Context, name string, args map[string]any) ([]map[string]any, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	if s.External != nil {
		if out, err, ok := s.callExternal(ctx, name, args); ok {
			return out, err
		}
		if name != "list_skills" && name != "get_skill" && s.External.Current() == "" {
			return nil, errNoDesign
		}
	}
	switch name {
	case "list_skills":
		if s.Skills == nil {
			return nil, errors.New("skills are not available")
		}
		list := s.Skills()
		if len(list) == 0 {
			return []map[string]any{{"type": "text", "text": "No skills are enabled in this project."}}, nil
		}
		var b strings.Builder
		for _, sk := range list {
			fmt.Fprintf(&b, "- %s: %s\n", sk.Name, sk.Description)
		}
		return []map[string]any{{"type": "text", "text": b.String()}}, nil
	case "get_skill":
		if s.Skill == nil {
			return nil, errors.New("skills are not available")
		}
		n, _ := args["name"].(string)
		body, err := s.Skill(strings.TrimSpace(n))
		if err != nil {
			return nil, err
		}
		return []map[string]any{{"type": "text", "text": body}}, nil
	case "list_screens":
		l, err := s.list(ctx)
		if err != nil {
			return nil, err
		}
		var b strings.Builder
		fmt.Fprintf(&b, "App %q (%s), %d screens:\n", l.App, l.Device, len(l.Screens))
		for _, sc := range l.Screens {
			fmt.Fprintf(&b, "- %s (%s)\n", sc.Name, sc.File)
		}
		b.WriteString("\nIssues: " + l.Issues)
		return []map[string]any{{"type": "text", "text": b.String()}}, nil
	case "view_screen":
		screen, _ := args["screen"].(string)
		if strings.TrimSpace(screen) == "" {
			return nil, errors.New("screen is required; call list_screens to see the names")
		}
		target := strings.TrimSpace(screen)
		if w, ok := intArg(args["width"]); ok {
			if w < 320 || w > 2560 {
				return nil, errors.New("width must be between 320 and 2560")
			}
			target = fmt.Sprintf("%s@%d", target, w)
		}
		return s.render(ctx, target)
	case "view_responsive":
		screen, _ := args["screen"].(string)
		screen = strings.TrimSpace(screen)
		if screen == "" {
			return nil, errors.New("screen is required; call list_screens to see the names")
		}
		l, err := s.list(ctx)
		if err != nil {
			return nil, err
		}
		device := l.Device
		for _, sc := range l.Screens {
			if strings.EqualFold(sc.Name, screen) && sc.Device != "" {
				device = sc.Device
			}
		}
		var widths []int
		switch device {
		case "web":
			widths = []int{390, 768, 1440}
		case "desktop":
			widths = []int{800, 1024, 1280}
		default:
			return nil, fmt.Errorf("%s is a phone screen (%s) with one fixed viewport; use view_screen", screen, device)
		}
		var out []map[string]any
		for _, w := range widths {
			c, err := s.render(ctx, fmt.Sprintf("%s@%d", screen, w))
			if err != nil {
				out = append(out, map[string]any{"type": "text", "text": fmt.Sprintf("%dpx: %s", w, err)})
				continue
			}
			out = append(out, c...)
		}
		return out, nil
	case "view_design_system":
		return s.render(ctx, "@ds")
	case "view_all_screens":
		l, err := s.list(ctx)
		if err != nil {
			return nil, err
		}
		if len(l.Screens) == 0 {
			return nil, errors.New("the design has no screens yet")
		}
		var out []map[string]any
		for i, sc := range l.Screens {
			if i == 8 {
				out = append(out, map[string]any{"type": "text", "text": fmt.Sprintf("(%d more screens not rendered; use view_screen)", len(l.Screens)-8)})
				break
			}
			c, err := s.render(ctx, sc.Name)
			if err != nil {
				out = append(out, map[string]any{"type": "text", "text": sc.Name + ": " + err.Error()})
				continue
			}
			out = append(out, c...)
		}
		return out, nil
	}
	return nil, fmt.Errorf("unknown tool %q", name)
}

// intArg reads a JSON number argument.
func intArg(v any) (int, bool) {
	switch n := v.(type) {
	case float64:
		return int(n), true
	case int:
		return n, true
	case string:
		var i int
		if _, err := fmt.Sscanf(n, "%d", &i); err == nil {
			return i, true
		}
	}
	return 0, false
}

func splitDataURL(s string) (data, mime string, err error) {
	if !strings.HasPrefix(s, "data:") {
		return "", "", errors.New("render failed: no image returned")
	}
	head, body, ok := strings.Cut(s[5:], ",")
	if !ok || !strings.HasSuffix(head, ";base64") {
		return "", "", errors.New("render failed: bad image data")
	}
	if _, err := base64.StdEncoding.DecodeString(body); err != nil {
		return "", "", errors.New("render failed: bad base64")
	}
	return body, strings.TrimSuffix(head, ";base64"), nil
}

func (s *Server) instructions() string {
	if s.External == nil {
		return "Visual access to the App Design canvas. Call view_screen after you create or change a screen to see the real render (for websites and desktop apps, also at other widths or with view_responsive); call view_design_system to see the theme."
	}
	return externalInstructions
}

func firstNonEmpty(v ...string) string {
	for _, s := range v {
		if strings.TrimSpace(s) != "" {
			return strings.TrimSpace(s)
		}
	}
	return ""
}

// localOrigin rejects browser requests from web pages (DNS rebinding, CSRF):
// MCP clients send no Origin, or a localhost one.
func localOrigin(r *http.Request) bool {
	o := r.Header.Get("Origin")
	if o == "" || o == "null" {
		return true
	}
	o = strings.TrimPrefix(strings.TrimPrefix(o, "http://"), "https://")
	host := o
	if h, _, ok := strings.Cut(o, ":"); ok {
		host = h
	}
	if strings.HasPrefix(o, "[::1]") {
		host = "[::1]"
	}
	return host == "localhost" || host == "127.0.0.1" || host == "[::1]" || host == "wails.localhost"
}
