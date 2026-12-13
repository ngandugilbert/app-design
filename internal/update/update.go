// Package update finds, downloads and installs new App Design releases
// published on GitHub Releases.
//
// Release assets are recognised by name (see the release workflow):
//
//	app-design-windows-amd64-installer.exe   NSIS installer
//	app-design-windows-amd64.exe             portable executable
//	app-design-macos-universal.zip           zipped App Design.app
//	app-design-linux-amd64.tar.gz            executable in a tarball
//	SHA256SUMS                               checksums of the above
package update

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// API is the GitHub API root (tests point it at a fake server).
var API = "https://api.github.com"

// Release is the newest published release.
type Release struct {
	Version string  `json:"version"` // without the leading v
	Tag     string  `json:"tag"`
	Name    string  `json:"name"`
	Notes   string  `json:"notes"`
	URL     string  `json:"url"` // release page
	Date    string  `json:"date"`
	Assets  []Asset `json:"-"`
}

// Asset is a downloadable release file.
type Asset struct {
	Name string `json:"name"`
	URL  string `json:"url"`
	Size int64  `json:"size"`
}

var client = &http.Client{Timeout: 30 * time.Second}

// Latest returns the newest non-draft, non-prerelease release of owner/repo.
func Latest(ctx context.Context, owner, repo string) (*Release, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf("%s/repos/%s/%s/releases/latest", API, owner, repo), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "app-design-updater")
	resp, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("could not reach GitHub: %w", err)
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusOK:
	case http.StatusNotFound:
		return nil, ErrNoRelease
	case http.StatusForbidden, http.StatusTooManyRequests:
		return nil, errors.New("GitHub is rate limiting update checks; try again later")
	default:
		return nil, fmt.Errorf("GitHub answered %s", resp.Status)
	}
	var r struct {
		TagName     string `json:"tag_name"`
		Name        string `json:"name"`
		Body        string `json:"body"`
		HTMLURL     string `json:"html_url"`
		PublishedAt string `json:"published_at"`
		Assets      []struct {
			Name string `json:"name"`
			URL  string `json:"browser_download_url"`
			Size int64  `json:"size"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&r); err != nil {
		return nil, err
	}
	rel := &Release{Version: strings.TrimPrefix(r.TagName, "v"), Tag: r.TagName, Name: r.Name, Notes: r.Body, URL: r.HTMLURL, Date: r.PublishedAt}
	for _, a := range r.Assets {
		rel.Assets = append(rel.Assets, Asset{Name: a.Name, URL: a.URL, Size: a.Size})
	}
	return rel, nil
}

// ErrNoRelease means the repository has no published release yet.
var ErrNoRelease = errors.New("no release has been published yet")

// Newer reports whether version a is newer than b (semantic versions, an
// optional leading v; a pre-release sorts before its release).
func Newer(a, b string) bool { return compare(a, b) > 0 }

func compare(a, b string) int {
	pa, pra := parse(a)
	pb, prb := parse(b)
	for i := range 3 {
		if pa[i] != pb[i] {
			if pa[i] > pb[i] {
				return 1
			}
			return -1
		}
	}
	switch {
	case pra == prb:
		return 0
	case pra == "":
		return 1
	case prb == "":
		return -1
	case pra > prb:
		return 1
	}
	return -1
}

func parse(v string) (nums [3]int, pre string) {
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	v, _, _ = strings.Cut(v, "+")
	v, pre, _ = strings.Cut(v, "-")
	for i, p := range strings.SplitN(v, ".", 3) {
		nums[i], _ = strconv.Atoi(p)
	}
	return nums, pre
}

// Kind is how an asset gets installed.
type Kind string

const (
	Installer Kind = "installer" // Windows NSIS installer
	Binary    Kind = "binary"    // replace the running executable
	AppBundle Kind = "bundle"    // macOS .app in a zip
	Tarball   Kind = "tarball"   // Linux executable in a .tar.gz
)

// Pick chooses the asset for this OS and architecture. preferInstaller is
// true when the app was installed with the Windows installer.
func Pick(assets []Asset, goos, goarch string, preferInstaller bool) (Asset, Kind, bool) {
	find := func(ok func(n string) bool) (Asset, bool) {
		for _, a := range assets {
			if ok(strings.ToLower(a.Name)) {
				return a, true
			}
		}
		return Asset{}, false
	}
	switch goos {
	case "windows":
		inst, hasInst := find(func(n string) bool { return strings.Contains(n, "windows") && strings.Contains(n, goarch) && strings.HasSuffix(n, "-installer.exe") })
		bin, hasBin := find(func(n string) bool { return strings.Contains(n, "windows") && strings.Contains(n, goarch) && strings.HasSuffix(n, ".exe") && !strings.HasSuffix(n, "-installer.exe") })
		if hasInst && (preferInstaller || !hasBin) {
			return inst, Installer, true
		}
		if hasBin {
			return bin, Binary, true
		}
	case "darwin":
		if a, ok := find(func(n string) bool { return (strings.Contains(n, "macos") || strings.Contains(n, "darwin")) && strings.HasSuffix(n, ".zip") }); ok {
			return a, AppBundle, true
		}
	case "linux":
		if a, ok := find(func(n string) bool { return strings.Contains(n, "linux") && strings.Contains(n, goarch) && strings.HasSuffix(n, ".tar.gz") }); ok {
			return a, Tarball, true
		}
	}
	return Asset{}, "", false
}

// PickHere is Pick for the running program.
func PickHere(assets []Asset, preferInstaller bool) (Asset, Kind, bool) {
	return Pick(assets, runtime.GOOS, runtime.GOARCH, preferInstaller)
}

// Download saves an asset into dir, reporting progress, and checks it against
// the release's SHA256SUMS when the release has one.
func Download(ctx context.Context, rel *Release, a Asset, dir string, progress func(done, total int64)) (string, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", err
	}
	want, err := checksum(ctx, rel, a.Name)
	if err != nil {
		return "", err
	}
	dst := filepath.Join(dir, filepath.Base(a.Name))
	tmp := dst + ".part"
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, a.URL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "app-design-updater")
	// downloads can be large: no overall timeout, the context cancels them
	resp, err := (&http.Client{}).Do(req)
	if err != nil {
		return "", fmt.Errorf("download failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("download failed: %s", resp.Status)
	}
	total := resp.ContentLength
	if total <= 0 {
		total = a.Size
	}
	f, err := os.Create(tmp)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	var done int64
	buf := make([]byte, 256<<10)
	for {
		n, rerr := resp.Body.Read(buf)
		if n > 0 {
			if _, werr := f.Write(buf[:n]); werr != nil {
				f.Close()
				return "", werr
			}
			h.Write(buf[:n])
			done += int64(n)
			if progress != nil {
				progress(done, total)
			}
		}
		if rerr == io.EOF {
			break
		}
		if rerr != nil {
			f.Close()
			os.Remove(tmp)
			return "", fmt.Errorf("download failed: %w", rerr)
		}
	}
	if err := f.Close(); err != nil {
		return "", err
	}
	if a.Size > 0 && done != a.Size {
		os.Remove(tmp)
		return "", fmt.Errorf("download incomplete: got %d of %d bytes", done, a.Size)
	}
	if got := hex.EncodeToString(h.Sum(nil)); want != "" && !strings.EqualFold(got, want) {
		os.Remove(tmp)
		return "", errors.New("the download does not match the release checksum, so it was discarded")
	}
	os.Remove(dst)
	if err := os.Rename(tmp, dst); err != nil {
		return "", err
	}
	return dst, nil
}

// checksum returns the expected SHA-256 of name from the release's
// SHA256SUMS ("" if the release has no checksum file).
func checksum(ctx context.Context, rel *Release, name string) (string, error) {
	var sums *Asset
	for i, a := range rel.Assets {
		if n := strings.ToLower(a.Name); n == "sha256sums" || n == "sha256sums.txt" || n == "checksums.txt" {
			sums = &rel.Assets[i]
		}
	}
	if sums == nil {
		return "", nil
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sums.URL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "app-design-updater")
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("could not fetch checksums: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("could not fetch checksums: %s", resp.Status)
	}
	sc := bufio.NewScanner(io.LimitReader(resp.Body, 1<<20))
	for sc.Scan() {
		f := strings.Fields(sc.Text())
		if len(f) == 2 && strings.TrimPrefix(f[1], "*") == name {
			return f[0], nil
		}
	}
	if err := sc.Err(); err != nil {
		return "", fmt.Errorf("could not read checksums: %w", err)
	}
	return "", fmt.Errorf("the release checksums do not list %s", name)
}
