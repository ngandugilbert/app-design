package mcpview

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"sort"
	"strings"
)

var errNoDesign = errors.New("no design is open in App Design. Call list_designs, then open_design (or create_design)")

const externalInstructions = `App Design is a desktop app where UI designs (mobile apps, websites, desktop apps) are written in UIL, a small indentation-based UI language stored in .ui files, and rendered live on a canvas the user is watching.

Workflow:
1. get_design shows the design linked right now. To work on another one call list_designs and open_design (or create_design for a new one).
2. Before writing UIL, call get_language once: it is the full reference for the design's platform.
3. Read files with read_file, change them with edit_file (small edits) or write_file (whole files). Every save appears on the user's canvas immediately, can be undone there, and returns the lint issues to fix.
4. Check your work visually with view_screen (and view_responsive for websites and desktop apps).
5. list_comments returns feedback the user pinned on the canvas; answer with reply_comment.

To build the design in real code, use read_file for structure, get_theme for exact color, font and radius tokens, and view_screen for the look.`

var noArgs = map[string]any{"type": "object", "properties": map[string]any{}}

func obj(props map[string]any, required ...string) map[string]any {
	o := map[string]any{"type": "object", "properties": props}
	if len(required) > 0 {
		o["required"] = required
	}
	return o
}

func str(desc string) map[string]any { return map[string]any{"type": "string", "description": desc} }

var externalTools = []map[string]any{
	{
		"name": "get_design", "title": "Linked design",
		"description": "Show the design open in App Design right now: its folder, app name, platform, screens with their files, current lint issues, and whether the app's own agent is busy editing it.",
		"inputSchema": noArgs,
	},
	{
		"name": "list_designs", "title": "List designs",
		"description": "List design folders recently opened in App Design (the open one is marked).",
		"inputSchema": noArgs,
	},
	{
		"name": "open_design", "title": "Open a design",
		"description": "Open a design folder in App Design so the other tools work on it. The user's canvas switches to it. A folder without .ui files is set up as a new design.",
		"inputSchema": obj(map[string]any{"path": str("Absolute folder path, e.g. from list_designs.")}, "path"),
	},
	{
		"name": "create_design", "title": "Create a design",
		"description": "Create a new design in the App Design projects folder and open it.",
		"inputSchema": obj(map[string]any{
			"name":     str("Project name, e.g. Plant Care."),
			"platform": map[string]any{"type": "string", "enum": []string{"ios", "android", "web", "desktop"}, "description": "What it is designed for. Default ios."},
		}, "name"),
	},
	{
		"name": "get_language", "title": "UIL reference",
		"description": "The UIL language reference for the open design's platform, plus the list of design skills. Read it before writing .ui files.",
		"inputSchema": noArgs,
	},
	{
		"name": "read_file", "title": "Read design file",
		"description": "Read a .ui file of the open design. Omit file to read every file.",
		"inputSchema": obj(map[string]any{"file": str("File name relative to the design folder, e.g. home.ui. Omit for all files.")}),
	},
	{
		"name": "write_file", "title": "Write design file",
		"description": "Create or replace a .ui file. The canvas updates at once and the user can undo it. Returns the design's lint issues after the save.",
		"inputSchema": obj(map[string]any{
			"file":    str("File name, e.g. settings.ui (must end in .ui)."),
			"content": str("The complete file content in UIL."),
		}, "file", "content"),
	},
	{
		"name": "edit_file", "title": "Edit design file",
		"description": "Replace one exact piece of text in a .ui file (it must occur exactly once; include surrounding lines to make it unique). Returns the lint issues after the save.",
		"inputSchema": obj(map[string]any{
			"file":     str("File name, e.g. home.ui."),
			"old_text": str("The exact text to replace, including indentation."),
			"new_text": str("The replacement text. Empty deletes old_text."),
		}, "file", "old_text", "new_text"),
	},
	{
		"name": "delete_file", "title": "Delete design file",
		"description": "Delete a .ui file from the open design (the user can undo it).",
		"inputSchema": obj(map[string]any{"file": str("File name, e.g. old.ui.")}, "file"),
	},
	{
		"name": "get_theme", "title": "Design tokens",
		"description": "The resolved theme of the open design as JSON: color tokens (hex), fonts, corner radius and light or dark. Use it to build the design in code.",
		"inputSchema": noArgs,
	},
	{
		"name": "list_comments", "title": "List canvas comments",
		"description": "Feedback the user pinned on the canvas: each comment's number, screen, element, source line, text and replies.",
		"inputSchema": obj(map[string]any{"include_resolved": map[string]any{"type": "boolean", "description": "Also list resolved comments. Default false."}}),
	},
	{
		"name": "reply_comment", "title": "Reply to a comment",
		"description": "Reply to a canvas comment, for example to say what you changed, and optionally mark it resolved.",
		"inputSchema": obj(map[string]any{
			"comment": map[string]any{"type": "integer", "description": "The comment number from list_comments."},
			"text":    str("Your reply."),
			"resolve": map[string]any{"type": "boolean", "description": "Mark the comment resolved. Default false."},
		}, "comment", "text"),
	},
}

func text(t string) []map[string]any { return []map[string]any{{"type": "text", "text": t}} }

func strArg(args map[string]any, k string) string {
	v, _ := args[k].(string)
	return v
}

// callExternal runs the external-only tools; ok=false means name isn't one.
func (s *Server) callExternal(ctx context.Context, name string, args map[string]any) (out []map[string]any, err error, ok bool) {
	h := s.External
	needDesign := func() error {
		if h.Current() == "" {
			return errNoDesign
		}
		return nil
	}
	switch name {
	case "list_designs":
		cur := h.Current()
		list := h.Designs()
		if len(list) == 0 && cur == "" {
			return text("No designs yet. Use create_design to start one."), nil, true
		}
		var b strings.Builder
		if cur != "" {
			fmt.Fprintf(&b, "- %s (open now)\n", cur)
		}
		for _, d := range list {
			if !strings.EqualFold(d, cur) {
				fmt.Fprintf(&b, "- %s\n", d)
			}
		}
		return text(b.String()), nil, true

	case "open_design", "create_design":
		var dir, device string
		if name == "open_design" {
			dir = strings.TrimSpace(strArg(args, "path"))
			if dir == "" || !filepath.IsAbs(dir) {
				return nil, errors.New("path must be an absolute folder path"), true
			}
		} else {
			device = strArg(args, "platform")
			switch device {
			case "", "ios", "android", "web", "desktop":
			default:
				return nil, errors.New("platform must be ios, android, web or desktop"), true
			}
			n := strings.TrimSpace(strArg(args, "name"))
			if n == "" {
				return nil, errors.New("name is required"), true
			}
			if dir, err = h.Create(n); err != nil {
				return nil, err, true
			}
		}
		arg, _ := json.Marshal(map[string]string{"dir": dir, "device": device})
		if _, err := s.Ask(ctx, "open", string(arg)); err != nil {
			return nil, err, true
		}
		out, err := s.designSummary(ctx)
		return out, err, true

	case "get_design":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		out, err := s.designSummary(ctx)
		return out, err, true

	case "get_language":
		return text(h.Spec()), nil, true

	case "read_file":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		file := strings.TrimSpace(strArg(args, "file"))
		files, err := s.files(ctx, file)
		if err != nil {
			return nil, err, true
		}
		if file != "" {
			return text(files[file]), nil, true
		}
		names := make([]string, 0, len(files))
		for n := range files {
			names = append(names, n)
		}
		sort.Strings(names)
		var b strings.Builder
		for _, n := range names {
			fmt.Fprintf(&b, "=== %s ===\n%s\n\n", n, strings.TrimRight(files[n], "\n"))
		}
		return text(b.String()), nil, true

	case "write_file":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		out, err := s.write(ctx, strArg(args, "file"), strArg(args, "content"))
		return out, err, true

	case "edit_file":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		file := strings.TrimSpace(strArg(args, "file"))
		old, repl := strArg(args, "old_text"), strArg(args, "new_text")
		if file == "" || old == "" {
			return nil, errors.New("file and old_text are required"), true
		}
		files, err := s.files(ctx, file)
		if err != nil {
			return nil, err, true
		}
		src := files[file]
		// tolerate CRLF files and LF arguments (or the reverse)
		if !strings.Contains(src, old) && strings.Contains(src, "\r\n") {
			old = strings.ReplaceAll(strings.ReplaceAll(old, "\r\n", "\n"), "\n", "\r\n")
			repl = strings.ReplaceAll(strings.ReplaceAll(repl, "\r\n", "\n"), "\n", "\r\n")
		}
		switch n := strings.Count(src, old); n {
		case 0:
			return nil, fmt.Errorf("old_text was not found in %s; read_file it again and copy the text exactly", file), true
		case 1:
		default:
			return nil, fmt.Errorf("old_text occurs %d times in %s; include more surrounding lines so it is unique", n, file), true
		}
		out, err := s.write(ctx, file, strings.Replace(src, old, repl, 1))
		return out, err, true

	case "delete_file":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		file := strings.TrimSpace(strArg(args, "file"))
		if file == "" {
			return nil, errors.New("file is required"), true
		}
		raw, err := s.Ask(ctx, "delete", file)
		if err != nil {
			return nil, err, true
		}
		return text("Deleted " + file + ".\n\n" + issuesOf(raw)), nil, true

	case "get_theme":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		raw, err := s.Ask(ctx, "theme", "")
		if err != nil {
			return nil, err, true
		}
		return text(string(raw)), nil, true

	case "list_comments":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		raw, err := s.Ask(ctx, "comments", "")
		if err != nil {
			return nil, err, true
		}
		var cs []struct {
			N        int    `json:"n"`
			Screen   string `json:"screen"`
			Label    string `json:"label"`
			File     string `json:"file"`
			Line     int    `json:"line"`
			Text     string `json:"text"`
			Resolved bool   `json:"resolved"`
			Replies  []struct {
				Author string `json:"author"`
				Text   string `json:"text"`
			} `json:"replies"`
		}
		if err := json.Unmarshal(raw, &cs); err != nil {
			return nil, err, true
		}
		all, _ := args["include_resolved"].(bool)
		var b strings.Builder
		shown := 0
		for _, c := range cs {
			if c.Resolved && !all {
				continue
			}
			shown++
			state := ""
			if c.Resolved {
				state = " (resolved)"
			}
			fmt.Fprintf(&b, "[C%d]%s on %s, element %q at %s:%d\n  user: %s\n", c.N, state, c.Screen, c.Label, c.File, c.Line, c.Text)
			for _, r := range c.Replies {
				who := "user"
				if r.Author == "agent" {
					who = "agent"
				}
				fmt.Fprintf(&b, "  %s: %s\n", who, r.Text)
			}
		}
		if shown == 0 {
			return text("No open comments."), nil, true
		}
		return text(b.String()), nil, true

	case "reply_comment":
		if err := needDesign(); err != nil {
			return nil, err, true
		}
		n, okN := intArg(args["comment"])
		msg := strings.TrimSpace(strArg(args, "text"))
		if !okN || msg == "" {
			return nil, errors.New("comment (number) and text are required"), true
		}
		resolve, _ := args["resolve"].(bool)
		arg, _ := json.Marshal(map[string]any{"n": n, "text": msg, "resolve": resolve})
		if _, err := s.Ask(ctx, "comment", string(arg)); err != nil {
			return nil, err, true
		}
		done := fmt.Sprintf("Replied to C%d.", n)
		if resolve {
			done = fmt.Sprintf("Replied to C%d and marked it resolved.", n)
		}
		return text(done), nil, true
	}
	return nil, nil, false
}

func (s *Server) files(ctx context.Context, file string) (map[string]string, error) {
	raw, err := s.Ask(ctx, "files", file)
	if err != nil {
		return nil, err
	}
	var files map[string]string
	if err := json.Unmarshal(raw, &files); err != nil {
		return nil, err
	}
	if file != "" {
		if _, ok := files[file]; !ok {
			return nil, fmt.Errorf("no file named %s; get_design lists the files", file)
		}
	}
	return files, nil
}

func (s *Server) write(ctx context.Context, file, content string) ([]map[string]any, error) {
	file = strings.TrimSpace(file)
	if !strings.EqualFold(filepath.Ext(file), ".ui") {
		return nil, errors.New("file must be a .ui file, e.g. home.ui")
	}
	arg, _ := json.Marshal(map[string]string{"file": file, "content": content})
	raw, err := s.Ask(ctx, "write", string(arg))
	if err != nil {
		return nil, err
	}
	msg := "Saved " + file + ". It is on the canvas now; check it with view_screen.\n\n" + issuesOf(raw)
	var r struct {
		Busy bool `json:"busy"`
	}
	if json.Unmarshal(raw, &r) == nil && r.Busy {
		msg += "\n\nNote: App Design's own agent is editing this design right now, so your changes may collide with its edits."
	}
	return text(msg), nil
}

func issuesOf(raw json.RawMessage) string {
	var r struct {
		Issues string `json:"issues"`
	}
	_ = json.Unmarshal(raw, &r)
	if r.Issues == "" {
		return "Issues: none."
	}
	return "Issues: " + r.Issues
}

func (s *Server) designSummary(ctx context.Context) ([]map[string]any, error) {
	l, err := s.list(ctx)
	if err != nil {
		return nil, err
	}
	platform := map[string]string{"ios": "iPhone app", "android": "Android app", "web": "website", "desktop": "desktop app"}[l.Device]
	if platform == "" {
		platform = l.Device
	}
	var b strings.Builder
	fmt.Fprintf(&b, "Design %q, a %s, in %s\n\nScreens:\n", l.App, platform, s.External.Current())
	if len(l.Screens) == 0 {
		b.WriteString("(none yet)\n")
	}
	for _, sc := range l.Screens {
		extra := ""
		if sc.Device != "" && sc.Device != l.Device {
			extra = ", " + sc.Device
		}
		fmt.Fprintf(&b, "- %s (%s%s)\n", sc.Name, sc.File, extra)
	}
	b.WriteString("\nIssues: " + l.Issues)
	if l.Busy {
		b.WriteString("\n\nApp Design's own agent is editing this design right now. Wait for it, or coordinate with the user, before writing files.")
	}
	return text(b.String()), nil
}
