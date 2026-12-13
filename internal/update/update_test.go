package update

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{
		{"1.0.1", "1.0.0", true},
		{"v1.2.0", "1.10.0", false},
		{"1.10.0", "v1.9.9", true},
		{"2.0.0", "2.0.0", false},
		{"2.0.0", "2.0.0-beta.1", true},
		{"2.0.0-beta.2", "2.0.0-beta.1", true},
		{"1.0", "1.0.0", false},
		{"1.0.0+build5", "1.0.0", false},
	} {
		if got := Newer(c.a, c.b); got != c.want {
			t.Errorf("Newer(%q, %q) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}

var assets = []Asset{
	{Name: "app-design-windows-amd64-installer.exe"},
	{Name: "app-design-windows-amd64.exe"},
	{Name: "app-design-macos-universal.zip"},
	{Name: "app-design-linux-amd64.tar.gz"},
	{Name: "SHA256SUMS"},
}

func TestPick(t *testing.T) {
	for _, c := range []struct {
		goos, arch string
		inst       bool
		name       string
		kind       Kind
	}{
		{"windows", "amd64", true, "app-design-windows-amd64-installer.exe", Installer},
		{"windows", "amd64", false, "app-design-windows-amd64.exe", Binary},
		{"darwin", "arm64", false, "app-design-macos-universal.zip", AppBundle},
		{"linux", "amd64", false, "app-design-linux-amd64.tar.gz", Tarball},
	} {
		a, k, ok := Pick(assets, c.goos, c.arch, c.inst)
		if !ok || a.Name != c.name || k != c.kind {
			t.Errorf("%s/%s installed=%v: got %q %s %v", c.goos, c.arch, c.inst, a.Name, k, ok)
		}
	}
	if _, _, ok := Pick(assets, "linux", "arm64", false); ok {
		t.Error("no linux/arm64 asset should be found")
	}
	// only an installer published: portable copies still get it
	if a, k, ok := Pick(assets[:1], "windows", "amd64", false); !ok || k != Installer || a.Name != assets[0].Name {
		t.Errorf("installer fallback: %q %s %v", a.Name, k, ok)
	}
}

// fakeGitHub serves one release with a binary asset and its checksum.
func fakeGitHub(t *testing.T, payload []byte, sum string) *httptest.Server {
	var srv *httptest.Server
	srv = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/repos/me/app/releases/latest":
			fmt.Fprintf(w, `{"tag_name":"v1.3.0","name":"App Design 1.3","body":"- Faster canvas","html_url":"https://example/rel","published_at":"2026-12-01T00:00:00Z",
			  "assets":[{"name":"app-design-windows-amd64.exe","browser_download_url":"%[1]s/dl/bin","size":%[2]d},{"name":"SHA256SUMS","browser_download_url":"%[1]s/dl/sums","size":10}]}`, srv.URL, len(payload))
		case "/repos/me/none/releases/latest":
			http.NotFound(w, r)
		case "/dl/bin":
			w.Header().Set("Content-Length", fmt.Sprint(len(payload)))
			w.Write(payload)
		case "/dl/sums":
			fmt.Fprintf(w, "%s  app-design-windows-amd64.exe\nabc  other.zip\n", sum)
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)
	return srv
}

func TestLatestAndDownload(t *testing.T) {
	payload := []byte(strings.Repeat("new version ", 50000))
	h := sha256.Sum256(payload)
	srv := fakeGitHub(t, payload, hex.EncodeToString(h[:]))
	old := API
	API = srv.URL
	defer func() { API = old }()
	ctx := context.Background()

	if _, err := Latest(ctx, "me", "none"); err != ErrNoRelease {
		t.Fatalf("missing release: %v", err)
	}
	rel, err := Latest(ctx, "me", "app")
	if err != nil {
		t.Fatal(err)
	}
	if rel.Version != "1.3.0" || rel.Notes != "- Faster canvas" || len(rel.Assets) != 2 {
		t.Fatalf("release: %+v", rel)
	}
	a, _, _ := Pick(rel.Assets, "windows", "amd64", false)
	var last, total int64
	path, err := Download(ctx, rel, a, t.TempDir(), func(d, tot int64) { last, total = d, tot })
	if err != nil {
		t.Fatal(err)
	}
	if last != int64(len(payload)) || total != int64(len(payload)) {
		t.Fatalf("progress: %d / %d", last, total)
	}
	if b, _ := os.ReadFile(path); string(b) != string(payload) {
		t.Fatal("downloaded file differs")
	}

	// a tampered download is refused and not left on disk
	bad := fakeGitHub(t, payload, strings.Repeat("0", 64))
	API = bad.URL
	rel, _ = Latest(ctx, "me", "app")
	a, _, _ = Pick(rel.Assets, "windows", "amd64", false)
	dir := t.TempDir()
	if _, err := Download(ctx, rel, a, dir, nil); err == nil || !strings.Contains(err.Error(), "checksum") {
		t.Fatalf("bad checksum accepted: %v", err)
	}
	if left, _ := os.ReadDir(dir); len(left) != 0 {
		t.Fatalf("bad download left files: %v", left)
	}
}

func TestExtract(t *testing.T) {
	dir := t.TempDir()
	// zip with an .app bundle
	zp := filepath.Join(dir, "a.zip")
	zf, _ := os.Create(zp)
	zw := zip.NewWriter(zf)
	w, _ := zw.Create("App Design.app/Contents/MacOS/app-design")
	w.Write([]byte("bin"))
	zw.Close()
	zf.Close()
	app, err := extractZip(zp, filepath.Join(dir, "z"))
	if err != nil || filepath.Base(app) != "App Design.app" {
		t.Fatalf("zip: %q %v", app, err)
	}
	if b, _ := os.ReadFile(filepath.Join(app, "Contents", "MacOS", "app-design")); string(b) != "bin" {
		t.Fatal("zip content missing")
	}
	// zip slip is refused
	zp2 := filepath.Join(dir, "evil.zip")
	zf, _ = os.Create(zp2)
	zw = zip.NewWriter(zf)
	w, _ = zw.Create("../../evil.txt")
	w.Write([]byte("x"))
	zw.Close()
	zf.Close()
	if _, err := extractZip(zp2, filepath.Join(dir, "z2")); err == nil {
		t.Fatal("zip slip not refused")
	}
	// tarball with the executable
	tp := filepath.Join(dir, "a.tar.gz")
	tf, _ := os.Create(tp)
	gz := gzip.NewWriter(tf)
	tw := tar.NewWriter(gz)
	tw.WriteHeader(&tar.Header{Name: "README.md", Mode: 0o644, Size: 2})
	tw.Write([]byte("hi"))
	tw.WriteHeader(&tar.Header{Name: "app-design", Mode: 0o755, Size: 3})
	tw.Write([]byte("new"))
	tw.Close()
	gz.Close()
	tf.Close()
	bin, err := extractTarball(tp, filepath.Join(dir, "t"), "app-design")
	if err != nil || filepath.Base(bin) != "app-design" {
		t.Fatalf("tar: %q %v", bin, err)
	}
}
