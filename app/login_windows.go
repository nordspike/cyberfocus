package main

import (
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

// Windows starts what the Run key of the signed-in person names. Three calls: read, write, take off.

var (
	advapi32   = syscall.NewLazyDLL("advapi32.dll")
	procRegGet = advapi32.NewProc("RegGetValueW")
	procRegSet = advapi32.NewProc("RegSetKeyValueW")
	procRegDel = advapi32.NewProc("RegDeleteKeyValueW")
)

const (
	hkeyCurrentUser = uintptr(0x80000001)
	runKey          = `Software\Microsoft\Windows\CurrentVersion\Run`
	runName         = "CYBERFOCUS"
	notFound        = 2 // ERROR_FILE_NOT_FOUND
)

type winLogin struct{}

func newLogin() Login { return winLogin{} }

func runNames() (key, name *uint16) {
	key, _ = syscall.UTF16PtrFromString(runKey)
	name, _ = syscall.UTF16PtrFromString(runName)
	return key, name
}

func (winLogin) Path() (string, error) {
	if err := procRegGet.Find(); err != nil {
		return "", err
	}
	key, name := runNames()
	buf := make([]uint16, 2048)
	size := uint32(len(buf) * 2)
	// RRF_RT_REG_SZ: a text value only.
	ret, _, _ := procRegGet.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(name)), 0x2, 0,
		uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if ret == notFound {
		return "", nil
	}
	if ret != 0 {
		return "", syscall.Errno(ret)
	}
	return runPath(syscall.UTF16ToString(buf)), nil
}

func (winLogin) Set(path string) error {
	key, name := runNames()
	if path == "" {
		if err := procRegDel.Find(); err != nil {
			return err
		}
		if ret, _, _ := procRegDel.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(name))); ret != 0 && ret != notFound {
			return syscall.Errno(ret)
		}
		return nil
	}
	if err := procRegSet.Find(); err != nil {
		return err
	}
	data, err := syscall.UTF16FromString(runLine(path))
	if err != nil {
		return err
	}
	// REG_SZ, its size in bytes with the closing zero.
	if ret, _, _ := procRegSet.Call(hkeyCurrentUser, uintptr(unsafe.Pointer(key)), uintptr(unsafe.Pointer(name)), 1,
		uintptr(unsafe.Pointer(&data[0])), uintptr(len(data)*2)); ret != 0 {
		return syscall.Errno(ret)
	}
	return nil
}

// installHome is the program's own place on Windows: a download is copied there, and updates land there.
func installHome() string {
	local := os.Getenv("LOCALAPPDATA")
	if local == "" {
		return ""
	}
	return filepath.Join(local, "Deep Focus", "app")
}
