package main

import (
	"context"
	"os/exec"
	"strconv"
	"sync"
	"syscall"
	"time"
	"unsafe"
)

// Windows' answers, all without a permission: the front window and its program, the idle time, the running programs.
// A program is named by its file: "chrome" for chrome.exe, and its identifier is the file's name in small letters.

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	procForeground  = user32.NewProc("GetForegroundWindow")
	procWindowPid   = user32.NewProc("GetWindowThreadProcessId")
	procWindowText  = user32.NewProc("GetWindowTextW")
	procLastInput   = user32.NewProc("GetLastInputInfo")
	procTick        = kernel32.NewProc("GetTickCount")
	procTick64      = kernel32.NewProc("GetTickCount64")
	procAwake       = kernel32.NewProc("QueryUnbiasedInterruptTime")
	procOpenProcess = kernel32.NewProc("OpenProcess")
	procImageName   = kernel32.NewProc("QueryFullProcessImageNameW")
)

type windows struct{ boot int64 }

func newSystem() System { return &windows{} }

func (*windows) Front() (Front, error) {
	hwnd, _, _ := procForeground.Call()
	if hwnd == 0 {
		return Front{}, nil // nothing in front: the lock screen
	}
	var pid uint32
	procWindowPid.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
	if pid == 0 {
		return Front{}, nil
	}
	// PROCESS_QUERY_LIMITED_INFORMATION: enough for the file's name, and given for other people's programs too.
	h, _, err := procOpenProcess.Call(0x1000, 0, uintptr(pid))
	if h == 0 {
		return Front{}, err
	}
	defer syscall.CloseHandle(syscall.Handle(h))
	path := make([]uint16, 1024)
	size := uint32(len(path))
	if ok, _, err := procImageName.Call(h, 0, uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&size))); ok == 0 {
		return Front{}, err
	}
	f := named(syscall.UTF16ToString(path[:size]), int(pid))
	title := make([]uint16, 512)
	if n, _, _ := procWindowText.Call(hwnd, uintptr(unsafe.Pointer(&title[0])), uintptr(len(title))); n > 0 {
		f.Title = syscall.UTF16ToString(title[:n])
	}
	return f, nil
}

func (*windows) Idle() (time.Duration, error) {
	info := struct{ size, at uint32 }{size: 8}
	if ok, _, err := procLastInput.Call(uintptr(unsafe.Pointer(&info))); ok == 0 {
		return 0, err
	}
	// Both count milliseconds in 32 bits and wrap together, so their difference holds across the wrap.
	tick, _, _ := procTick.Call()
	return time.Duration(uint32(tick)-info.at) * time.Millisecond, nil
}

// Boot is worked out once. With Windows' fast start-up it survives a shutdown, which is why Awake is there.
func (w *windows) Boot() int64 {
	if w.boot == 0 {
		tick, _, _ := procTick64.Call()
		w.boot = time.Now().UnixMilli() - int64(tick)
	}
	return w.boot
}

// Awake counts in units of 100 nanoseconds, and stands still while the computer sleeps or is off.
func (*windows) Awake() int64 {
	var t uint64
	if ok, _, _ := procAwake.Call(uintptr(unsafe.Pointer(&t))); ok == 0 {
		return 0
	}
	return int64(t / 10_000)
}

func (*windows) Running() []Front {
	snap, err := syscall.CreateToolhelp32Snapshot(syscall.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return nil
	}
	defer syscall.CloseHandle(snap)
	var apps []Front
	var e syscall.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = syscall.Process32First(snap, &e); err == nil; err = syscall.Process32Next(snap, &e) {
		apps = append(apps, named(syscall.UTF16ToString(e.ExeFile[:]), int(e.ProcessID)))
	}
	return apps
}

// Close asks a program to end the way the X in its window does (taskkill without /F), with no window of its own.
func (*windows) Close(pid int) error {
	// A taskkill that hangs is ended after five seconds, so the looks go on.
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "taskkill", "/PID", strconv.Itoa(pid))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.WaitDelay = time.Second
	return cmd.Run()
}

// Force makes a program end (taskkill /F). Used only for the programs that hide in the tray (close.go).
func (*windows) Force(pid int) error {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "taskkill", "/F", "/PID", strconv.Itoa(pid))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	cmd.WaitDelay = time.Second
	return cmd.Run()
}

var (
	dwmapi          = syscall.NewLazyDLL(systemFile("dwmapi.dll"))
	procEnumWindows = user32.NewProc("EnumWindows")
	procIsVisible   = user32.NewProc("IsWindowVisible")
	procDwmAttr     = dwmapi.NewProc("DwmGetWindowAttribute")

	// One callback for the program's whole life: Windows gives a program only so many.
	enumMu   sync.Mutex
	enumSeen []uintptr
	enumCall = sync.OnceValue(func() uintptr {
		return syscall.NewCallback(func(hwnd, _ uintptr) uintptr {
			enumSeen = append(enumSeen, hwnd)
			return 1
		})
	})
)

// Windows names the windows a person can see, by program and title.
func (*windows) Windows() ([]Front, error) {
	enumMu.Lock()
	defer enumMu.Unlock()
	enumSeen = enumSeen[:0]
	if ok, _, err := procEnumWindows.Call(enumCall(), 0); ok == 0 {
		return nil, err
	}
	var list []Front
	for _, hwnd := range enumSeen {
		if visible, _, _ := procIsVisible.Call(hwnd); visible == 0 {
			continue
		}
		// DWMWA_CLOAKED: a Store app that is put away keeps a window that is "visible" and shown nowhere.
		var cloaked uint32
		if procDwmAttr.Find() == nil {
			procDwmAttr.Call(hwnd, 14, uintptr(unsafe.Pointer(&cloaked)), 4)
		}
		title := make([]uint16, 512)
		n, _, _ := procWindowText.Call(hwnd, uintptr(unsafe.Pointer(&title[0])), uintptr(len(title)))
		if cloaked != 0 || n == 0 {
			continue
		}
		var pid uint32
		procWindowPid.Call(hwnd, uintptr(unsafe.Pointer(&pid)))
		f := Front{Name: "pid " + strconv.Itoa(int(pid)), Pid: int(pid)}
		if h, _, _ := procOpenProcess.Call(0x1000, 0, uintptr(pid)); h != 0 {
			path := make([]uint16, 1024)
			size := uint32(len(path))
			if ok, _, _ := procImageName.Call(h, 0, uintptr(unsafe.Pointer(&path[0])), uintptr(unsafe.Pointer(&size))); ok != 0 {
				f = named(syscall.UTF16ToString(path[:size]), int(pid))
			}
			syscall.CloseHandle(syscall.Handle(h))
		}
		// The desktop itself is a window of Explorer's by this name.
		if f.Title = syscall.UTF16ToString(title[:n]); f.Title != "Program Manager" {
			list = append(list, f)
		}
	}
	return list, nil
}

// systemFile names a library in Windows' own folder. kernel32, user32 and advapi32 are always taken from there;
// any other is looked for beside the program first, where a file of its name could be put, unless it is named in full.
func systemFile(name string) string {
	dir := make([]uint16, 260)
	n, _, _ := kernel32.NewProc("GetSystemDirectoryW").Call(uintptr(unsafe.Pointer(&dir[0])), uintptr(len(dir)))
	if n == 0 || int(n) >= len(dir) {
		return name
	}
	return syscall.UTF16ToString(dir[:n]) + `\` + name
}

// alert shows why the program could not start: it has no console here.
func alert(text string) {
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString("CyberFocus")
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0x10)
}
