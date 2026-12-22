//go:build !windows

package main

import (
	"os/exec"
	"syscall"
)

// detach gives the server its own session, so it stays when the starter ends.
func detach(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
}
