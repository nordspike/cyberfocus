package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestReadsTheMacsAnswers(t *testing.T) {
	info := []byte("\"LSDisplayName\"=\"Brave Browser\"\n\"CFBundleIdentifier\"=\"com.brave.Browser\"\n\"pid\"=792\n")
	if field(info, "LSDisplayName") != "Brave Browser" || field(info, "CFBundleIdentifier") != "com.brave.Browser" || field(info, "pid") != "792" || field(info, "none") != "" {
		t.Errorf("fields: %q %q %q", field(info, "LSDisplayName"), field(info, "CFBundleIdentifier"), field(info, "pid"))
	}
	if d, err := idleFrom([]byte("    | |     \"HIDIdleTime\" = 410338276416\n")); err != nil || d != 410338276416*time.Nanosecond {
		t.Errorf("idle = %v, %v", d, err)
	}
	if _, err := idleFrom([]byte("nothing here")); err == nil {
		t.Error("an answer without the idle time was read")
	}
	list := []byte(` 1) "loginwindow" ASN:0x0-0x4004: 
    bundleID="com.apple.loginwindow"
    bundle path="/System/Library/CoreServices/loginwindow.app"
    pid = 171 type="UIElement" flavor=3 Version="3085.2.2"
 2) "universalaccessd" ASN:0x0-0xa00a: 
    bundleID=[ NULL ] 
    pid = 500 type="BackgroundOnly"
 3) "Spotify" ASN:0x0-0xb00b: 
    bundleID="com.spotify.client"
    pid = 4242 type="Foreground"
`)
	apps := appsFrom(list)
	if len(apps) != 3 || apps[0] != (Front{Name: "loginwindow", ID: "com.apple.loginwindow", Pid: 171}) ||
		apps[1] != (Front{Name: "universalaccessd", Pid: 500}) || apps[2] != (Front{Name: "Spotify", ID: "com.spotify.client", Pid: 4242}) {
		t.Errorf("apps = %+v", apps)
	}
}

// An entry with no name in quotes is still an entry: its number must not land on the app before it, which may be on the list.
func TestAnEntryWithoutANameKeepsItsNumberToItself(t *testing.T) {
	list := []byte(` 1) "Steam" ASN:0x0-0x1001:
    bundleID="com.valvesoftware.steam"
    pid = 501 type="Foreground"
 2) [ NULL ] ASN:0x0-0x1002:
    bundleID=[ NULL ]
    pid = 777 type="BackgroundOnly"
 3) "Notes" ASN:0x0-0x1003:
    bundleID="com.apple.Notes"
    pid = 502 type="Foreground"
`)
	apps := appsFrom(list)
	if len(apps) != 3 || apps[0] != (Front{Name: "Steam", ID: "com.valvesoftware.steam", Pid: 501}) || apps[1] != (Front{Pid: 777}) ||
		apps[2] != (Front{Name: "Notes", ID: "com.apple.Notes", Pid: 502}) {
		t.Errorf("apps = %+v", apps)
	}
	if listsApp([]string{"Steam"}, apps[1].Name, apps[1].ID) {
		t.Error("an entry without a name is on the list")
	}
}

// The real calls, on this Mac: an app is in front or nothing is, the idle time reads, and the list holds this test's own kind.
func TestTheMacAnswers(t *testing.T) {
	sys := newSystem()
	if _, err := sys.Front(); err != nil {
		t.Errorf("the front app: %v", err)
	}
	if idle, err := sys.Idle(); err != nil || idle < 0 {
		t.Errorf("the idle time: %v, %v", idle, err)
	}
	if boot := sys.Boot(); boot <= 0 || boot > time.Now().UnixMilli() {
		t.Errorf("the start of the computer: %d", boot)
	}
	if len(sys.Running()) == 0 {
		t.Error("no running apps were listed")
	}
}

// One stuck helper must not hold the record's lock for long: it is ended, and that look is skipped.
func TestAHelperThatHangsIsGivenUp(t *testing.T) {
	defer func(d time.Duration) { helperWait = d }(helperWait)
	helperWait = 200 * time.Millisecond
	start := time.Now()
	if _, err := output("/bin/sleep", "5"); err == nil {
		t.Error("a helper that hangs gave an answer")
	}
	if took := time.Since(start); took > 2*time.Second {
		t.Errorf("giving up took %v", took)
	}
	if out, err := output("/bin/echo", "here"); err != nil || strings.TrimSpace(string(out)) != "here" {
		t.Errorf("a quick helper: %q, %v", out, err)
	}
}

// The Mac's own picture of the screen is a JPEG file. It pictures the real screen and can make the Mac ask for
// Screen Recording, so it runs only when asked for: DEEP_FOCUS_SHOT=1.
func TestTheMacKeepsAPictureOfTheScreen(t *testing.T) {
	if os.Getenv("DEEP_FOCUS_SHOT") == "" {
		t.Skip("not asked for")
	}
	path := filepath.Join(t.TempDir(), "10-30.jpg")
	if err := (&mac{}).Shot(path); err != nil {
		t.Skip("no picture here:", err)
	}
	got, err := os.ReadFile(path)
	if err != nil || len(got) < 3 || got[0] != 0xFF || got[1] != 0xD8 {
		t.Errorf("not a JPEG: %d bytes, %v", len(got), err)
	}
}
