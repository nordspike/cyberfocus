//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"unsafe"
)

// The Start-menu entry is a link file, and Windows writes it: this asks the shell for a link, names the launcher in
// it, and has it saved. It runs in a copy of the program that ends at once (-start-menu, asked for in main.go),
// so a fault in these calls cannot take the record or the panel down.

var (
	ole32        = syscall.NewLazyDLL(systemFile("ole32.dll"))
	procCoInit   = ole32.NewProc("CoInitializeEx")
	procCoUninit = ole32.NewProc("CoUninitialize")
	procCoCreate = ole32.NewProc("CoCreateInstance")

	// Windows' own names: the link (CLSID_ShellLink), and its two sides (IShellLinkW, IPersistFile).
	classLink   = syscall.GUID{Data1: 0x00021401, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	sideLink    = syscall.GUID{Data1: 0x000214F9, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}
	sidePersist = syscall.GUID{Data1: 0x0000010B, Data4: [8]byte{0xC0, 0, 0, 0, 0, 0, 0, 0x46}}

	// What Windows reads and writes during the calls lies here, outside any stack: a stack can move.
	theLink, theFile *thing
	target16, at16   *uint16
)

// A thing Windows hands out is known by its table of calls, and the places in a table are fixed by Windows.
// In every table 0 asks for another side of the thing and 2 lets it go.
type thing struct{ calls *[21]uintptr }

const (
	another = 0  // IUnknown::QueryInterface
	letGo   = 2  // IUnknown::Release
	save6   = 6  // IPersistFile::Save
	setPath = 20 // IShellLinkW::SetPath
)

func (t *thing) call(place int, args ...uintptr) error {
	all := append([]uintptr{uintptr(unsafe.Pointer(t))}, args...)
	if hr, _, _ := syscall.SyscallN(t.calls[place], all...); int32(hr) < 0 {
		return fmt.Errorf("Windows said no (%#x)", uint32(hr))
	}
	return nil
}

// startMenu puts a link to the launcher into this person's Start menu. One that is there stays as it is.
func startMenu() error {
	home := installHome()
	if home == "" {
		return errors.New("this account has no folder for programs")
	}
	target := launcher(home)
	if info, err := os.Stat(target); err != nil || !info.Mode().IsRegular() {
		return errors.New("the launcher is not there: " + target)
	}
	config, err := os.UserConfigDir()
	if err != nil {
		return err
	}
	menu := filepath.Join(config, "Microsoft", "Windows", "Start Menu", "Programs")
	if info, err := os.Stat(menu); err != nil || !info.IsDir() {
		return errors.New("this account has no Start-menu folder at " + menu)
	}
	at := filepath.Join(menu, "CyberFocus.lnk")
	if _, err := os.Lstat(at); err == nil {
		return nil
	}
	return makeLink(at, target)
}

func makeLink(at, target string) (err error) {
	if target16, err = syscall.UTF16PtrFromString(target); err != nil {
		return err
	}
	if at16, err = syscall.UTF16PtrFromString(at); err != nil {
		return err
	}
	// The shell's things belong to the thread that asked for them.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	const oneThread, inThisProgram = 2, 1 // COINIT_APARTMENTTHREADED, CLSCTX_INPROC_SERVER
	if hr, _, _ := procCoInit.Call(0, oneThread); int32(hr) < 0 {
		return fmt.Errorf("Windows would not start its shell service (%#x)", uint32(hr))
	}
	defer procCoUninit.Call()
	hr, _, _ := procCoCreate.Call(uintptr(unsafe.Pointer(&classLink)), 0, inThisProgram, uintptr(unsafe.Pointer(&sideLink)), uintptr(unsafe.Pointer(&theLink)))
	if int32(hr) < 0 || theLink == nil {
		return fmt.Errorf("Windows gave no link to fill in (%#x)", uint32(hr))
	}
	defer theLink.call(letGo)
	if err := theLink.call(setPath, uintptr(unsafe.Pointer(target16))); err != nil {
		return err
	}
	if err := theLink.call(another, uintptr(unsafe.Pointer(&sidePersist)), uintptr(unsafe.Pointer(&theFile))); err != nil || theFile == nil {
		return errors.New("the link Windows gave cannot be saved")
	}
	defer theFile.call(letGo)
	if err := theFile.call(save6, uintptr(unsafe.Pointer(at16)), 1); err != nil {
		return err
	}
	if _, err := os.Stat(at); err != nil {
		return errors.New("Windows saved no link at " + at)
	}
	return nil
}
