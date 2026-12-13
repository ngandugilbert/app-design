package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"app-design/internal/update"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

const updateEvery = 6 * time.Hour

// UpdateStatus is sent to the frontend as "update:status".
type UpdateStatus struct {
	State     string  `json:"state"` // idle | checking | current | available | downloading | ready | installing | error
	Current   string  `json:"current"`
	Latest    string  `json:"latest,omitempty"`
	Name      string  `json:"name,omitempty"`
	Notes     string  `json:"notes,omitempty"`
	URL       string  `json:"url,omitempty"`
	Date      string  `json:"date,omitempty"`
	Size      int64   `json:"size,omitempty"`
	Progress  float64 `json:"progress"` // 0..1 while downloading
	Error     string  `json:"error,omitempty"`
	Message   string  `json:"message,omitempty"`
	CheckedAt int64   `json:"checkedAt,omitempty"` // unix ms
	Skipped   bool    `json:"skipped"`             // the user chose to skip this version
	AutoCheck bool    `json:"autoCheck"`
	Dev       bool    `json:"dev"` // a development build: never installs
	// InstallError explains why the last "Restart and install" didn't take.
	InstallError string `json:"installError,omitempty"`
}

// updateRoot is where downloads, the helper and its log live.
func updateRoot() string { return filepath.Join(os.TempDir(), "app-design-update") }

func resultPath() string { return filepath.Join(updateRoot(), "last-result.json") }

type updater struct {
	mu     sync.Mutex
	st     UpdateStatus
	rel    *update.Release
	file   string
	kind   update.Kind
	cancel context.CancelFunc
}

func (a *App) startUpdater() {
	if exe, err := os.Executable(); err == nil {
		update.CleanupOld(exe)
	}
	u := &a.updates
	st := UpdateStatus{State: "idle", Current: appVersion()}
	if r, ok := update.TakeResult(resultPath()); ok && !r.OK && update.Newer(r.Version, appVersion()) {
		st.InstallError = fmt.Sprintf("The update to %s didn't install: %s. Details are in %s", r.Version, strings.TrimSuffix(r.Error, "."), r.Log)
	}
	u.mu.Lock()
	u.st = st
	u.mu.Unlock()
	go func() {
		time.Sleep(8 * time.Second) // let the window come up first
		for {
			if !a.settings.get().NoUpdateCheck {
				_ = a.checkUpdate(false)
			}
			time.Sleep(updateEvery)
		}
	}()
}

func (a *App) setUpdate(fn func(*UpdateStatus)) {
	u := &a.updates
	u.mu.Lock()
	fn(&u.st)
	u.mu.Unlock()
	if a.ctx != nil {
		runtime.EventsEmit(a.ctx, "update:status", a.UpdateState())
	}
}

// UpdateState returns the current update status.
func (a *App) UpdateState() UpdateStatus {
	u := &a.updates
	u.mu.Lock()
	st := u.st
	u.mu.Unlock()
	s := a.settings.get()
	if st.Current == "" {
		st.Current = appVersion()
	}
	if st.State == "" {
		st.State = "idle"
	}
	st.AutoCheck = !s.NoUpdateCheck
	st.Dev = devBuild
	st.Skipped = st.Latest != "" && s.SkippedVersion == st.Latest
	return st
}

// CheckForUpdates looks for a newer release now.
func (a *App) CheckForUpdates() UpdateStatus {
	_ = a.checkUpdate(true)
	return a.UpdateState()
}

func (a *App) checkUpdate(manual bool) error {
	u := &a.updates
	u.mu.Lock()
	busy := u.st.State == "downloading" || u.st.State == "installing" || u.st.State == "ready"
	u.mu.Unlock()
	if busy {
		return nil
	}
	owner, repo, ok := strings.Cut(updateRepo, "/")
	if !ok {
		return errors.New("no update repository configured")
	}
	a.setUpdate(func(s *UpdateStatus) { s.State, s.Error, s.Message = "checking", "", "" })
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	rel, err := update.Latest(ctx, owner, repo)
	now := time.Now().UnixMilli()
	if errors.Is(err, update.ErrNoRelease) {
		a.setUpdate(func(s *UpdateStatus) { s.State, s.CheckedAt, s.Message = "current", now, "No release has been published yet." })
		return nil
	}
	if err != nil {
		a.setUpdate(func(s *UpdateStatus) {
			s.CheckedAt = now
			if manual {
				s.State, s.Error = "error", err.Error()
			} else {
				s.State = "idle" // a failed background check stays quiet
			}
		})
		return err
	}
	if !update.Newer(rel.Version, appVersion()) {
		a.setUpdate(func(s *UpdateStatus) { s.State, s.CheckedAt, s.Latest = "current", now, rel.Version })
		return nil
	}
	exe, _ := os.Executable()
	asset, kind, found := update.PickHere(rel.Assets, update.Installed(exe))
	u.mu.Lock()
	u.rel, u.kind, u.file = rel, kind, ""
	u.mu.Unlock()
	a.setUpdate(func(s *UpdateStatus) {
		s.State, s.CheckedAt = "available", now
		s.Latest, s.Name, s.Notes, s.URL, s.Date, s.Size, s.Progress = rel.Version, rel.Name, rel.Notes, rel.URL, rel.Date, asset.Size, 0
		if !found {
			s.Message = "This release has no download for your system. Get it from the release page."
		}
	})
	return nil
}

// DownloadUpdate downloads the available update in the background.
func (a *App) DownloadUpdate() error {
	u := &a.updates
	u.mu.Lock()
	rel := u.rel
	state := u.st.State
	u.mu.Unlock()
	if rel == nil || (state != "available" && state != "error") {
		return errors.New("no update to download")
	}
	exe, _ := os.Executable()
	asset, kind, ok := update.PickHere(rel.Assets, update.Installed(exe))
	if !ok {
		return errors.New("this release has no download for your system")
	}
	ctx, cancel := context.WithCancel(context.Background())
	u.mu.Lock()
	u.cancel = cancel
	u.mu.Unlock()
	a.setUpdate(func(s *UpdateStatus) { s.State, s.Progress, s.Error = "downloading", 0, "" })
	go func() {
		defer cancel()
		dir := filepath.Join(updateRoot(), rel.Version)
		var lastSent float64
		file, err := update.Download(ctx, rel, asset, dir, func(done, total int64) {
			if total <= 0 {
				return
			}
			p := float64(done) / float64(total)
			if p-lastSent >= 0.01 || p >= 1 {
				lastSent = p
				a.setUpdate(func(s *UpdateStatus) { s.Progress = p })
			}
		})
		if err != nil {
			if ctx.Err() != nil {
				a.setUpdate(func(s *UpdateStatus) { s.State, s.Progress = "available", 0 })
				return
			}
			a.setUpdate(func(s *UpdateStatus) { s.State, s.Error = "error", err.Error() })
			return
		}
		u.mu.Lock()
		u.file, u.kind = file, kind
		u.mu.Unlock()
		a.setUpdate(func(s *UpdateStatus) { s.State, s.Progress = "ready", 1 })
	}()
	return nil
}

// CancelUpdateDownload stops a running download.
func (a *App) CancelUpdateDownload() {
	u := &a.updates
	u.mu.Lock()
	c := u.cancel
	u.mu.Unlock()
	if c != nil {
		c()
	}
}

// InstallUpdate quits App Design and installs the downloaded update; the
// new version starts when it's done.
func (a *App) InstallUpdate() error {
	if devBuild {
		return errors.New("this is a development build (wails dev), so it does not install updates")
	}
	u := &a.updates
	u.mu.Lock()
	file, kind := u.file, u.kind
	u.mu.Unlock()
	if file == "" {
		return errors.New("download the update first")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	u.mu.Lock()
	version := u.st.Latest
	u.mu.Unlock()
	plan := update.Plan{File: file, Kind: kind, Exe: exe, PID: os.Getpid(), Version: version, Result: resultPath()}
	if update.Installed(exe) {
		plan.InstallDir = filepath.Dir(exe)
	}
	a.setUpdate(func(s *UpdateStatus) { s.State, s.InstallError = "installing", "" })
	if err := update.Apply(plan); err != nil {
		a.setUpdate(func(s *UpdateStatus) { s.State, s.Error = "error", err.Error() })
		return err
	}
	go func() {
		time.Sleep(300 * time.Millisecond) // let the call return to the UI
		runtime.Quit(a.ctx)
	}()
	return nil
}

// SkipUpdate hides the notice for a version until a newer one comes out.
func (a *App) SkipUpdate(v string) UpdateStatus {
	a.settings.update(func(s *Settings) { s.SkippedVersion = v })
	a.setUpdate(func(*UpdateStatus) {})
	return a.UpdateState()
}

// SetUpdateCheck turns the automatic background check on or off.
func (a *App) SetUpdateCheck(on bool) UpdateStatus {
	a.settings.update(func(s *Settings) { s.NoUpdateCheck = !on })
	a.setUpdate(func(*UpdateStatus) {})
	return a.UpdateState()
}
