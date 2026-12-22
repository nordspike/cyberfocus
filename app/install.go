package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// The program's own place (Windows). Started from a download, it copies itself there under a name made from what is
// in the file, and runs from there: the download can be deleted, and an update is one more file beside it.

const copyName = "DeepFocus-"

// settle gives the path of this program's copy in its own place, making the copy when it is not there.
func settle(self, home, build, ext string) (string, error) {
	if samePath(filepath.Dir(self), home) {
		return self, nil
	}
	at := filepath.Join(home, copyName+build+ext)
	mine, err := os.Stat(self)
	if err != nil {
		return "", err
	}
	// The same content has the same name. A copy that is there may be running, so it is never written over.
	if there, err := os.Stat(at); err == nil && there.Size() == mine.Size() {
		return at, nil
	}
	if err := os.MkdirAll(home, 0o700); err != nil {
		return "", err
	}
	if err := copyTo(self, at); err != nil {
		return "", err
	}
	return at, nil
}

// The copy that serves writes down its name and when it was built. A file built before it and started later
// (the download, double-clicked again) hands over to it, so a computer never goes back a release.
type current struct {
	File  string `json:"file"`
	Built int64  `json:"built"`
}

func markCurrent(home, exe string, built int64) {
	b, _ := json.Marshal(current{File: filepath.Base(exe), Built: built})
	os.WriteFile(filepath.Join(home, "current.json"), b, 0o600)
}

// inPlace is the copy named as current in the program's own place, and when it was built; "" when none is named,
// when the name is not a copy of this program there, or when it is this very file.
func inPlace(home, self string) (string, int64) {
	var c current
	b, err := os.ReadFile(filepath.Join(home, "current.json"))
	if err != nil || json.Unmarshal(b, &c) != nil {
		return "", 0
	}
	// Only a copy of this program, in this place.
	if c.File != filepath.Base(c.File) || !strings.HasPrefix(c.File, copyName) {
		return "", 0
	}
	at := filepath.Join(home, c.File)
	if _, err := os.Stat(at); err != nil || samePath(at, self) {
		return "", 0
	}
	return at, c.Built
}

// newer is the copy in the program's own place that was built after this file, or "" when this file is to go on itself.
func newer(home, self string, built int64) string {
	if at, theirs := inPlace(home, self); theirs > built {
		return at
	}
	return ""
}

// settleIn is how long a copy serves before it takes the place. An update is a file that has never run on this
// computer: one that dies at its start must leave the copy before it named, on disk and started at login.
const settleIn = 30 * time.Second

// takePlace makes the copy that runs the one in place: named as current, the older copies gone, started at login,
// and found in the Start menu (start.go).
func (a *App) takePlace(home string, built int64) {
	if a.installed {
		markCurrent(home, a.exe, built)
		sweep(home, a.exe, ".exe")
	}
	a.settleLogin(a.installed)
	// Last, because it can take half a minute: until here the entry at login named a copy the sweep has removed.
	if a.installed {
		a.keepStart(home)
	}
}

// sweep takes away the copies an update left behind, and halves of downloads.
// A copy that still runs cannot be removed on Windows; it goes at the next start.
func sweep(home, keep, ext string) {
	list, _ := os.ReadDir(home)
	for _, f := range list {
		name := f.Name()
		path := filepath.Join(home, name)
		if !strings.HasPrefix(name, copyName) || samePath(path, keep) {
			continue
		}
		if strings.HasSuffix(name, ext) || strings.HasSuffix(name, ".part") {
			os.Remove(path)
		}
	}
}
