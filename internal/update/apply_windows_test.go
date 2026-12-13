package update

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"unsafe"

	"golang.org/x/sys/windows"
)

func TestShellExecuteInfoSize(t *testing.T) {
	want := map[string]uintptr{"amd64": 112, "arm64": 112, "386": 60}[runtime.GOARCH]
	if got := unsafe.Sizeof(shellExecuteInfo{}); want != 0 && got != want {
		t.Fatalf("SHELLEXECUTEINFOW is %d bytes, want %d", got, want)
	}
}

func TestProcessesRunningFindsSelf(t *testing.T) {
	self, _ := os.Executable()
	pids := processesRunning(self, 0)
	me := windows.GetCurrentProcessId()
	for _, p := range pids {
		if p == me {
			return
		}
	}
	t.Fatalf("did not find this process (%d) in %v", me, pids)
}

// helperPlan writes a plan the way apply does and returns its path.
func helperPlan(t *testing.T, p Plan) string {
	dir := t.TempDir()
	p.Result = filepath.Join(dir, "result.json")
	b, _ := json.Marshal(p)
	path := filepath.Join(dir, "plan.json")
	if err := os.WriteFile(path, b, 0o644); err != nil {
		t.Fatal(err)
	}
	return path
}

func sys32(name string) string { return filepath.Join(os.Getenv("SystemRoot"), "System32", name) }

func TestHelperSwapsBinary(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "app.exe")
	if err := copyFile(sys32("whoami.exe"), exe); err != nil {
		t.Fatal(err)
	}
	newer := filepath.Join(dir, "new.exe")
	if err := copyFile(sys32("hostname.exe"), newer); err != nil {
		t.Fatal(err)
	}
	plan := helperPlan(t, Plan{File: newer, Kind: Binary, Exe: exe, PID: 0, Version: "9.9.9"})
	if code := RunHelper(plan); code != 0 {
		log, _ := os.ReadFile(filepath.Join(filepath.Dir(plan), "update.log"))
		t.Fatalf("helper exited %d\n%s", code, log)
	}
	if fileHash(exe) != fileHash(newer) {
		t.Fatal("the executable was not replaced")
	}
	r, ok := TakeResult(filepath.Join(filepath.Dir(plan), "result.json"))
	if !ok || !r.OK || r.Version != "9.9.9" {
		t.Fatalf("result: %+v %v", r, ok)
	}
}

func TestHelperReportsFailedInstaller(t *testing.T) {
	dir := t.TempDir()
	exe := filepath.Join(dir, "app.exe")
	if err := copyFile(sys32("hostname.exe"), exe); err != nil {
		t.Fatal(err)
	}
	// whoami rejects "/S /D=…" and exits 1, like an installer that fails
	plan := helperPlan(t, Plan{File: sys32("whoami.exe"), Kind: Installer, Exe: exe, InstallDir: dir, Version: "9.9.9"})
	if code := RunHelper(plan); code == 0 {
		t.Fatal("helper reported success")
	}
	r, ok := TakeResult(filepath.Join(filepath.Dir(plan), "result.json"))
	if !ok || r.OK || !strings.Contains(r.Error, "code") {
		t.Fatalf("result: %+v %v", r, ok)
	}
	log, _ := os.ReadFile(r.Log)
	if !strings.Contains(string(log), "FAILED") {
		t.Fatalf("log does not record the failure:\n%s", log)
	}
}
