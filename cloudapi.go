package main

import (
	"context"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"app-design/internal/cloud"

	"github.com/wailsapp/wails/v2/pkg/runtime"
)

// The Supabase project that holds accounts and cloud copies. The publishable
// key is meant to ship in clients: row level security is what protects data.
const (
	supabaseURL = "https://freeodvhqwwlbscpnbjn.supabase.co"
	supabaseKey = "sb_publishable_qwf94luaYP215SbnV9ejNQ_f6B0QEs5"
)

const (
	openSyncEvery = 10 * time.Second // the open project
	allSyncEvery  = 2 * time.Minute  // every other uploaded project
)

type cloudHost struct {
	client *cloud.Client
	mu     sync.Mutex // one sync (or link change) at a time
	kick   chan struct{}
}

// Account is who is signed in, if anyone.
type Account struct {
	SignedIn bool   `json:"signedIn"`
	Email    string `json:"email"`
}

// CloudStatus is emitted as "cloud:status" for one local project folder.
type CloudStatus struct {
	Dir       string   `json:"dir"`
	State     string   `json:"state"` // local | syncing | synced | offline | error
	Message   string   `json:"message"`
	SyncedAt  int64    `json:"syncedAt"`
	Conflicts []string `json:"conflicts"`
	Skipped   []string `json:"skipped"`
}

// CloudPulled is emitted as "cloud:pulled" when a sync changed local files.
type CloudPulled struct {
	Dir   string   `json:"dir"`
	Files []string `json:"files"`
}

// CloudProject is a project in the user's account.
type CloudProject struct {
	ID       string            `json:"id"`
	Name     string            `json:"name"`
	Modified int64             `json:"modified"`
	Dir      string            `json:"dir"` // local folder, "" if not on this device
	Files    map[string]string `json:"files"`
}

func (a *App) startCloud() {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	url, key := supabaseURL, supabaseKey
	if u, k := os.Getenv("APP_DESIGN_SUPABASE_URL"), os.Getenv("APP_DESIGN_SUPABASE_KEY"); u != "" && k != "" {
		url, key = u, k
	}
	a.cloud.client = cloud.NewClient(url, key, filepath.Join(dir, "app-design", "session"))
	a.cloud.kick = make(chan struct{}, 1)
	go a.syncLoop()
}

func (a *App) syncLoop() {
	t := time.NewTicker(openSyncEvery)
	defer t.Stop()
	var lastAll time.Time
	for {
		all := false
		select {
		case <-a.ctx.Done():
			return
		case <-a.cloud.kick:
			all = true
		case <-t.C:
		}
		if a.cloud.client.Current() == nil {
			continue
		}
		open := ""
		if p := a.project(); p != nil {
			open = p.dir
			a.syncDir(open)
		}
		if all || time.Since(lastAll) >= allSyncEvery {
			lastAll = time.Now()
			for _, d := range a.cloudDirs() {
				if !strings.EqualFold(d, open) {
					a.syncDir(d)
				}
			}
		}
	}
}

// SyncNow asks the background loop to sync everything soon.
func (a *App) SyncNow() {
	select {
	case a.cloud.kick <- struct{}{}:
	default:
	}
}

// cloudDirs returns the folders on this device that are linked to the cloud.
func (a *App) cloudDirs() []string {
	return slices.Collect(maps.Values(a.settings.get().CloudDirs))
}

func (a *App) rememberCloudDir(dir string) {
	l := cloud.ReadLink(dir)
	if l == nil {
		return
	}
	a.settings.update(func(s *Settings) {
		if s.CloudDirs == nil {
			s.CloudDirs = map[string]string{}
		}
		s.CloudDirs[l.ProjectID] = dir
	})
}

func (a *App) statusOf(dir string) CloudStatus {
	st := CloudStatus{Dir: dir, State: "local"}
	l := cloud.ReadLink(dir)
	s := a.cloud.client.Current()
	if l == nil || s == nil {
		return st
	}
	if l.UserID != s.UserID {
		st.State, st.Message = "error", cloud.ErrOtherAccount.Error()
		return st
	}
	if l.SyncedAt > 0 {
		st.State, st.SyncedAt = "synced", l.SyncedAt
	} else {
		st.State, st.Message = "offline", "Waiting to upload"
	}
	return st
}

// CloudStatus reports where a project stands without touching the network.
func (a *App) CloudStatus(dir string) CloudStatus { return a.statusOf(dir) }

func (a *App) emitStatus(st CloudStatus) { runtime.EventsEmit(a.ctx, "cloud:status", st) }

// syncDir syncs one linked folder and reports the outcome to the frontend.
func (a *App) syncDir(dir string) {
	a.cloud.mu.Lock()
	defer a.cloud.mu.Unlock()
	l := cloud.ReadLink(dir)
	s := a.cloud.client.Current()
	if l == nil || s == nil || l.UserID != s.UserID {
		return
	}
	// Only show a spinner for a first upload; routine checks stay quiet.
	if l.SyncedAt == 0 {
		a.emitStatus(CloudStatus{Dir: dir, State: "syncing"})
	}
	ctx, cancel := context.WithTimeout(a.ctx, 5*time.Minute)
	defer cancel()
	res, err := a.cloud.client.Sync(ctx, dir)
	if len(res.Pulled) > 0 {
		runtime.EventsEmit(a.ctx, "cloud:pulled", CloudPulled{Dir: dir, Files: res.Pulled})
	}
	st := a.statusOf(dir)
	st.Conflicts, st.Skipped = res.Conflicts, res.Skipped
	switch {
	case errors.Is(err, cloud.ErrSignedOut):
		runtime.EventsEmit(a.ctx, "cloud:account", a.Account())
		return
	case cloud.IsOffline(err):
		st.State, st.Message = "offline", "Changes are saved here and will upload when you're back online"
	case err != nil:
		st.State, st.Message = "error", err.Error()
	case res.Unlinked:
		a.settings.update(func(s *Settings) { delete(s.CloudDirs, l.ProjectID) })
		st.Message = "Its cloud copy was deleted; the files here are untouched"
	}
	a.emitStatus(st)
}

// Account returns the signed-in user without touching the network.
func (a *App) Account() Account {
	s := a.cloud.client.Current()
	if s == nil {
		return Account{}
	}
	return Account{SignedIn: true, Email: s.Email}
}

// SignIn signs in with email and password.
func (a *App) SignIn(email, password string) (Account, error) {
	if err := a.cloud.client.SignIn(a.ctx, strings.TrimSpace(email), password); err != nil {
		return Account{}, friendly(err)
	}
	a.SyncNow()
	return a.Account(), nil
}

// SignUp creates an account. SignedIn is false if the email must be confirmed.
func (a *App) SignUp(email, password string) (Account, error) {
	if _, err := a.cloud.client.SignUp(a.ctx, strings.TrimSpace(email), password); err != nil {
		return Account{}, friendly(err)
	}
	return a.Account(), nil
}

// SignOut forgets the session. Local files stay where they are.
func (a *App) SignOut() error { return a.cloud.client.SignOut(a.ctx) }

func friendly(err error) error {
	if cloud.IsOffline(err) {
		return errors.New("can't reach the server. Check your connection and try again")
	}
	return err
}

// UploadProject saves a local project to the account. It works offline: the
// upload happens once the server is reachable.
func (a *App) UploadProject(dir string) (CloudStatus, error) {
	if st, err := os.Stat(dir); err != nil || !st.IsDir() {
		return CloudStatus{}, errors.New("folder not found")
	}
	a.cloud.mu.Lock()
	err := a.cloud.client.Attach(dir)
	a.cloud.mu.Unlock()
	if err != nil {
		return CloudStatus{}, err
	}
	a.rememberCloudDir(dir)
	a.syncDir(dir)
	return a.statusOf(dir), nil
}

// CloudProjects lists the account's projects, noting which are on this device.
func (a *App) CloudProjects() ([]CloudProject, error) {
	ctx, cancel := context.WithTimeout(a.ctx, 20*time.Second)
	defer cancel()
	list, err := a.cloud.client.Projects(ctx)
	if err != nil {
		return nil, friendly(err)
	}
	files, err := a.cloud.client.DesignFiles(ctx)
	if err != nil {
		files = nil // thumbnails are optional
	}
	dirs := map[string]string{}
	for _, d := range append(a.cloudDirs(), a.settings.get().Recent...) {
		if l := cloud.ReadLink(d); l != nil && dirs[l.ProjectID] == "" {
			dirs[l.ProjectID] = d
		}
	}
	out := []CloudProject{}
	for _, p := range list {
		f := files[p.ID]
		if f == nil {
			f = map[string]string{}
		}
		out = append(out, CloudProject{ID: p.ID, Name: p.Name, Modified: p.UpdatedAt.UnixMilli(), Dir: dirs[p.ID], Files: f})
	}
	return out, nil
}

// DownloadProject copies a cloud project into a new local folder and returns it.
func (a *App) DownloadProject(id string) (string, error) {
	list, err := a.cloud.client.Projects(a.ctx)
	if err != nil {
		return "", friendly(err)
	}
	i := slices.IndexFunc(list, func(p cloud.Project) bool { return p.ID == id })
	if i < 0 {
		return "", errors.New("that project no longer exists")
	}
	dir, err := a.CreateProject(list[i].Name)
	if err != nil {
		return "", err
	}
	a.cloud.mu.Lock()
	defer a.cloud.mu.Unlock()
	if err := a.cloud.client.Download(a.ctx, list[i], dir); err != nil {
		// dir was created just now; a half-filled copy must not be synced.
		_ = os.RemoveAll(dir)
		return "", friendly(err)
	}
	a.rememberCloudDir(dir)
	return dir, nil
}

// DeleteCloudProject removes the cloud copy. Local files are not touched.
func (a *App) DeleteCloudProject(id string) error {
	a.cloud.mu.Lock()
	defer a.cloud.mu.Unlock()
	dirs := a.cloudDirs()
	if err := a.cloud.client.DeleteProject(a.ctx, id); err != nil {
		return friendly(err)
	}
	for _, d := range dirs {
		if l := cloud.ReadLink(d); l != nil && l.ProjectID == id {
			_ = cloud.Unlink(d)
			a.emitStatus(a.statusOf(d))
		}
	}
	a.settings.update(func(s *Settings) { delete(s.CloudDirs, id) })
	return nil
}
