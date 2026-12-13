package update

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// On Windows the update is applied by a copy of the app itself, started with
// HelperFlag. It runs from the download folder, so it never locks the
// executable it replaces, and it writes every step to update.log there.

const (
	createNewProcessGroup = 0x00000200
	detachedProcess       = 0x00000008
	helperName            = "app-design-updater.exe"
	installerTimeout      = 10 * time.Minute
)

func apply(p Plan) error {
	dir := filepath.Dir(p.File)
	self, err := os.Executable()
	if err != nil {
		return err
	}
	helper := filepath.Join(dir, helperName)
	if err := copyFile(self, helper); err != nil {
		return fmt.Errorf("could not prepare the installer: %w", err)
	}
	plan := filepath.Join(dir, "plan.json")
	b, _ := json.MarshalIndent(p, "", "  ")
	if err := os.WriteFile(plan, b, 0o644); err != nil {
		return err
	}
	start := func(flags uint32) error {
		cmd := exec.Command(helper, HelperFlag, plan)
		cmd.Dir = dir
		cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: flags}
		if err := cmd.Start(); err != nil {
			return err
		}
		return cmd.Process.Release()
	}
	// Leave any job object the app runs in, so closing the app can't take the
	// helper down with it. Not every job allows that; then start it plainly.
	base := uint32(createNewProcessGroup | detachedProcess)
	if err := start(base | windows.CREATE_BREAKAWAY_FROM_JOB); err != nil {
		if err := start(base); err != nil {
			return fmt.Errorf("could not start the installer: %w", err)
		}
	}
	return nil
}

func runHelper(planPath string) int {
	dir := filepath.Dir(planPath)
	logFile, _ := os.OpenFile(filepath.Join(dir, "update.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	logf := func(format string, a ...any) {
		if logFile != nil {
			fmt.Fprintf(logFile, "%s  %s\n", time.Now().Format("15:04:05.000"), fmt.Sprintf(format, a...))
		}
	}
	defer func() {
		if logFile != nil {
			logFile.Close()
		}
	}()

	raw, err := os.ReadFile(planPath)
	var p Plan
	if err == nil {
		err = json.Unmarshal(raw, &p)
	}
	if err != nil {
		logf("cannot read the plan: %v", err)
		return 1
	}
	logf("updating to %s: kind=%s file=%s exe=%s dir=%s pid=%d", p.Version, p.Kind, p.File, p.Exe, p.InstallDir, p.PID)
	res := Result{Version: p.Version, Log: filepath.Join(dir, "update.log")}
	relaunch := true
	defer func() {
		if p.Result != "" {
			b, _ := json.Marshal(res)
			if err := os.WriteFile(p.Result, b, 0o644); err != nil {
				logf("cannot write the result: %v", err)
			}
		}
		if relaunch {
			if err := launch(p.Exe); err != nil {
				logf("could not start App Design again: %v", err)
			} else {
				logf("started %s", p.Exe)
			}
		}
	}()
	fail := func(msg string) int {
		res.Error = msg
		logf("FAILED: %s", msg)
		return 1
	}

	// 1. the app closes
	if !waitExit(uint32(p.PID), 60*time.Second) {
		logf("App Design (pid %d) is still running after 60s; ending it", p.PID)
		killPID(uint32(p.PID))
	}
	// 2. nothing else runs the executable (agents keep MCP bridges alive)
	if err := freeExe(p.Exe, logf); err != nil {
		return fail(err.Error())
	}
	before := fileHash(p.Exe)

	switch p.Kind {
	case Installer:
		if p.InstallDir == "" {
			// not installed: hand over to the installer's own pages
			relaunch = false
			if err := shellRun(p.File, "", false, 0, logf); err != nil {
				return fail("could not open the installer: " + err.Error())
			}
			res.OK = true
			return 0
		}
		// silent install over the current one; /D must be last and unquoted
		if err := shellRun(p.File, "/S /D="+p.InstallDir, true, installerTimeout, logf); err != nil {
			return fail(err.Error())
		}
	default: // Binary
		old := p.Exe + ".old"
		_ = os.Remove(old)
		if err := os.Rename(p.Exe, old); err != nil {
			return fail("could not move the old version aside: " + err.Error())
		}
		if err := copyFile(p.File, p.Exe); err != nil {
			_ = os.Remove(p.Exe)
			_ = os.Rename(old, p.Exe)
			return fail("could not put the new version in place: " + err.Error())
		}
	}

	if after := fileHash(p.Exe); after == "" || after == before {
		return fail("the installer finished but App Design was not replaced")
	}
	res.OK = true
	logf("installed")
	return 0
}

// shellRun starts a program through ShellExecuteEx, which shows the Windows
// permission prompt when the program asks for admin rights, and optionally
// waits for it and checks its exit code.
func shellRun(file, args string, wait bool, timeout time.Duration, logf func(string, ...any)) error {
	verb, _ := windows.UTF16PtrFromString("open")
	f, _ := windows.UTF16PtrFromString(file)
	d, _ := windows.UTF16PtrFromString(filepath.Dir(file))
	info := shellExecuteInfo{Mask: seeMaskNoCloseProcess | seeMaskNoAsync | seeMaskFlagNoUI, Verb: verb, File: f, Directory: d, Show: windows.SW_SHOWNORMAL}
	if args != "" {
		info.Parameters, _ = windows.UTF16PtrFromString(args)
	}
	info.Size = uint32(unsafe.Sizeof(info))
	logf("running %s %s", file, args)
	r, _, e := procShellExecuteEx.Call(uintptr(unsafe.Pointer(&info)))
	if r == 0 {
		if errors.Is(e, windows.ERROR_CANCELLED) {
			return errors.New("Windows asked for permission to install the update and it was declined")
		}
		return fmt.Errorf("could not start the installer: %v", e)
	}
	if info.Process == 0 {
		return nil
	}
	defer windows.CloseHandle(info.Process)
	if !wait {
		return nil
	}
	ev, _ := windows.WaitForSingleObject(info.Process, uint32(timeout/time.Millisecond))
	if ev == uint32(windows.WAIT_TIMEOUT) {
		return fmt.Errorf("the installer did not finish within %d minutes", int(timeout.Minutes()))
	}
	var code uint32
	_ = windows.GetExitCodeProcess(info.Process, &code)
	logf("installer exited with code %d", code)
	if code != 0 {
		return fmt.Errorf("the installer stopped with code %d", code)
	}
	return nil
}

var procShellExecuteEx = windows.NewLazySystemDLL("shell32.dll").NewProc("ShellExecuteExW")

const (
	seeMaskNoCloseProcess = 0x00000040
	seeMaskNoAsync        = 0x00000100
	seeMaskFlagNoUI       = 0x00000400
)

// shellExecuteInfo is SHELLEXECUTEINFOW.
type shellExecuteInfo struct {
	Size       uint32
	Mask       uint32
	Hwnd       windows.Handle
	Verb       *uint16
	File       *uint16
	Parameters *uint16
	Directory  *uint16
	Show       int32
	InstApp    windows.Handle
	IDList     uintptr
	Class      *uint16
	KeyClass   windows.Handle
	HotKey     uint32
	Icon       windows.Handle
	Process    windows.Handle
}

func waitExit(pid uint32, timeout time.Duration) bool {
	h, err := windows.OpenProcess(windows.SYNCHRONIZE, false, pid)
	if err != nil {
		return true // already gone
	}
	defer windows.CloseHandle(h)
	ev, _ := windows.WaitForSingleObject(h, uint32(timeout/time.Millisecond))
	return ev == windows.WAIT_OBJECT_0
}

func killPID(pid uint32) {
	h, err := windows.OpenProcess(windows.PROCESS_TERMINATE|windows.SYNCHRONIZE, false, pid)
	if err != nil {
		return
	}
	defer windows.CloseHandle(h)
	_ = windows.TerminateProcess(h, 1)
	_, _ = windows.WaitForSingleObject(h, 5000)
}

// freeExe ends every other process running exe (MCP bridges started by
// agents, a second window) and waits until the file can be replaced.
func freeExe(exe string, logf func(string, ...any)) error {
	self := windows.GetCurrentProcessId()
	deadline := time.Now().Add(30 * time.Second)
	for {
		pids := processesRunning(exe, self)
		if len(pids) == 0 && !locked(exe) {
			return nil
		}
		if time.Now().After(deadline) {
			return errors.New("App Design is still open somewhere (an agent may be using it); close it and try again")
		}
		for _, pid := range pids {
			logf("ending pid %d, which still runs %s", pid, exe)
			killPID(pid)
		}
		time.Sleep(500 * time.Millisecond)
	}
}

func processesRunning(exe string, skip uint32) []uint32 {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer windows.CloseHandle(snap)
	var out []uint32
	e := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	base := strings.ToLower(filepath.Base(exe))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if e.ProcessID == skip || strings.ToLower(windows.UTF16ToString(e.ExeFile[:])) != base {
			continue
		}
		h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, e.ProcessID)
		if err != nil {
			continue
		}
		buf := make([]uint16, windows.MAX_LONG_PATH)
		n := uint32(len(buf))
		if windows.QueryFullProcessImageName(h, 0, &buf[0], &n) == nil && strings.EqualFold(windows.UTF16ToString(buf[:n]), exe) {
			out = append(out, e.ProcessID)
		}
		windows.CloseHandle(h)
	}
	return out
}

// locked reports whether a running process still holds exe. A folder that
// needs admin rights refuses the open with "access denied"; that is not a lock.
func locked(exe string) bool {
	f, err := os.OpenFile(exe, os.O_RDWR, 0)
	if err == nil {
		f.Close()
		return false
	}
	return errors.Is(err, windows.ERROR_SHARING_VIOLATION)
}

func fileHash(path string) string {
	f, err := os.Open(path)
	if err != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return ""
	}
	return hex.EncodeToString(h.Sum(nil))
}

func launch(exe string) error {
	cmd := exec.Command(exe)
	cmd.Dir = filepath.Dir(exe)
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: createNewProcessGroup | detachedProcess}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	out, err := os.OpenFile(dst, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o755)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		return err
	}
	return out.Close()
}
