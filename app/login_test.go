package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// The system's list of what starts at sign-in, stood in for.
type fakeLogin struct {
	path string
	err  error
	sets []string
}

func (f *fakeLogin) Path() (string, error) { return f.path, f.err }
func (f *fakeLogin) Set(path string) error {
	if f.err != nil {
		return f.err
	}
	f.sets = append(f.sets, path)
	f.path = path
	return nil
}

func loginApp(t *testing.T) (*testApp, *fakeLogin) {
	t.Helper()
	ta := newTestApp(t, t.TempDir())
	fl := &fakeLogin{}
	ta.login, ta.exe = fl, "/Apps/CYBERFOCUS/deepfocus"
	return ta, fl
}

func (ta *testApp) system(t *testing.T) sysOut {
	t.Helper()
	w := ta.call("GET", "/api/system", "", nil)
	if w.Code != 200 {
		t.Fatalf("GET /api/system = %d: %s", w.Code, w.Body)
	}
	var out sysOut
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func TestStartAtLoginIsSwitchedFromThePanel(t *testing.T) {
	ta, fl := loginApp(t)
	if s := ta.system(t).Login; !s.Can || s.On {
		t.Fatalf("before = %+v", s)
	}
	if w := ta.call("POST", "/api/login", `{"on":true}`, nil); w.Code != 200 {
		t.Fatalf("on = %d: %s", w.Code, w.Body)
	}
	if fl.path != ta.exe {
		t.Errorf("it starts %q, not the copy that runs", fl.path)
	}
	if s := ta.system(t).Login; !s.On || !s.Here || s.Path != ta.exe {
		t.Errorf("after on = %+v", s)
	}
	if w := ta.call("POST", "/api/login", `{"on":false}`, nil); w.Code != 200 {
		t.Fatalf("off = %d: %s", w.Code, w.Body)
	}
	if fl.path != "" || ta.system(t).Login.On {
		t.Errorf("it still starts %q", fl.path)
	}
}

func TestAnInstalledCopyStartsAtLoginUntilItIsSwitchedOff(t *testing.T) {
	ta, fl := loginApp(t)
	ta.settleLogin(true)
	if fl.path != ta.exe {
		t.Fatalf("an installed copy did not put itself on the list: %q", fl.path)
	}
	ta.call("POST", "/api/login", `{"on":false}`, nil)
	ta.settleLogin(true)
	if fl.path != "" {
		t.Errorf("switched off, the next start put it back: %q", fl.path)
	}
	ta.call("POST", "/api/login", `{"on":true}`, nil)
	fl.path = ""
	ta.settleLogin(true)
	if fl.path != ta.exe {
		t.Errorf("switched on again, a start did not restore it: %q", fl.path)
	}
}

func TestACopyThatIsNotInstalledLeavesTheListAlone(t *testing.T) {
	ta, fl := loginApp(t)
	ta.settleLogin(false)
	if len(fl.sets) != 0 {
		t.Errorf("it wrote %q", fl.sets)
	}
}

func TestStartAtLoginFollowsTheCopyThatRuns(t *testing.T) {
	ta, fl := loginApp(t)
	fl.path = "/old/place/deepfocus"
	if s := ta.system(t).Login; !s.On || s.Here {
		t.Errorf("an entry for another copy = %+v", s)
	}
	ta.settleLogin(false)
	if fl.path != ta.exe {
		t.Errorf("after an update it still starts %q", fl.path)
	}
}

func TestAListThatCannotBeWrittenSaysWhy(t *testing.T) {
	ta, fl := loginApp(t)
	fl.err = errors.New("access is denied")
	w := ta.call("POST", "/api/login", `{"on":true}`, nil)
	if w.Code != 500 || !json.Valid(w.Body.Bytes()) || !contains(w.Body.String(), "access is denied") {
		t.Errorf("= %d: %s", w.Code, w.Body)
	}
	if s := ta.system(t).Login; s.Error == "" {
		t.Errorf("the overview is silent about it: %+v", s)
	}
	ta.settleLogin(true)
	if n := ta.system(t).Notes; len(n) == 0 || !contains(n[len(n)-1].What, "access is denied") {
		t.Errorf("notes = %+v", n)
	}
}

func TestWithoutAListThereIsNothingToSwitch(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	if s := ta.system(t).Login; s.Can {
		t.Errorf("= %+v", s)
	}
	if w := ta.call("POST", "/api/login", `{"on":true}`, nil); w.Code != 409 {
		t.Errorf("= %d: %s", w.Code, w.Body)
	}
}

func TestTheRunLineIsQuotedAndReadBack(t *testing.T) {
	for _, p := range []string{`C:\Users\Alex Tamm\AppData\Local\CYBERFOCUS\app\DeepFocus-0a1b2c3d4e5f.exe`, `C:\x.exe`} {
		if got := runPath(runLine(p)); got != p {
			t.Errorf("runPath(runLine(%q)) = %q", p, got)
		}
	}
	if got := runPath(`"C:\a b\x.exe" -quiet`); got != `C:\a b\x.exe` {
		t.Errorf("with an argument = %q", got)
	}
	if got := runPath(`C:\x.exe`); got != `C:\x.exe` {
		t.Errorf("without quotes = %q", got)
	}
}

func TestSettleCopiesTheProgramToItsOwnPlace(t *testing.T) {
	dir := t.TempDir()
	self, home := filepath.Join(dir, "Downloads", "DeepFocus.exe"), filepath.Join(dir, "Local", "CYBERFOCUS", "app")
	os.MkdirAll(filepath.Dir(self), 0o700)
	os.WriteFile(self, []byte("the program"), 0o700)
	at, err := settle(self, home, "0a1b2c3d4e5f", ".exe")
	if err != nil || at != filepath.Join(home, "DeepFocus-0a1b2c3d4e5f.exe") {
		t.Fatalf("settle = %q, %v", at, err)
	}
	if b, _ := os.ReadFile(at); string(b) != "the program" {
		t.Errorf("the copy holds %q", b)
	}
	if left, _ := filepath.Glob(filepath.Join(home, "*.part")); len(left) != 0 {
		t.Errorf("left behind: %v", left)
	}
	// From its own place it stays where it is.
	if again, err := settle(at, home, "0a1b2c3d4e5f", ".exe"); err != nil || again != at {
		t.Errorf("at home: %q, %v", again, err)
	}
	// A second start from Downloads uses the copy that is there, and does not write over a running file.
	os.Chmod(at, 0o500)
	if again, err := settle(self, home, "0a1b2c3d4e5f", ".exe"); err != nil || again != at {
		t.Errorf("already there: %q, %v", again, err)
	}
}

func TestSweepRemovesOlderCopiesOnly(t *testing.T) {
	home := t.TempDir()
	keep := filepath.Join(home, "DeepFocus-new.exe")
	for _, f := range []string{"DeepFocus-new.exe", "DeepFocus-old.exe", "DeepFocus-half.exe.part", "notes.txt"} {
		os.WriteFile(filepath.Join(home, f), []byte("x"), 0o600)
	}
	sweep(home, keep, ".exe")
	left, _ := os.ReadDir(home)
	var names []string
	for _, f := range left {
		names = append(names, f.Name())
	}
	if len(names) != 2 || names[0] != "DeepFocus-new.exe" || names[1] != "notes.txt" {
		t.Errorf("left = %v", names)
	}
}
