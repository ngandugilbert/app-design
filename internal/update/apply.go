package update

import (
	"archive/tar"
	"archive/zip"
	"compress/gzip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// Plan describes how to replace the running app with a downloaded update.
type Plan struct {
	File       string // the downloaded asset
	Kind       Kind
	Exe        string // the running executable
	InstallDir string // Windows: folder the installer installed into ("" if not installed)
	PID        int    // the running app; the helper waits for it to exit
	Version    string // the version being installed
	Result     string // where the helper records how it went (see TakeResult)
}

// HelperFlag starts the executable as the update helper (Windows):
// app-design --apply-update <plan.json>
const HelperFlag = "--apply-update"

// RunHelper applies the plan saved at planPath and returns an exit code.
func RunHelper(planPath string) int { return runHelper(planPath) }

// Result is what the helper writes after an install attempt.
type Result struct {
	Version string `json:"version"`
	OK      bool   `json:"ok"`
	Error   string `json:"error,omitempty"`
	Log     string `json:"log,omitempty"`
}

// TakeResult reads and removes the result of the last install attempt.
func TakeResult(path string) (Result, bool) {
	var r Result
	b, err := os.ReadFile(path)
	if err != nil {
		return r, false
	}
	_ = os.Remove(path)
	return r, json.Unmarshal(b, &r) == nil
}

// Installed reports whether exe was installed by the Windows installer (it
// leaves uninstall.exe next to the executable).
func Installed(exe string) bool {
	_, err := os.Stat(filepath.Join(filepath.Dir(exe), "uninstall.exe"))
	return err == nil
}

// Apply starts a detached helper that waits for the app to exit, installs
// the update and starts the new version. The caller must quit right after.
func Apply(p Plan) error {
	if p.File == "" || p.Exe == "" {
		return errors.New("nothing to install")
	}
	return apply(p)
}

// CleanupOld removes the previous executable left behind by a binary update.
func CleanupOld(exe string) { _ = os.Remove(exe + ".old") }

// extractZip unpacks a zip into dir (keeping file modes and symlinks) and
// returns the first top-level *.app it contains.
func extractZip(zipPath, dir string) (string, error) {
	r, err := zip.OpenReader(zipPath)
	if err != nil {
		return "", err
	}
	defer r.Close()
	app := ""
	for _, f := range r.File {
		target, err := safeJoin(dir, f.Name)
		if err != nil {
			return "", err
		}
		if top, _, _ := strings.Cut(strings.TrimPrefix(filepath.ToSlash(f.Name), "./"), "/"); app == "" && strings.HasSuffix(top, ".app") {
			app = filepath.Join(dir, top)
		}
		mode := f.Mode()
		switch {
		case f.FileInfo().IsDir():
			if err := os.MkdirAll(target, 0o755); err != nil {
				return "", err
			}
		case mode&os.ModeSymlink != 0:
			rc, err := f.Open()
			if err != nil {
				return "", err
			}
			link, _ := io.ReadAll(rc)
			rc.Close()
			_ = os.MkdirAll(filepath.Dir(target), 0o755)
			if err := os.Symlink(string(link), target); err != nil {
				return "", err
			}
		default:
			if err := writeFile(target, mode.Perm(), func() (io.ReadCloser, error) { return f.Open() }); err != nil {
				return "", err
			}
		}
	}
	if app == "" {
		return "", errors.New("the update archive has no .app inside")
	}
	return app, nil
}

// extractTarball unpacks the executable named like exe (or the first
// executable file) from a .tar.gz into dir.
func extractTarball(tgz, dir, exeName string) (string, error) {
	f, err := os.Open(tgz)
	if err != nil {
		return "", err
	}
	defer f.Close()
	gz, err := gzip.NewReader(f)
	if err != nil {
		return "", err
	}
	tr := tar.NewReader(gz)
	found := ""
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return "", err
		}
		if h.Typeflag != tar.TypeReg {
			continue
		}
		base := filepath.Base(h.Name)
		if base != exeName && (found != "" || h.FileInfo().Mode().Perm()&0o111 == 0) {
			continue
		}
		target := filepath.Join(dir, base)
		if err := writeFile(target, 0o755, func() (io.ReadCloser, error) { return io.NopCloser(tr), nil }); err != nil {
			return "", err
		}
		found = target
		if base == exeName {
			break
		}
	}
	if found == "" {
		return "", fmt.Errorf("the update archive has no %s inside", exeName)
	}
	return found, nil
}

func writeFile(target string, perm os.FileMode, open func() (io.ReadCloser, error)) error {
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	rc, err := open()
	if err != nil {
		return err
	}
	defer rc.Close()
	if perm == 0 {
		perm = 0o644
	}
	out, err := os.OpenFile(target, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, perm)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, rc); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}

// safeJoin keeps archive entries inside dir ("zip slip").
func safeJoin(dir, name string) (string, error) {
	target := filepath.Join(dir, filepath.FromSlash(name))
	rel, err := filepath.Rel(dir, target)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return "", fmt.Errorf("unsafe path in update archive: %s", name)
	}
	return target, nil
}
