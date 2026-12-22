//go:build windows

package main

import (
	"os/exec"
	"testing"
)

func TestAStartedCopyIsApartAndNotToldToHideItsWindows(t *testing.T) {
	cmd := exec.Command("x")
	detach(cmd)
	if a := cmd.SysProcAttr; a == nil || a.HideWindow || a.CreationFlags&0x8 == 0 {
		t.Errorf("started with %+v", a)
	}
}
