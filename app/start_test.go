package main

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// A copy in the program's own place, and a stand-in for the part of Windows that writes the Start-menu entry.
type startRun struct {
	*testApp
	home  string
	calls int
	err   error
	seen  []byte // what the launcher held when the entry was asked for
}

func startApp(t *testing.T) *startRun {
	t.Helper()
	home := filepath.Join(t.TempDir(), "Deep Focus", "app")
	if err := os.MkdirAll(home, 0o700); err != nil {
		t.Fatal(err)
	}
	s := &startRun{testApp: newTestApp(t, t.TempDir()), home: home}
	s.put(t, "bbbbbbbbbbbb", "the program")
	s.installed = true
	s.menu = func() error {
		s.calls++
		s.seen, _ = os.ReadFile(launcher(home))
		return s.err
	}
	return s
}

// put makes a build the copy that runs.
func (s *startRun) put(t *testing.T, build, content string) {
	t.Helper()
	s.build, s.exe = build, filepath.Join(s.home, copyName+build+".exe")
	if err := os.WriteFile(s.exe, []byte(content), 0o755); err != nil {
		t.Fatal(err)
	}
}

func (s *startRun) said(t *testing.T, part string) bool {
	t.Helper()
	for _, n := range s.system(t).Notes {
		if strings.Contains(n.What, part) {
			return true
		}
	}
	return false
}

func TestAnInstalledCopyPutsItselfInTheStartMenuOnce(t *testing.T) {
	s := startApp(t)
	s.takePlace(s.home, 200)
	// The launcher lies beside the program's own place, not in it, so it hands over the way a download does.
	at := launcher(s.home)
	if filepath.Dir(at) != filepath.Dir(s.home) || filepath.Base(at) != "Deep Focus.exe" {
		t.Fatalf("the launcher is at %q", at)
	}
	if got, _ := os.ReadFile(at); string(got) != "the program" {
		t.Fatalf("the launcher holds %q", got)
	}
	// The entry is asked for when its launcher is there, never before.
	if s.calls != 1 || string(s.seen) != "the program" {
		t.Fatalf("the entry was asked for %d times, with a launcher holding %q", s.calls, s.seen)
	}
	if !s.said(t, "Start menu") {
		t.Error("nothing says that the entry was made")
	}
	// Opened, the launcher goes on as the copy in place: it is the same program, so no second copy is written.
	if to, err := settle(at, s.home, s.build, ".exe"); err != nil || to != s.exe {
		t.Errorf("the launcher goes on as %q (%v), want the copy in place", to, err)
	}
	// Made once. The stand-in keeps nothing, so this is also the entry a person took away: it is not put back.
	s.takePlace(s.home, 200)
	if s.calls != 1 {
		t.Errorf("the entry was asked for %d times in all", s.calls)
	}
	// What the sweep of older copies leaves alone: the launcher, and what was written down about it.
	if _, err := os.Stat(at); err != nil {
		t.Error("the launcher is gone after a second start")
	}
}

// The Start-menu work can take half a minute. The entry at sign-in is put right first: after an update it still
// names the copy that was just removed, and a computer shut down meanwhile would start nothing the next morning.
func TestTheEntryAtSignInIsPutRightBeforeTheStartMenuIsAskedFor(t *testing.T) {
	s := startApp(t)
	list := &fakeLogin{path: filepath.Join(s.home, copyName+"aaaaaaaaaaaa.exe")}
	s.login = list
	started, ask := "", s.menu
	s.menu = func() error {
		started = list.path
		return ask()
	}
	s.takePlace(s.home, 200)
	if started != s.exe {
		t.Errorf("when the Start menu was asked for, sign-in still started %q", started)
	}
}

func TestAnUpdateRenewsTheLauncherAndLeavesTheEntryAlone(t *testing.T) {
	s := startApp(t)
	s.takePlace(s.home, 200)
	s.put(t, "cccccccccccc", "the update, which is longer")
	s.takePlace(s.home, 300)
	if got, _ := os.ReadFile(launcher(s.home)); string(got) != "the update, which is longer" {
		t.Errorf("after an update the launcher holds %q", got)
	}
	if s.calls != 1 {
		t.Errorf("an update asked for the entry again: %d times", s.calls)
	}
	// A launcher an update could not renew is the older program: it hands over to the copy in place.
	os.WriteFile(launcher(s.home), []byte("the program"), 0o755)
	if to := newer(s.home, launcher(s.home), 200); to != s.exe {
		t.Errorf("an older launcher goes on as %q, want %q", to, s.exe)
	}
	s.build = "dddddddddddd" // so the next start renews it
	s.takePlace(s.home, 300)
	if got, _ := os.ReadFile(launcher(s.home)); string(got) != "the update, which is longer" {
		t.Errorf("an older launcher was not renewed: %q", got)
	}
	// A launcher that went missing is put back, so the entry still opens something.
	os.Remove(launcher(s.home))
	s.takePlace(s.home, 300)
	if got, _ := os.ReadFile(launcher(s.home)); string(got) != "the update, which is longer" {
		t.Errorf("a launcher that went missing was not put back: %q", got)
	}
	if s.calls != 1 {
		t.Errorf("putting the launcher back asked for the entry again: %d times", s.calls)
	}
	// Nothing is left half written beside it.
	list, _ := os.ReadDir(filepath.Dir(s.home))
	for _, f := range list {
		if strings.HasSuffix(f.Name(), ".part") {
			t.Errorf("a half-written file is left: %s", f.Name())
		}
	}
}

func TestAnEntryThatCannotBeMadeIsSaidAndTriedAtTheNextStart(t *testing.T) {
	s := startApp(t)
	s.err = errors.New("Windows said no (0x80070005)")
	s.takePlace(s.home, 200)
	if !s.said(t, "Windows said no (0x80070005)") {
		t.Error("the reason is not said")
	}
	if s.said(t, "is in the Start menu") {
		t.Error("an entry that was not made is said to be there")
	}
	// The program goes on as before: the copy is the one in place.
	if cur, _ := inPlace(s.home, "elsewhere"); cur != s.exe {
		t.Errorf("the copy in place is %q", cur)
	}
	s.err = nil
	s.takePlace(s.home, 200)
	if s.calls != 2 || !s.said(t, "is in the Start menu") {
		t.Errorf("at the next start: asked %d times", s.calls)
	}
	s.takePlace(s.home, 200)
	if s.calls != 2 {
		t.Errorf("made, and asked for again: %d times", s.calls)
	}
}

func TestNoEntryPointsAtALauncherThatCouldNotBeWritten(t *testing.T) {
	s := startApp(t)
	// Something else lies where the launcher goes, and it is not ours to remove.
	if err := os.MkdirAll(filepath.Join(launcher(s.home), "kept"), 0o700); err != nil {
		t.Fatal(err)
	}
	s.takePlace(s.home, 200)
	if s.calls != 0 {
		t.Errorf("an entry was asked for with no launcher behind it: %d times", s.calls)
	}
	if !s.said(t, "launcher") {
		t.Error("nothing says that the launcher could not be written")
	}
	if _, err := os.Stat(filepath.Join(launcher(s.home), "kept")); err != nil {
		t.Error("what lay in the launcher's place was removed")
	}
	// Once the place is free, the next start does both.
	os.RemoveAll(launcher(s.home))
	s.takePlace(s.home, 200)
	if s.calls != 1 {
		t.Errorf("with the place free again: asked %d times", s.calls)
	}
}

// A copy outside the program's own place (a Mac, a download, a test's own folder) writes no launcher and asks for no entry.
func TestACopyThatIsNotInPlacePutsNothingInTheStartMenu(t *testing.T) {
	s := startApp(t)
	s.installed = false
	s.takePlace(s.home, 200)
	s.installed, s.menu = true, nil
	s.takePlace(s.home, 200)
	if s.calls != 0 {
		t.Errorf("an entry was asked for %d times", s.calls)
	}
	if _, err := os.Stat(launcher(s.home)); err == nil {
		t.Error("a launcher was written")
	}
	if _, err := os.Stat(filepath.Join(s.home, "start.json")); err == nil {
		t.Error("something was written down about a Start menu there is none of")
	}
}

// What is written down about the entry is read back with care: a file that is damaged means "not made yet".
func TestADamagedNoteAboutTheEntryMeansNotMadeYet(t *testing.T) {
	s := startApp(t)
	os.WriteFile(filepath.Join(s.home, "start.json"), []byte("{not json"), 0o600)
	s.takePlace(s.home, 200)
	if s.calls != 1 {
		t.Errorf("asked %d times", s.calls)
	}
}

// The entry is made by a copy of the program that ends at once. What that copy said in failing is the reason given.
func TestAJobRunApartSaysWhyItFailed(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in for the other program is a shell")
	}
	if err := apart("/bin/sh", "-c", "exit 0"); err != nil {
		t.Errorf("a job that went well: %v", err)
	}
	if err := apart("/bin/sh", "-c", "echo '  Windows said no (0x80070005)' >&2; echo 'and more' >&2; exit 3"); err == nil || err.Error() != "Windows said no (0x80070005)" {
		t.Errorf("a job that said why: %v", err)
	}
	if err := apart("/bin/sh", "-c", "exit 3"); err == nil {
		t.Error("a job that failed without a word counts as done")
	}
	if err := apart(filepath.Join(t.TempDir(), "not-there")); err == nil {
		t.Error("a program that is not there counts as done")
	}
	// A job that has ended is not waited for, whatever it left behind that still holds its output open.
	began := time.Now()
	if err := apart("/bin/sh", "-c", "sleep 8 & echo 'it said why' >&2; exit 3"); err == nil || err.Error() != "it said why" {
		t.Errorf("a job that failed and left something behind: %v", err)
	}
	if err := apart("/bin/sh", "-c", "sleep 8 & exit 0"); err != nil {
		t.Errorf("a job that went well and left something behind: %v", err)
	}
	if took := time.Since(began); took > 5*time.Second {
		t.Errorf("what two jobs left behind was waited for: %v", took)
	}
}
