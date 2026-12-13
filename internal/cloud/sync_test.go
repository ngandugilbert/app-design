package cloud

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// fake is just enough of PostgREST for the sync engine.
type fake struct {
	mu       sync.Mutex
	projects map[string]map[string]any
	files    map[string]map[string]any // projectID + "/" + path
	clock    int
	fileHits int // requests to project_files
}

// touch bumps a project's updated_at, as the database trigger does.
func (f *fake) touch(id string) {
	f.clock++
	if p := f.projects[id]; p != nil {
		p["updated_at"] = "t" + strconv.Itoa(f.clock)
	}
}

func match(row map[string]any, r *http.Request) bool {
	for k, v := range r.URL.Query() {
		want, ok := strings.CutPrefix(v[0], "eq.")
		if ok && row[k] != want {
			return false
		}
	}
	return true
}

func (f *fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	table := f.projects
	isFiles := strings.HasSuffix(r.URL.Path, "/project_files")
	if isFiles {
		table = f.files
		f.fileHits++
	}
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	if isFiles && (r.Method == "POST" || r.Method == "PATCH") {
		id, _ := body["project_id"].(string)
		if id == "" {
			id = strings.TrimPrefix(r.URL.Query().Get("project_id"), "eq.")
		}
		defer f.touch(id)
	}
	out := []map[string]any{}
	switch r.Method {
	case "POST":
		key, _ := body["id"].(string)
		if key == "" {
			key = body["project_id"].(string) + "/" + body["path"].(string)
		}
		if table[key] != nil {
			if strings.Contains(r.Header.Get("Prefer"), "ignore-duplicates") {
				break
			}
			w.WriteHeader(409)
			return
		}
		table[key] = body
		if !isFiles {
			f.touch(key)
		}
		out = append(out, body)
	case "GET", "PATCH", "DELETE":
		for k, row := range table {
			if !match(row, r) {
				continue
			}
			if r.Method == "PATCH" {
				for name, v := range body {
					row[name] = v
				}
			}
			if r.Method == "DELETE" {
				delete(table, k)
			}
			if r.URL.Query().Get("offset") == "" || r.URL.Query().Get("offset") == "0" {
				out = append(out, row)
			}
		}
	}
	_ = json.NewEncoder(w).Encode(out)
}

func signedIn(url, user string) *Client {
	c := NewClient(url, "key", "")
	c.session = &Session{AccessToken: "t", RefreshToken: "r", UserID: user, ExpiresAt: time.Now().Add(time.Hour)}
	return c
}

func write(t *testing.T, dir, name, s string) {
	t.Helper()
	p := filepath.Join(dir, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(s), 0o644); err != nil {
		t.Fatal(err)
	}
}

func read(dir, name string) string {
	b, err := os.ReadFile(filepath.Join(dir, filepath.FromSlash(name)))
	if err != nil {
		return "<missing>"
	}
	return string(b)
}

func syncOK(t *testing.T, c *Client, dir string) Result {
	t.Helper()
	res, err := c.Sync(context.Background(), dir)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

func TestTwoDevices(t *testing.T) {
	f := &fake{projects: map[string]map[string]any{}, files: map[string]map[string]any{}}
	srv := httptest.NewServer(f)
	defer srv.Close()
	ctx := context.Background()
	c := signedIn(srv.URL, "u1")
	a, b := t.TempDir(), t.TempDir()

	write(t, a, "app.ui", "v1")
	write(t, a, ".appdesign/chat.json", "[]")
	write(t, a, "references/pic.png", "\x89PNG\x00\xff")
	write(t, a, "notes.txt", "private")
	if err := c.Attach(a); err != nil {
		t.Fatal(err)
	}
	if res := syncOK(t, c, a); len(res.Pushed) != 3 {
		t.Fatalf("pushed %v", res.Pushed)
	}

	l := ReadLink(a)
	if err := c.Download(ctx, Project{ID: l.ProjectID, Name: l.Name}, b); err != nil {
		t.Fatal(err)
	}
	if read(b, "app.ui") != "v1" || read(b, "references/pic.png") != "\x89PNG\x00\xff" || read(b, "notes.txt") != "<missing>" {
		t.Fatal("download differs")
	}

	// An edit and a deletion travel from b to a.
	write(t, b, "app.ui", "v2")
	os.Remove(filepath.Join(b, ".appdesign", "chat.json"))
	syncOK(t, c, b)
	syncOK(t, c, a)
	if read(a, "app.ui") != "v2" || read(a, ".appdesign/chat.json") != "<missing>" {
		t.Fatalf("not pulled: %q", read(a, "app.ui"))
	}

	// Both edit: the second to sync keeps its file and saves the other aside.
	write(t, a, "app.ui", "from a")
	write(t, b, "app.ui", "from b")
	syncOK(t, c, a)
	res := syncOK(t, c, b)
	if len(res.Conflicts) != 1 || read(b, "app.ui") != "from b" {
		t.Fatalf("conflict: %+v", res)
	}
	saved, _ := filepath.Glob(filepath.Join(b, ".appdesign", "conflicts", "*", "app.ui"))
	if len(saved) != 1 || read(saved[0], "") != "from a" {
		t.Fatalf("cloud copy not kept: %v", saved)
	}
	syncOK(t, c, a)
	if read(a, "app.ui") != "from b" {
		t.Fatal("a did not converge")
	}

	// A file row vanishing is not a deletion.
	delete(f.files, l.ProjectID+"/app.ui")
	syncOK(t, c, a)
	if read(a, "app.ui") != "from b" {
		t.Fatal("local file removed")
	}

	if _, err := signedIn(srv.URL, "u2").Sync(ctx, a); !errors.Is(err, ErrOtherAccount) {
		t.Fatalf("other account: %v", err)
	}

	// Deleting the cloud project leaves local files alone.
	if err := c.DeleteProject(ctx, l.ProjectID); err != nil {
		t.Fatal(err)
	}
	if res := syncOK(t, c, a); !res.Unlinked || read(a, "app.ui") != "from b" || ReadLink(a) != nil {
		t.Fatalf("unlink: %+v", res)
	}
}

func TestIdleSyncIsCheap(t *testing.T) {
	f := &fake{projects: map[string]map[string]any{}, files: map[string]map[string]any{}}
	srv := httptest.NewServer(f)
	defer srv.Close()
	c := signedIn(srv.URL, "u1")
	a, b := t.TempDir(), t.TempDir()
	write(t, a, "app.ui", "v1")
	if err := c.Attach(a); err != nil {
		t.Fatal(err)
	}
	syncOK(t, c, a)
	syncOK(t, c, a) // confirms the stamp after our own push
	l := ReadLink(a)
	if err := c.Download(context.Background(), Project{ID: l.ProjectID, Name: l.Name}, b); err != nil {
		t.Fatal(err)
	}
	syncOK(t, c, a)

	linkFile := filepath.Join(a, ".appdesign", "cloud.json")
	st, _ := os.Stat(linkFile)
	f.fileHits = 0
	for range 3 {
		syncOK(t, c, a)
	}
	if f.fileHits != 0 {
		t.Fatalf("idle sync touched files %d times", f.fileHits)
	}
	if st2, _ := os.Stat(linkFile); !st2.ModTime().Equal(st.ModTime()) {
		t.Fatal("idle sync rewrote the link")
	}

	// A change elsewhere still arrives, and so does one made here.
	write(t, b, "app.ui", "v2")
	syncOK(t, c, b)
	if res := syncOK(t, c, a); len(res.Pulled) != 1 || read(a, "app.ui") != "v2" {
		t.Fatalf("pull after idle: %+v", res)
	}
	time.Sleep(20 * time.Millisecond) // a new modification time
	write(t, a, "app.ui", "v3!")
	if res := syncOK(t, c, a); len(res.Pushed) != 1 {
		t.Fatalf("push after idle: %+v", res)
	}
}

func TestOfflineUploadIsKept(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	srv.Close()
	c := signedIn(srv.URL, "u1")
	dir := t.TempDir()
	write(t, dir, "app.ui", "v1")
	if err := c.Attach(dir); err != nil {
		t.Fatal(err)
	}
	if _, err := c.Sync(context.Background(), dir); !IsOffline(err) {
		t.Fatalf("want offline, got %v", err)
	}
	if l := ReadLink(dir); l == nil || l.Created {
		t.Fatal("pending upload lost")
	}
}

func TestSyncable(t *testing.T) {
	for p, want := range map[string]bool{
		"app.ui": true, "a/b.ui": true, "references/x.png": true,
		".appdesign/chat.json": true, ".appdesign/skills/x.md": true,
		".appdesign/cloud.json": false, ".appdesign/issues.txt": false,
		"../x.ui": false, "references/../../x": false, "/x.ui": false,
		"C:/x.ui": false, `a\b.ui`: false, ".git/x.ui": false, "main.go": false,
		"references/x. ": false,
	} {
		if Syncable(p) != want {
			t.Errorf("Syncable(%q) = %v", p, !want)
		}
	}
}

func TestSessionRoundTrip(t *testing.T) {
	file := filepath.Join(t.TempDir(), "session")
	c := NewClient("http://x", "k", file)
	if err := c.setSession(&Session{RefreshToken: "secret-token"}); err != nil {
		t.Fatal(err)
	}
	if got := NewClient("http://x", "k", file).Current(); got == nil || got.RefreshToken != "secret-token" {
		t.Fatalf("got %+v", got)
	}
}
