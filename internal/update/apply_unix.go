//go:build !windows

package update

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

func shQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

func apply(p Plan) error {
	dir := filepath.Dir(p.File)
	var sh strings.Builder
	fmt.Fprintf(&sh, "while kill -0 %d 2>/dev/null; do sleep 0.3; done\n", p.PID)
	switch p.Kind {
	case AppBundle:
		// …/App Design.app/Contents/MacOS/app-design → the bundle
		bundle := filepath.Dir(filepath.Dir(filepath.Dir(p.Exe)))
		if !strings.HasSuffix(bundle, ".app") {
			return errors.New("App Design is not running from an .app bundle, so it can't update itself; download the new version instead")
		}
		staged := filepath.Join(dir, "staged")
		_ = os.RemoveAll(staged)
		app, err := extractZip(p.File, staged)
		if err != nil {
			return err
		}
		fmt.Fprintf(&sh, "OLD=%s; NEW=%s\n", shQuote(bundle), shQuote(app))
		sh.WriteString(`rm -rf "$OLD.old"; mv "$OLD" "$OLD.old" && mv "$NEW" "$OLD" && rm -rf "$OLD.old" || { [ -d "$OLD" ] || mv "$OLD.old" "$OLD"; }` + "\n")
		sh.WriteString(`xattr -dr com.apple.quarantine "$OLD" 2>/dev/null; open "$OLD"` + "\n")
	case Tarball, Binary:
		bin := p.File
		if p.Kind == Tarball {
			var err error
			if bin, err = extractTarball(p.File, filepath.Join(dir, "staged"), filepath.Base(p.Exe)); err != nil {
				return err
			}
		}
		fmt.Fprintf(&sh, "EXE=%s; NEW=%s\n", shQuote(p.Exe), shQuote(bin))
		sh.WriteString(`cp "$NEW" "$EXE.new" && chmod +x "$EXE.new" && mv -f "$EXE.new" "$EXE"; nohup "$EXE" >/dev/null 2>&1 &` + "\n")
	default:
		return fmt.Errorf("can't install a %s update on this system", p.Kind)
	}
	script := filepath.Join(dir, "install-update.sh")
	sh.WriteString(`rm -f "$0"` + "\n")
	if err := os.WriteFile(script, []byte(sh.String()), 0o755); err != nil {
		return err
	}
	cmd := exec.Command("/bin/sh", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

// runHelper is only used on Windows; elsewhere apply runs a shell script.
func runHelper(string) int { return 1 }
