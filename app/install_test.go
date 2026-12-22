package main

import (
	"os"
	"path/filepath"
	"testing"
)

// The download is the file a person knows, so it gets double-clicked again after updates have moved on.
// It must open the newer copy, never put the computer back a release.
func TestAnOlderFileHandsOverToTheNewerCopyInItsPlace(t *testing.T) {
	home := t.TempDir()
	self := filepath.Join(t.TempDir(), "DeepFocus.exe")
	if got := newer(home, self, 100); got != "" {
		t.Errorf("nothing written down yet: %q", got)
	}
	cur := filepath.Join(home, "DeepFocus-bbbbbbbbbbbb.exe")
	os.WriteFile(cur, []byte("the newer program"), 0o700)
	markCurrent(home, cur, 200)
	if got := newer(home, self, 100); got != cur {
		t.Errorf("an older file goes on as %q, want %q", got, cur)
	}
	// Built at the same moment or later, this file goes on itself.
	for _, built := range []int64{200, 300} {
		if got := newer(home, self, built); got != "" {
			t.Errorf("built %d: %q", built, got)
		}
	}
	// The copy in its place does not hand over to itself.
	if got := newer(home, cur, 100); got != "" {
		t.Errorf("to itself: %q", got)
	}
	// A name that leads out of the place, or to another program, is not followed.
	for _, text := range []string{`{"file":"..\\..\\evil.exe","built":999}`, `{"file":"../evil.exe","built":999}`, `{"file":"notepad.exe","built":999}`, `not json`} {
		os.WriteFile(filepath.Join(home, "current.json"), []byte(text), 0o600)
		if got := newer(home, self, 100); got != "" {
			t.Errorf("%s: %q", text, got)
		}
	}
	// A copy that is gone is not started: the file that was opened goes on itself.
	markCurrent(home, cur, 200)
	os.Remove(cur)
	if got := newer(home, self, 100); got != "" {
		t.Errorf("gone: %q", got)
	}
}

// An update is a copy that has never run on this computer. Until it has served for a while, the copy before it stays
// the one in place: named as current, on disk, and started at login. So a release that dies at its start strands nobody.
func TestACopyTakesThePlaceOnlyWhenItIsTold(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	home := t.TempDir()
	before := filepath.Join(home, "DeepFocus-aaaaaaaaaaaa.exe")
	after := filepath.Join(home, "DeepFocus-bbbbbbbbbbbb.exe")
	os.WriteFile(before, []byte("the copy before"), 0o755)
	os.WriteFile(after, []byte("the update"), 0o755)
	markCurrent(home, before, 100)
	list := &fakeLogin{path: before}
	ta.exe, ta.installed, ta.login = after, true, list

	// The update, asked which copy to fall back on, is given the one before it, whatever its age.
	if at, built := inPlace(home, after); at != before || built != 100 {
		t.Fatalf("in place before the update settled: %q, built %d", at, built)
	}
	// The copy in place has none to fall back on.
	if at, _ := inPlace(home, before); at != "" {
		t.Errorf("the copy in place falls back on %q", at)
	}

	ta.takePlace(home, 200)
	if at, built := inPlace(home, before); at != after || built != 200 {
		t.Errorf("in place after: %q, built %d", at, built)
	}
	if _, err := os.Stat(before); err == nil {
		t.Error("the copy before it is still on disk")
	}
	if len(list.sets) != 1 || list.sets[0] != after {
		t.Errorf("the entry at login was set to %v", list.sets)
	}
}

// A copy that is not in the program's own place (a Mac, a download that could not settle) names no current copy and removes nothing.
func TestACopyOutsideThePlaceMarksAndSweepsNothing(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	home := t.TempDir()
	other := filepath.Join(home, "DeepFocus-aaaaaaaaaaaa.exe")
	os.WriteFile(other, []byte("a copy"), 0o755)
	ta.exe, ta.installed, ta.login = filepath.Join(t.TempDir(), "DeepFocus.exe"), false, &fakeLogin{}
	ta.takePlace(home, 200)
	if _, err := os.Stat(filepath.Join(home, "current.json")); err == nil {
		t.Error("a current copy was named")
	}
	if _, err := os.Stat(other); err != nil {
		t.Error("a copy was removed")
	}
}
