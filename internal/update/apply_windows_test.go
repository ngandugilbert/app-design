package update

import (
	"strings"
	"testing"
)

func TestWindowsScript(t *testing.T) {
	s := script(Plan{File: `C:\Temp\up\app-design-windows-amd64-installer.exe`, Kind: Installer, Exe: `C:\Program Files\me\App Design\app-design.exe`, InstallDir: `C:\Program Files\me\App Design`, PID: 42})
	for _, want := range []string{
		"Wait-Process -Id 42",
		`-ArgumentList '/S /D=C:\Program Files\me\App Design' -Wait`,
		`Start-Process -FilePath 'C:\Program Files\me\App Design\app-design.exe'`,
	} {
		if !strings.Contains(s, want) {
			t.Errorf("installer script is missing %q:\n%s", want, s)
		}
	}
	// not installed: run the installer interactively, no silent flag
	if s := script(Plan{File: `C:\t\i.exe`, Kind: Installer, Exe: `C:\x\a.exe`, PID: 1}); strings.Contains(s, "/S") || !strings.Contains(s, `Start-Process -FilePath 'C:\t\i.exe'`) {
		t.Errorf("interactive installer script:\n%s", s)
	}
	// quotes in paths are escaped for PowerShell
	s = script(Plan{File: `C:\Users\o'neil\new.exe`, Kind: Binary, Exe: `C:\Users\o'neil\app.exe`, PID: 1})
	if !strings.Contains(s, `'C:\Users\o''neil\app.exe'`) || !strings.Contains(s, "Move-Item") {
		t.Errorf("binary script:\n%s", s)
	}
}
