package main

import (
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// The Start-menu entry (Windows). It is two things: a launcher, which is a copy of the program that stays under one
// name beside the program's own place, and a link to it in the person's Start menu. Opened, the launcher does what a
// download does: it hands over to the copy in place (main.go). So the link never has to change when an update comes.

const launcherName = "CYBERFOCUS.exe"

func launcher(home string) string { return filepath.Join(filepath.Dir(home), launcherName) }

// What is written down about the entry, in the program's own place.
type startState struct {
	Build string `json:"build"`           // the build the launcher is a copy of
	Made  bool   `json:"made"`            // the entry was made once: one the person took away is not put back
	Error string `json:"error,omitempty"` // why it could not be made, the last time
}

// copyTo writes a copy of a file under a name, whole or not at all: beside it first, then in its place.
func copyTo(from, at string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	part := at + ".part"
	out, err := os.OpenFile(part, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o755)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Rename(part, at)
	}
	if err != nil {
		os.Remove(part)
	}
	return err
}

// keepStart is run by the copy that took the place. It renews the launcher when the build changed or the launcher is
// gone, and asks for the entry until it was made once. Whatever fails here is said in the overview and tried again
// at the next start; the program goes on either way.
func (a *App) keepStart(home string) {
	if a.menu == nil {
		return
	}
	file := filepath.Join(home, "start.json")
	var st startState
	load(file, &st)
	was := st
	at := launcher(home)
	if _, err := os.Stat(at); st.Build != a.build || err != nil {
		if err := copyTo(a.exe, at); err != nil {
			a.note("The Start-menu launcher could not be written: " + err.Error())
		} else {
			st.Build = a.build
		}
	}
	// No entry without a launcher behind it.
	if info, err := os.Stat(at); !st.Made && err == nil && info.Mode().IsRegular() {
		if err := a.menu(); err != nil {
			st.Error = err.Error()
			a.note("The Start-menu entry could not be made: " + st.Error)
		} else {
			st.Made, st.Error = true, ""
			a.note("CYBERFOCUS is in the Start menu.")
		}
	}
	if st != was {
		save(file, st)
	}
}

// apart runs a program for one small job and waits for its end, half a minute at most. What it said in failing is
// the error. Once it has ended it is not waited for, whatever it left behind that still holds its output open.
func apart(exe string, args ...string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, exe, args...)
	cmd.WaitDelay = time.Second
	out, err := cmd.CombinedOutput()
	if err == nil || errors.Is(err, exec.ErrWaitDelay) {
		return nil
	}
	if line, _, _ := strings.Cut(strings.TrimSpace(string(out)), "\n"); line != "" {
		return errors.New(strings.TrimSpace(line))
	}
	return err
}
