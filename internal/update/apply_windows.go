package update

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

const (
	createNewProcessGroup = 0x00000200
	detachedProcess       = 0x00000008
)

// psQuote makes a single-quoted PowerShell string.
func psQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

// script returns the PowerShell the helper runs.
func script(p Plan) string {
	var b strings.Builder
	b.WriteString("$ErrorActionPreference = 'Stop'\n")
	fmt.Fprintf(&b, "try { Wait-Process -Id %d -Timeout 60 -ErrorAction SilentlyContinue } catch {}\n", p.PID)
	switch p.Kind {
	case Installer:
		if p.InstallDir != "" {
			// silent install over the existing one; /D must be last and unquoted.
			// Start-Process goes through ShellExecute, so Windows asks for admin
			// rights if the installer needs them.
			fmt.Fprintf(&b, "try { Start-Process -FilePath %s -ArgumentList %s -Wait } catch {}\n", psQuote(p.File), psQuote("/S /D="+p.InstallDir))
			fmt.Fprintf(&b, "Start-Process -FilePath %s\n", psQuote(p.Exe))
		} else {
			// not installed: let the user go through the installer
			fmt.Fprintf(&b, "Start-Process -FilePath %s\n", psQuote(p.File))
		}
	default: // Binary: swap the executable, keep the old one until next start
		fmt.Fprintf(&b, "$exe = %s; $new = %s\n", psQuote(p.Exe), psQuote(p.File))
		b.WriteString("try {\n  Move-Item -LiteralPath $exe -Destination ($exe + '.old') -Force\n  Copy-Item -LiteralPath $new -Destination $exe -Force\n} catch {\n  if (-not (Test-Path -LiteralPath $exe)) { Move-Item -LiteralPath ($exe + '.old') -Destination $exe -Force }\n}\n")
		b.WriteString("Start-Process -FilePath $exe\n")
	}
	b.WriteString("Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force -ErrorAction SilentlyContinue\n")
	return b.String()
}

func apply(p Plan) error {
	ps := filepath.Join(filepath.Dir(p.File), "install-update.ps1")
	// UTF-8 with BOM so Windows PowerShell 5.1 reads non-ASCII paths right
	if err := os.WriteFile(ps, append([]byte{0xEF, 0xBB, 0xBF}, []byte(script(p))...), 0o644); err != nil {
		return err
	}
	cmd := exec.Command("powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", ps)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: createNewProcessGroup | detachedProcess}
	if err := cmd.Start(); err != nil {
		return fmt.Errorf("could not start the installer: %w", err)
	}
	return cmd.Process.Release()
}
