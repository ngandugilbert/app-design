package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"runtime"
	"strings"
	"testing"
	"time"

	"app-design/internal/update"
)

func TestUpdaterFlow(t *testing.T) {
	payload := []byte(strings.Repeat("v9", 100000))
	sum := sha256.Sum256(payload)
	asset := map[string]string{"windows": "app-design-windows-amd64.exe", "darwin": "app-design-macos-universal.zip", "linux": "app-design-linux-amd64.tar.gz"}[runtime.GOOS]
	published := true
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/me/app/releases/latest":
			if !published {
				http.NotFound(w, r)
				return
			}
			fmt.Fprintf(w, `{"tag_name":"v9.0.0","body":"## New\n- Faster","html_url":"https://github.com/me/app/releases/v9.0.0","assets":[
			  {"name":%q,"browser_download_url":"%s/bin","size":%d},{"name":"SHA256SUMS","browser_download_url":"%s/sums","size":1}]}`, asset, srv.URL, len(payload), srv.URL)
		case "/bin":
			w.Write(payload)
		case "/sums":
			fmt.Fprintf(w, "%s  %s\n", hex.EncodeToString(sum[:]), asset)
		}
	}))
	defer srv.Close()
	oldAPI, oldRepo := update.API, updateRepo
	update.API, updateRepo = srv.URL, "me/app"
	defer func() { update.API, updateRepo = oldAPI, oldRepo }()

	a := testApp(t)
	published = false
	if st := a.CheckForUpdates(); st.State != "current" || !strings.Contains(st.Message, "No release") {
		t.Fatalf("no release yet: %+v", st)
	}
	published = true
	st := a.CheckForUpdates()
	if st.State != "available" || st.Latest != "9.0.0" || st.Current != appVersion() || !strings.Contains(st.Notes, "Faster") || st.Size != int64(len(payload)) {
		t.Fatalf("check: %+v", st)
	}
	if err := a.DownloadUpdate(); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(20 * time.Second)
	for a.UpdateState().State == "downloading" && time.Now().Before(deadline) {
		time.Sleep(50 * time.Millisecond)
	}
	if st := a.UpdateState(); st.State != "ready" || st.Progress != 1 {
		t.Fatalf("download: %+v", st)
	}
	a.updates.mu.Lock()
	file := a.updates.file
	a.updates.mu.Unlock()
	if b, err := os.ReadFile(file); err != nil || len(b) != len(payload) {
		t.Fatalf("downloaded file: %v", err)
	}
	os.RemoveAll(file)

	// skipping hides the notice for this version only
	if st := a.SkipUpdate("9.0.0"); !st.Skipped {
		t.Fatalf("skip: %+v", st)
	}
	if st := a.SetUpdateCheck(false); st.AutoCheck || !a.settings.get().NoUpdateCheck {
		t.Fatalf("auto check off: %+v", st)
	}
}

func TestAppVersion(t *testing.T) {
	if v := appVersion(); v == "" || v == "0.0.0" {
		t.Fatalf("version from wails.json: %q", v)
	}
	old := version
	version = "v2.3.4"
	defer func() { version = old }()
	if appVersion() != "2.3.4" {
		t.Fatalf("ldflags version: %q", appVersion())
	}
}
