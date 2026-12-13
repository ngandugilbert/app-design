package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"app-design/internal/lang"
	"app-design/internal/skills"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const metaDir = ".appdesign"

// ProjectInfo is sent to the frontend when a project opens.
type ProjectInfo struct {
	Dir   string            `json:"dir"`
	Name  string            `json:"name"`
	Files map[string]string `json:"files"`
	// Created is true when the folder had no design files and was initialised.
	Created bool `json:"created"`
}

// FilesChanged is emitted as "files:changed".
type FilesChanged struct {
	Changed map[string]string `json:"changed"`
	Removed []string          `json:"removed"`
	By      string            `json:"by"` // "agent" | "disk"
}

type fileStat struct {
	mod  time.Time
	size int64
}

type project struct {
	mu    sync.Mutex
	dir   string
	stats map[string]fileStat
	stop  chan struct{}
}

func isDesignFile(name string) bool { return strings.EqualFold(filepath.Ext(name), ".ui") }

// scan returns all .ui files under dir (skipping hidden/vendor dirs).
func scanDesignFiles(dir string) map[string]fileStat {
	out := map[string]fileStat{}
	_ = filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		rel, _ := filepath.Rel(dir, p)
		if d.IsDir() {
			if p != dir && (strings.HasPrefix(d.Name(), ".") || d.Name() == "node_modules" || strings.Count(rel, string(filepath.Separator)) >= 3) {
				return filepath.SkipDir
			}
			return nil
		}
		if isDesignFile(d.Name()) {
			if info, err := d.Info(); err == nil {
				out[filepath.ToSlash(rel)] = fileStat{info.ModTime(), info.Size()}
			}
		}
		return nil
	})
	return out
}

// PickProjectDir shows a folder picker.
func (a *App) PickProjectDir() (string, error) {
	return runtime.OpenDirectoryDialog(a.ctx, runtime.OpenDialogOptions{Title: "Open or create a design project folder", CanCreateDirectories: true})
}

// RecentProjects returns recently opened project dirs that still exist.
func (a *App) RecentProjects() []string {
	var out []string
	for _, d := range a.settings.get().Recent {
		if st, err := os.Stat(d); err == nil && st.IsDir() {
			out = append(out, d)
		}
	}
	return out
}

// OpenProject opens (or initialises) a project folder and starts watching it.
func (a *App) OpenProject(dir string) (*ProjectInfo, error) {
	if dir == "" {
		return nil, errors.New("no folder selected")
	}
	dir, _ = filepath.Abs(dir)
	if err := os.MkdirAll(filepath.Join(dir, metaDir), 0o755); err != nil {
		return nil, err
	}
	_ = os.WriteFile(filepath.Join(dir, metaDir, "LANGUAGE.md"), []byte(lang.Spec), 0o644)
	skills.Store{Dir: dir}.MaterializeBuiltins()
	stats := scanDesignFiles(dir)
	created := len(stats) == 0
	if created {
		if err := os.WriteFile(filepath.Join(dir, "app.ui"), []byte(lang.Starter), 0o644); err != nil {
			return nil, err
		}
		stats = scanDesignFiles(dir)
	}
	files := map[string]string{}
	for name := range stats {
		if b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(name))); err == nil {
			files[name] = string(b)
		}
	}

	a.DisconnectAgent()
	a.closeProject()
	a.rememberCloudDir(dir)
	p := &project{dir: dir, stats: stats, stop: make(chan struct{})}
	a.pmu.Lock()
	a.proj = p
	a.pmu.Unlock()
	go a.watch(p)

	a.settings.update(func(s *Settings) {
		rec := []string{dir}
		for _, r := range s.Recent {
			if !strings.EqualFold(r, dir) && len(rec) < 8 {
				rec = append(rec, r)
			}
		}
		s.Recent = rec
	})
	runtime.WindowSetTitle(a.ctx, filepath.Base(dir)+" | App Design")
	return &ProjectInfo{Dir: dir, Name: filepath.Base(dir), Files: files, Created: created}, nil
}

// CloseProject leaves the open project and returns to the start page.
func (a *App) CloseProject() {
	a.DisconnectAgent()
	a.closeProject()
	runtime.WindowSetTitle(a.ctx, "App Design")
}

func (a *App) closeProject() {
	a.pmu.Lock()
	defer a.pmu.Unlock()
	if a.proj != nil {
		close(a.proj.stop)
		a.proj = nil
	}
}

func (a *App) project() *project {
	a.pmu.Lock()
	defer a.pmu.Unlock()
	return a.proj
}

func (a *App) watch(p *project) {
	t := time.NewTicker(250 * time.Millisecond)
	defer t.Stop()
	for {
		select {
		case <-p.stop:
			return
		case <-t.C:
			a.syncFiles(p, "disk")
		}
	}
}

// syncFiles diffs the folder against the last known state and emits changes.
func (a *App) syncFiles(p *project, by string) {
	cur := scanDesignFiles(p.dir)
	p.mu.Lock()
	ev := FilesChanged{Changed: map[string]string{}, By: by}
	for name, st := range cur {
		old, ok := p.stats[name]
		if !ok || !old.mod.Equal(st.mod) || old.size != st.size {
			b, err := os.ReadFile(filepath.Join(p.dir, filepath.FromSlash(name)))
			if err != nil {
				delete(cur, name) // mid-write; retry next tick
				if ok {
					cur[name] = old
				}
				continue
			}
			ev.Changed[name] = string(b)
		}
	}
	for name := range p.stats {
		if _, ok := cur[name]; !ok {
			ev.Removed = append(ev.Removed, name)
		}
	}
	p.stats = cur
	p.mu.Unlock()
	if len(ev.Changed) > 0 || len(ev.Removed) > 0 {
		runtime.EventsEmit(a.ctx, "files:changed", ev)
	}
}

// resolveInProject maps a relative name to an absolute path inside the project.
func (p *project) resolve(name string) (string, error) {
	abs := name
	if !filepath.IsAbs(abs) {
		abs = filepath.Join(p.dir, filepath.FromSlash(name))
	}
	abs = filepath.Clean(abs)
	rel, err := filepath.Rel(p.dir, abs)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", errors.New("path is outside the project folder: " + name)
	}
	return abs, nil
}

// WriteFile saves a design file edited in the app.
func (a *App) WriteFile(name, content string) error {
	p := a.project()
	if p == nil {
		return errors.New("no project open")
	}
	abs, err := p.resolve(name)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(abs, []byte(content), 0o644); err != nil {
		return err
	}
	// Record the new stat so the watcher doesn't echo our own write.
	if st, err := os.Stat(abs); err == nil {
		rel, _ := filepath.Rel(p.dir, abs)
		p.mu.Lock()
		p.stats[filepath.ToSlash(rel)] = fileStat{st.ModTime(), st.Size()}
		p.mu.Unlock()
	}
	return nil
}

// DeleteFile removes a design file.
func (a *App) DeleteFile(name string) error {
	p := a.project()
	if p == nil {
		return errors.New("no project open")
	}
	abs, err := p.resolve(name)
	if err != nil {
		return err
	}
	return os.Remove(abs)
}

func (a *App) metaPath(name string) (string, error) {
	p := a.project()
	if p == nil {
		return "", errors.New("no project open")
	}
	return filepath.Join(p.dir, metaDir, name), nil
}

// LoadMeta reads a JSON document from the project's .appdesign folder
// (comments.json, chat.json). Returns "" if it doesn't exist.
func (a *App) LoadMeta(name string) string {
	path, err := a.metaPath(filepath.Base(name))
	if err != nil {
		return ""
	}
	b, _ := os.ReadFile(path)
	return string(b)
}

// SaveMeta writes a document to the project's .appdesign folder.
func (a *App) SaveMeta(name, data string) error {
	path, err := a.metaPath(filepath.Base(name))
	if err != nil {
		return err
	}
	return os.WriteFile(path, []byte(data), 0o644)
}
