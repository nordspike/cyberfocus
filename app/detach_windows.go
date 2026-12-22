//go:build windows

package main

import (
	"os/exec"
	"syscall"
)

// detach starts a copy apart from the starter (DETACHED_PROCESS, CREATE_NEW_PROCESS_GROUP). The program has no console
// (it is built as a window program), so nothing needs hiding; and a copy started hidden would have its first window
// hidden with it, which is the dialog that says why it could not start.
func detach(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x00000008 | 0x00000200}
}
