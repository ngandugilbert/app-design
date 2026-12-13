package main

import (
	"encoding/base64"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

// ProjectPreview is what the start page needs to draw a project card with
// live thumbnails.
type ProjectPreview struct {
	Dir      string            `json:"dir"`
	Name     string            `json:"name"`
	Files    map[string]string `json:"files"`
	Modified int64             `json:"modified"` // unix ms of the newest design file
}

// ProjectPreview reads a project's design files (bounded) for thumbnails.
func (a *App) ProjectPreview(dir string) (*ProjectPreview, error) {
	st, err := os.Stat(dir)
	if err != nil || !st.IsDir() {
		return nil, errors.New("folder not found")
	}
	p := &ProjectPreview{Dir: dir, Name: filepath.Base(dir), Files: map[string]string{}}
	total := 0
	for name, fs := range scanDesignFiles(dir) {
		if ms := fs.mod.UnixMilli(); ms > p.Modified {
			p.Modified = ms
		}
		if len(p.Files) >= 40 || fs.size > 128<<10 || total > 512<<10 {
			continue
		}
		b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(name)))
		if err != nil {
			continue
		}
		total += len(b)
		p.Files[name] = string(b)
	}
	return p, nil
}

// ProjectsHome is where new projects are created by default.
func (a *App) ProjectsHome() string {
	home, err := os.UserHomeDir()
	if err != nil {
		return ""
	}
	return filepath.Join(home, "Documents", "App Design")
}

var unsafeName = regexp.MustCompile(`[<>:"/\\|?*\x00-\x1f]`)

// CreateProject makes a new, empty project folder under ProjectsHome and
// returns its path (open it with OpenProject).
func (a *App) CreateProject(name string) (string, error) {
	base := a.ProjectsHome()
	if base == "" {
		return "", errors.New("could not find your Documents folder")
	}
	name = strings.TrimSpace(unsafeName.ReplaceAllString(name, ""))
	name = strings.Trim(name, ". ")
	if name == "" {
		name = "Untitled app"
	}
	if err := os.MkdirAll(base, 0o755); err != nil {
		return "", err
	}
	dir := filepath.Join(base, name)
	for i := 2; ; i++ {
		if _, err := os.Stat(dir); errors.Is(err, os.ErrNotExist) {
			break
		}
		dir = filepath.Join(base, fmt.Sprintf("%s %d", name, i))
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	return dir, nil
}

// SaveReference stores an attached file (data URL) in the project's
// references/ folder and returns its project-relative path, so the agent can
// open it with its own file tools.
func (a *App) SaveReference(name, dataURL string) (string, error) {
	p := a.project()
	if p == nil {
		return "", errors.New("no project open")
	}
	_, data, ok := parseDataURL(dataURL)
	if !ok {
		return "", errors.New("unsupported file data")
	}
	raw, err := base64.StdEncoding.DecodeString(data)
	if err != nil {
		return "", errors.New("could not decode file")
	}
	if len(raw) > 25<<20 {
		return "", errors.New("file is larger than 25 MB")
	}
	name = strings.Trim(unsafeName.ReplaceAllString(filepath.Base(name), "_"), ". ")
	if name == "" {
		name = "attachment"
	}
	dir := filepath.Join(p.dir, "references")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	ext := filepath.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	target := filepath.Join(dir, name)
	for i := 2; ; i++ {
		if _, err := os.Stat(target); errors.Is(err, os.ErrNotExist) {
			break
		}
		target = filepath.Join(dir, fmt.Sprintf("%s-%d%s", stem, i, ext))
	}
	if err := os.WriteFile(target, raw, 0o644); err != nil {
		return "", err
	}
	rel, _ := filepath.Rel(p.dir, target)
	return filepath.ToSlash(rel), nil
}

// RemoveRecent drops a folder from the recent list (files are untouched).
func (a *App) RemoveRecent(dir string) {
	a.settings.update(func(s *Settings) {
		out := s.Recent[:0]
		for _, r := range s.Recent {
			if !strings.EqualFold(r, dir) {
				out = append(out, r)
			}
		}
		s.Recent = out
	})
}
