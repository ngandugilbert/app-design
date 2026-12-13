package main

import (
	"errors"
	"os"
	"path/filepath"

	"app-design/internal/lang"
	"app-design/internal/skills"
)

func (a *App) skillStore() (skills.Store, error) {
	p := a.project()
	if p == nil {
		return skills.Store{}, errors.New("no project open")
	}
	return skills.Store{Dir: p.dir}, nil
}

// instructions are the agent's standing instructions: the UIL reference plus
// the index of enabled skills.
func (a *App) instructions() string {
	st, err := a.skillStore()
	if err != nil {
		return lang.Spec
	}
	spec := lang.For(a.projectDevice())
	return spec + "\n\n" + st.Index()
}

// projectDevice is the open project's platform, read from app.ui.
func (a *App) projectDevice() string {
	p := a.project()
	if p == nil {
		return "ios"
	}
	b, err := os.ReadFile(filepath.Join(p.dir, "app.ui"))
	if err != nil {
		return "ios"
	}
	return lang.DeviceOf(string(b))
}

// ListSkills returns built-in and project skills with their enabled state.
func (a *App) ListSkills() ([]skills.Skill, error) {
	st, err := a.skillStore()
	if err != nil {
		return nil, err
	}
	return st.List(), nil
}

// GetSkill returns one skill.
func (a *App) GetSkill(name string) (skills.Skill, error) {
	st, err := a.skillStore()
	if err != nil {
		return skills.Skill{}, err
	}
	return st.Get(name)
}

// SaveSkill creates or updates a project skill.
func (a *App) SaveSkill(name, content string) error {
	st, err := a.skillStore()
	if err != nil {
		return err
	}
	return st.Save(name, content)
}

// DeleteSkill removes a project skill.
func (a *App) DeleteSkill(name string) error {
	st, err := a.skillStore()
	if err != nil {
		return err
	}
	return st.Delete(name)
}

// SetSkillEnabled toggles whether the agent is told about a skill.
func (a *App) SetSkillEnabled(name string, on bool) error {
	st, err := a.skillStore()
	if err != nil {
		return err
	}
	return st.SetEnabled(name, on)
}

// mcpSkills adapts the store for the MCP server.
func (a *App) mcpSkills() []skillSummary {
	st, err := a.skillStore()
	if err != nil {
		return nil
	}
	var out []skillSummary
	for _, s := range st.List() {
		if s.Enabled {
			out = append(out, skillSummary{Name: s.Name, Description: s.Description})
		}
	}
	return out
}

type skillSummary = struct {
	Name        string
	Description string
}

func (a *App) mcpSkill(name string) (string, error) {
	st, err := a.skillStore()
	if err != nil {
		return "", err
	}
	s, err := st.Get(name)
	if err != nil {
		return "", err
	}
	if !s.Enabled {
		return "", errors.New("skill " + name + " is disabled in this project")
	}
	return s.Body, nil
}
