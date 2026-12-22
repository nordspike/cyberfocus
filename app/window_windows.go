package main

import (
	"os"
	"os/exec"
	"syscall"
	"unsafe"
)

// From Windows' own folder, never from beside the program.
var procAssoc = syscall.NewLazyDLL(systemFile("shlwapi.dll")).NewProc("AssocQueryStringW")

// linkProgram asks Windows which program opens a web link for this person: "" when it does not say.
func linkProgram() string {
	if procAssoc.Find() != nil {
		return ""
	}
	link, err := syscall.UTF16PtrFromString("http")
	if err != nil {
		return ""
	}
	buf := make([]uint16, 1024)
	size := uint32(len(buf))
	// ASSOCF_IS_PROTOCOL (0x1000): "http" is a protocol, mapped by this person's own defaults.
	// ASSOCSTR_EXECUTABLE (2): the program's file. S_OK is 0; anything else is no answer.
	ret, _, _ := procAssoc.Call(0x1000, 2, uintptr(unsafe.Pointer(link)), 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&size)))
	if ret != 0 {
		return ""
	}
	return syscall.UTF16ToString(buf)
}

// ownWindow asks for the panel in a window of its own (windowBy), and says whether a program was started for it.
// Whether the window shows the page is the caller's to see (show).
func ownWindow(url, dir string) bool {
	exe, args := windowBy(url, dir, edge(os.Getenv), linkProgram())
	if exe == "" {
		return false
	}
	cmd := exec.Command(exe, args...)
	if cmd.Start() != nil {
		return false
	}
	cmd.Process.Release()
	return true
}
