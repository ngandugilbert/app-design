// Package skills provides design "skills": focused guides with a name and a
// "when to use" description. Agents see an index and load full skills on
// demand. Built-ins are embedded; projects can add or override skills in
// .appdesign/skills/<name>.md.
package skills

import (
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
)

//go:embed builtin/*.md
var builtinFS embed.FS

// Skill is a parsed skill document.
type Skill struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Body        string `json:"body"`    // markdown without frontmatter
	Content     string `json:"content"` // full file (frontmatter + body)
	Source      string `json:"source"`  // builtin | project
	Overrides   bool   `json:"overrides"`
	Enabled     bool   `json:"enabled"`
	Path        string `json:"path"` // project-relative path the agent can read
}

var nameRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,48}$`)

// ValidName reports whether n is a valid skill name (kebab-case).
func ValidName(n string) bool { return nameRe.MatchString(n) }

// Parse splits frontmatter (name, description) from the body.
func Parse(content string) (name, desc, body string) {
	c := strings.ReplaceAll(content, "\r\n", "\n")
	if strings.HasPrefix(c, "---\n") {
		if end := strings.Index(c[4:], "\n---"); end >= 0 {
			fm := c[4 : 4+end]
			body = strings.TrimLeft(c[4+end+4:], "\n")
			for _, line := range strings.Split(fm, "\n") {
				k, v, ok := strings.Cut(line, ":")
				if !ok {
					continue
				}
				v = strings.Trim(strings.TrimSpace(v), `"'`)
				switch strings.TrimSpace(k) {
				case "name":
					name = v
				case "description":
					desc = v
				}
			}
			return
		}
	}
	return "", "", c
}

// Builtins returns the embedded skills.
func Builtins() []Skill {
	var out []Skill
	entries, _ := fs.ReadDir(builtinFS, "builtin")
	for _, e := range entries {
		b, err := builtinFS.ReadFile("builtin/" + e.Name())
		if err != nil {
			continue
		}
		name, desc, body := Parse(string(b))
		if name == "" {
			name = strings.TrimSuffix(e.Name(), ".md")
		}
		out = append(out, Skill{Name: name, Description: desc, Body: body, Content: string(b), Source: "builtin"})
	}
	return out
}

// Store manages the skills of one project.
type Store struct{ Dir string } // project root

func (s Store) projectDir() string { return filepath.Join(s.Dir, ".appdesign", "skills") }
func (s Store) builtinDir() string { return filepath.Join(s.Dir, ".appdesign", "builtin-skills") }
func (s Store) stateFile() string  { return filepath.Join(s.Dir, ".appdesign", "skills.json") }

type state struct {
	Disabled []string `json:"disabled"`
}

func (s Store) disabled() map[string]bool {
	var st state
	if b, err := os.ReadFile(s.stateFile()); err == nil {
		_ = json.Unmarshal(b, &st)
	}
	m := map[string]bool{}
	for _, n := range st.Disabled {
		m[n] = true
	}
	return m
}

// SetEnabled toggles a skill for this project.
func (s Store) SetEnabled(name string, on bool) error {
	d := s.disabled()
	if on {
		delete(d, name)
	} else {
		d[name] = true
	}
	st := state{Disabled: []string{}}
	for n := range d {
		st.Disabled = append(st.Disabled, n)
	}
	sort.Strings(st.Disabled)
	b, _ := json.MarshalIndent(st, "", "  ")
	return os.WriteFile(s.stateFile(), b, 0o644)
}

// MaterializeBuiltins writes read-only copies of built-ins so agents without
// MCP can still read them from disk.
func (s Store) MaterializeBuiltins() {
	_ = os.MkdirAll(s.builtinDir(), 0o755)
	for _, sk := range Builtins() {
		_ = os.WriteFile(filepath.Join(s.builtinDir(), sk.Name+".md"), []byte(sk.Content), 0o644)
	}
}

// List returns all skills (project skills override built-ins of the same name).
func (s Store) List() []Skill {
	disabled := s.disabled()
	byName := map[string]Skill{}
	for _, sk := range Builtins() {
		sk.Path = filepath.ToSlash(filepath.Join(".appdesign", "builtin-skills", sk.Name+".md"))
		byName[sk.Name] = sk
	}
	entries, _ := os.ReadDir(s.projectDir())
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".md") {
			continue
		}
		b, err := os.ReadFile(filepath.Join(s.projectDir(), e.Name()))
		if err != nil {
			continue
		}
		file := strings.TrimSuffix(e.Name(), ".md")
		name, desc, body := Parse(string(b))
		if name == "" {
			name = file
		}
		_, overrides := byName[name]
		byName[name] = Skill{
			Name: name, Description: desc, Body: body, Content: string(b), Source: "project", Overrides: overrides,
			Path: filepath.ToSlash(filepath.Join(".appdesign", "skills", e.Name())),
		}
	}
	out := make([]Skill, 0, len(byName))
	for _, sk := range byName {
		sk.Enabled = !disabled[sk.Name]
		out = append(out, sk)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].Source != out[j].Source {
			return out[i].Source == "builtin"
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// Get returns one skill by name (any enabled state).
func (s Store) Get(name string) (Skill, error) {
	for _, sk := range s.List() {
		if sk.Name == name {
			return sk, nil
		}
	}
	return Skill{}, fmt.Errorf("no skill named %q", name)
}

// Save writes a project skill. The frontmatter name must match `name`.
func (s Store) Save(name, content string) error {
	if !ValidName(name) {
		return errors.New("skill names use lowercase letters, numbers and dashes (e.g. checkout-flow)")
	}
	fmName, desc, _ := Parse(content)
	if fmName == "" || desc == "" {
		return errors.New("a skill needs frontmatter with `name:` and `description:` (when to use it)")
	}
	if fmName != name {
		return fmt.Errorf("frontmatter name %q must match %q", fmName, name)
	}
	if err := os.MkdirAll(s.projectDir(), 0o755); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(s.projectDir(), name+".md"), []byte(content), 0o644)
}

// Delete removes a project skill (built-ins can only be disabled).
func (s Store) Delete(name string) error {
	if !ValidName(name) {
		return errors.New("invalid name")
	}
	err := os.Remove(filepath.Join(s.projectDir(), name+".md"))
	if errors.Is(err, os.ErrNotExist) {
		return errors.New("only project skills can be deleted; disable built-ins instead")
	}
	return err
}

// Index is the compact skill list included in the agent's instructions.
func (s Store) Index() string {
	var b strings.Builder
	n := 0
	for _, sk := range s.List() {
		if !sk.Enabled {
			continue
		}
		if n == 0 {
			b.WriteString("## Skills\n")
			b.WriteString("Design skills are focused guides, and following them is part of the job. App Design attaches the skills that fit each request as `[skill: name]` blocks: read and apply them before designing. When a task matches a skill that was not attached, load it first with the `get_skill` tool (app-design MCP) or by reading its file. `design-quality` applies to every screen you make.\n")
		}
		n++
		fmt.Fprintf(&b, "- **%s**: %s (`%s`)\n", sk.Name, sk.Description, sk.Path)
	}
	return b.String()
}
