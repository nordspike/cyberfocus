package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

func TestTheMacsLoginItemIsWrittenReadAndTakenOff(t *testing.T) {
	file := filepath.Join(t.TempDir(), "Library", "LaunchAgents", "local.deepfocus.plist")
	m := &macLogin{file}
	if p, err := m.Path(); p != "" || err != nil {
		t.Fatalf("before = %q, %v", p, err)
	}
	// A path with the signs a property list gives a meaning to.
	path := `/Users/me/Apps & "tools" <new>/CYBERFOCUS.app/Contents/MacOS/deepfocus`
	if err := m.Set(path); err != nil {
		t.Fatal(err)
	}
	if p, err := m.Path(); p != path || err != nil {
		t.Errorf("read back = %q, %v", p, err)
	}
	// The Mac's own reader takes the file.
	if out, err := exec.Command("plutil", "-lint", file).CombinedOutput(); err != nil {
		t.Errorf("plutil: %s", out)
	}
	if out, err := exec.Command("plutil", "-extract", "ProgramArguments.0", "raw", file).Output(); err != nil || string(out) != path+"\n" {
		t.Errorf("the Mac reads %q, %v", out, err)
	}
	if err := m.Set(""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(file); !os.IsNotExist(err) {
		t.Errorf("switched off, the file is still there: %v", err)
	}
	if err := m.Set(""); err != nil {
		t.Errorf("taking off what is not there = %v", err)
	}
}

func TestOnlyAppsWithWindowsAreListedAsOpen(t *testing.T) {
	list := []byte(` 1) "loginwindow" ASN:0x0-0x4004:
    bundleID="com.apple.loginwindow"
    pid = 171 type="UIElement" flavor=3 Version="3085.2.2"
 2) "universalaccessd" ASN:0x0-0xa00a:
    bundleID=[ NULL ]
    pid = 500 type="BackgroundOnly"
 3) "Spotify" ASN:0x0-0xb00b:
    bundleID="com.spotify.client"
    pid = 4242 type="Foreground"
`)
	open := foreFrom(list)
	if len(open) != 1 || open[0] != (Front{Name: "Spotify", ID: "com.spotify.client", Pid: 4242}) {
		t.Errorf("open = %+v", open)
	}
}
