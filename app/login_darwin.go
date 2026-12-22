package main

import (
	"errors"
	"html"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

// The Mac starts what its LaunchAgents folder names, at the next sign-in. One small file, written whole and removed whole.

type macLogin struct{ file string }

func newLogin() Login {
	home, err := os.UserHomeDir()
	if err != nil {
		return nil
	}
	return &macLogin{filepath.Join(home, "Library", "LaunchAgents", "local.deepfocus.plist")}
}

const agentOpen, agentClose = "<key>ProgramArguments</key><array><string>", "</string></array>"

// AbandonProcessGroup: the starter ends at once and the server it started stays.
func agentPlist(path string) []byte {
	return []byte(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.deepfocus</string>
  ` + agentOpen + html.EscapeString(path) + agentClose + `
  <key>RunAtLoad</key><true/>
  <key>AbandonProcessGroup</key><true/>
</dict>
</plist>
`)
}

func (m *macLogin) Path() (string, error) {
	b, err := os.ReadFile(m.file)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", err
	}
	_, rest, ok := strings.Cut(string(b), agentOpen)
	path, _, closed := strings.Cut(rest, agentClose)
	if !ok || !closed {
		return "", errors.New("the login item is not one Deep Focus wrote")
	}
	return html.UnescapeString(path), nil
}

func (m *macLogin) Set(path string) error {
	if path == "" {
		if err := os.Remove(m.file); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(m.file), 0o755); err != nil {
		return err
	}
	tmp := m.file + ".new"
	if err := os.WriteFile(tmp, agentPlist(path), 0o644); err != nil {
		return err
	}
	return os.Rename(tmp, m.file)
}

// The Mac keeps the app where it was put: there is no place of its own to copy it to.
func installHome() string { return "" }
