package main

import (
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"
)

// Every test reads the clock in one zone, so the days and the change of summer time are the same on any computer.
func TestMain(m *testing.M) {
	loc, err := time.LoadLocation("Europe/Tallinn")
	if err != nil {
		panic(err)
	}
	time.Local = loc
	os.Exit(m.Run())
}

type fakeSys struct {
	mu      sync.Mutex
	forced  []int // the programs made to end
	quits   []int // the programs that end when asked
	front   Front
	idle    time.Duration
	boot    int64
	awake   int64
	running []Front
	closed  []int
	wins    []Front
	err     error    // what a look at the front app fails with
	shots   []string // the files a picture of the screen was asked into
	noShot  error    // what a picture fails with
}

// Shot stands in for a picture of the screen: a small file where one was asked for.
func (f *fakeSys) Shot(path string) error {
	if f.noShot != nil {
		return f.noShot
	}
	f.shots = append(f.shots, path)
	return os.WriteFile(path, []byte("a picture"), 0o600)
}

func (f *fakeSys) Windows() ([]Front, error)    { return f.wins, nil }
func (f *fakeSys) Front() (Front, error)        { return f.front, f.err }
func (f *fakeSys) Idle() (time.Duration, error) { return f.idle, nil }
func (f *fakeSys) Boot() int64                  { return f.boot }
func (f *fakeSys) Awake() int64                 { return f.awake }
func (f *fakeSys) Running() []Front {
	f.mu.Lock()
	defer f.mu.Unlock()
	return slices.Clone(f.running)
}

func (f *fakeSys) Close(pid int) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.closed = append(f.closed, pid)
	if slices.Contains(f.quits, pid) {
		f.running = slices.DeleteFunc(slices.Clone(f.running), func(p Front) bool { return p.Pid == pid })
	}
	return nil
}

func (f *fakeSys) Force(pid int) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.forced = append(f.forced, pid)
	return nil
}

const day = "2026-12-08"

func clock(d, hms string) time.Time {
	tm, err := time.ParseInLocation("2006-01-02 15:04:05", d+" "+hms, time.Local)
	if err != nil {
		panic(err)
	}
	return tm
}

func ms(d, hms string) int64 { return clock(d, hms).UnixMilli() }

// recOn gives a recorder that was switched on at 09:00, with Cursor in front.
func recOn(t *testing.T) (*Recorder, *fakeSys, string) {
	t.Helper()
	dir := t.TempDir()
	r, err := newRecorder(dir, "b1")
	if err != nil {
		t.Fatal(err)
	}
	sys := &fakeSys{front: Front{Name: "Cursor", ID: "com.todesktop.cursor", Pid: 10}, boot: ms(day, "07:00:00")}
	r.Switch(clock(day, "09:00:00"), true, sys)
	return r, sys, dir
}

func fileLines(t *testing.T, dir, d string) []line {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(dir, d+".jsonl"))
	if err != nil {
		t.Fatal(err)
	}
	return parseLines(b)
}

func kinds(ls []line) string {
	var ks []string
	for _, l := range ls {
		ks = append(ks, l.K)
	}
	return strings.Join(ks, " ")
}

func TestOffUntilSwitchedOn(t *testing.T) {
	dir := t.TempDir()
	r, err := newRecorder(dir, "b1")
	if err != nil {
		t.Fatal(err)
	}
	sys := &fakeSys{front: Front{Name: "Cursor"}}
	r.Look(clock(day, "09:00:00"), sys)
	r.Tab(clock(day, "09:00:01"), "Brave", Tab{Host: "example.com"})
	if files, _ := filepath.Glob(filepath.Join(dir, "*.jsonl")); len(files) != 0 {
		t.Fatalf("lines were written with the record off: %v", files)
	}
	if r.Status().On {
		t.Error("a new record says it is on")
	}
}

func TestSwitchOnThenTheAppThenBeats(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "09:00:05"), sys)
	r.Look(clock(day, "09:00:10"), sys)
	r.Look(clock(day, "09:01:00"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app beat" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[0].On == nil || !*ls[0].On {
		t.Error("the set line does not say on")
	}
	if ls[1].V != 1 || ls[1].Build != "b1" || ls[1].Boot != ms(day, "07:00:00") || ls[1].TZ == nil || *ls[1].TZ != 120 {
		t.Errorf("start = %+v", ls[1])
	}
	if ls[2].App != "Cursor" || ls[2].ID != "com.todesktop.cursor" {
		t.Errorf("app = %+v", ls[2])
	}
	for i := 1; i < len(ls); i++ {
		if ls[i].N <= ls[i-1].N {
			t.Fatalf("the running number does not rise: %d then %d", ls[i-1].N, ls[i].N)
		}
	}
}

func TestIdleIsDatedBackToTheLastInput(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "09:00:05"), sys)
	sys.idle = 3*time.Minute + 2*time.Second
	r.Look(clock(day, "09:10:00"), sys)
	r.Look(clock(day, "09:10:05"), sys)
	sys.idle = time.Second
	r.Look(clock(day, "09:12:00"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app beat idle beat back" {
		t.Fatalf("kinds = %q", got)
	}
	if want := ms(day, "09:06:58"); ls[4].Since != want {
		t.Errorf("idle since %d, want %d", ls[4].Since, want)
	}
}

func TestAChangedAppOrTitleIsALine(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "09:00:05"), sys)
	sys.front = Front{Name: "Notes", ID: "com.apple.Notes", Title: "Offer"}
	r.Look(clock(day, "09:00:10"), sys)
	sys.front.Title = "Offer v2"
	r.Look(clock(day, "09:00:15"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app app app" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[4].App != "Notes" || ls[4].Title != "Offer v2" {
		t.Errorf("last app = %+v", ls[4])
	}
}

// A browser's window title is a page's title. It comes from the extension or not at all, so a private window stays private.
func TestABrowsersWindowTitleIsNeverTakenFromTheSystem(t *testing.T) {
	r, sys, dir := recOn(t)
	sys.front = Front{Name: "chrome", ID: "chrome.exe", Title: "Something private - Google Chrome"}
	r.Look(clock(day, "09:00:05"), sys)
	ls := fileLines(t, dir, day)
	var last line
	for _, l := range ls {
		if l.K == "app" {
			last = l
		}
	}
	if last.App != "chrome" || last.Title != "" {
		t.Errorf("the browser's line = %+v", last)
	}
}

// Windows names a program by its file.
func TestAProgramIsNamedByItsFile(t *testing.T) {
	f := named(`C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe`, 5)
	if f != (Front{Name: "brave", ID: "brave.exe", Pid: 5}) || browserKey(f.ID, f.Name) != "Brave" {
		t.Errorf("brave = %+v, %q", f, browserKey(f.ID, f.Name))
	}
	if f := named("MSEDGE.EXE", 6); f.Name != "MSEDGE" || f.ID != "msedge.exe" || browserKey(f.ID, f.Name) != "Edge" {
		t.Errorf("edge = %+v", f)
	}
	if f := named("steam.exe", 7); !listsApp([]string{"Steam"}, f.Name, f.ID) || listsApp([]string{"Steam"}, "steamwebhelper", "steamwebhelper.exe") {
		t.Errorf("the list and steam = %+v", f)
	}
	if f := named("System", 4); f.Name != "System" || f.ID != "system" {
		t.Errorf("a file with no ending = %+v", f)
	}
}

func TestPausedTimeHoldsNothingButBeats(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "09:00:05"), sys)
	r.Pause(clock(day, "09:00:10"), 15)
	sys.front = Front{Name: "Bank", ID: "ee.bank"}
	r.Look(clock(day, "09:05:00"), sys)
	r.Tab(clock(day, "09:05:01"), "Brave", Tab{Host: "bank.example"})
	if until := r.Status().Paused; until != ms(day, "09:15:10") {
		t.Errorf("paused until %d", until)
	}
	sys.front = Front{Name: "Cursor", ID: "com.todesktop.cursor"}
	r.Look(clock(day, "09:15:10"), sys)
	sys.front = Front{Name: "Notes", ID: "com.apple.Notes"}
	r.Look(clock(day, "09:15:15"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app pause beat resume beat app" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[3].Min != 15 || ls[3].Why != "person" {
		t.Errorf("pause = %+v", ls[3])
	}
	for _, l := range ls {
		if l.App == "Bank" || l.Host == "bank.example" {
			t.Fatalf("something from the pause was written: %+v", l)
		}
	}
}

func TestATabLineNeverHoldsWhatFollowsTheQuestionMark(t *testing.T) {
	r, _, dir := recOn(t)
	r.Tab(clock(day, "09:00:05"), "Brave", Tab{Host: "Mail.Google.com", Path: "/mail/u/0/?token=abc#inbox", Title: "Inbox"})
	r.Tab(clock(day, "09:00:06"), "Brave", Tab{Host: "mail.google.com", Path: "/mail/u/0/", Title: "Inbox"})
	r.Tab(clock(day, "09:00:07"), "Brave", Tab{Host: "www.claude.ai", Path: "/chat/1", Title: "Chat"})
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start tab tab" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[2].Host != "mail.google.com" || ls[2].Path != "/mail/u/0/" || ls[2].Title != "Inbox" || ls[2].Browser != "Brave" {
		t.Errorf("tab = %+v", ls[2])
	}
	if ls[3].Host != "claude.ai" {
		t.Errorf("host = %q", ls[3].Host)
	}
	b, _ := os.ReadFile(filepath.Join(dir, day+".jsonl"))
	if strings.Contains(string(b), "token") || strings.Contains(string(b), "inbox") {
		t.Error("the file holds text from after the question mark")
	}
}

// A tab that is loading, or a page with no title of its own, shows its address where the title goes, question mark and all.
func TestATitleThatIsTheAddressIsNotKept(t *testing.T) {
	r, _, dir := recOn(t)
	for i, c := range []struct{ host, title string }{
		{"closed.example", "closed.example/some/page?secret=1"},
		{"www.closed.example", "https://www.closed.example/some/page?secret=2"},
		{"xn--mller-kva.example", "müller.example/pfad?secret=3"}, // shown in its own letters, sent in another spelling
		{"localhost", "localhost:3000/x?secret=4"},
		{"localhost", "localhost/x?secret=5"},
		{"closed.example", "closed.example/a path with spaces?secret=6"},
		{"closed.example", "Closed.Example/#secret=7"},
		{"localhost", "LocalHost/x?secret=8"},
	} {
		r.Tab(clock(day, fmt.Sprintf("09:00:%02d", 5+i)), "Brave", Tab{Host: c.host, Path: fmt.Sprintf("/p%d", i), Title: c.title})
	}
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start tab tab tab tab tab tab tab tab" {
		t.Fatalf("kinds = %q", got)
	}
	for _, l := range ls[2:] {
		if l.Title != "" || l.Host == "" || l.Path == "" {
			t.Errorf("an address was kept as a title, or the site was lost: %+v", l)
		}
	}
	b, _ := os.ReadFile(filepath.Join(dir, day+".jsonl"))
	if strings.Contains(string(b), "secret") {
		t.Error("the file holds text from after the question mark")
	}
}

func TestATitleOfThePagesOwnIsKeptWhateverItsSigns(t *testing.T) {
	r, _, dir := recOn(t)
	titles := []string{"What is this? A/B tests - Wikipedia", "nordspike/app: the client app", "closed.example", "/r/golang", "Q3 plan #2"}
	for i, title := range titles {
		r.Tab(clock(day, fmt.Sprintf("09:00:%02d", 5+i)), "Brave", Tab{Host: "closed.example", Path: "/p", Title: title})
	}
	ls := fileLines(t, dir, day)
	if len(ls) != 2+len(titles) {
		t.Fatalf("kinds = %q", kinds(ls))
	}
	for i, title := range titles {
		if ls[2+i].Title != title {
			t.Errorf("title = %q, want %q", ls[2+i].Title, title)
		}
	}
}

// A browser the record does not know by name keeps its window's title (Windows): an address in it is not a title either.
func TestAWindowTitleThatIsAnAddressIsNotKept(t *testing.T) {
	r, sys, dir := recOn(t)
	sys.front = Front{Name: "Otter", ID: "otter.exe", Title: "closed.example/some/page?secret=1 - Otter"}
	r.Look(clock(day, "09:00:10"), sys)
	sys.front = Front{Name: "Notes", ID: "notes.exe", Title: "Plan v1.2 / draft"}
	r.Look(clock(day, "09:00:15"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app app" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[2].App != "Otter" || ls[2].Title != "" {
		t.Errorf("an address was kept as a window's title: %+v", ls[2])
	}
	if ls[3].Title != "Plan v1.2 / draft" {
		t.Errorf("a window's own title was lost: %+v", ls[3])
	}
	b, _ := os.ReadFile(filepath.Join(dir, day+".jsonl"))
	if strings.Contains(string(b), "secret") {
		t.Error("the file holds text from after the question mark")
	}
}

// Two profiles of one browser each run the extension. The one whose windows are not in front says so every half minute:
// that says nothing about the profile that is.
func TestAnotherProfileSeeingNoWindowDoesNotBlankTheSite(t *testing.T) {
	r, sys, dir := recOn(t)
	sys.front = Front{Name: "Brave Browser", ID: "com.brave.Browser"}
	r.Tab(clock(day, "09:00:01"), "Brave", Tab{Host: "claude.ai", Path: "/", Win: 7})
	r.Look(clock(day, "09:00:05"), sys)
	r.Away(clock(day, "09:00:10"), "Brave", []int{31, 32}) // the other profile's windows
	r.Look(clock(day, "09:00:20"), sys)
	r.Away(clock(day, "09:00:40"), "Brave", []int{})
	r.Look(clock(day, "09:00:50"), sys)
	if got := kinds(fileLines(t, dir, day)); got != "set start tab app" {
		t.Fatalf("another profile blanked the site: kinds = %q", got)
	}
	// The profile that has the tab's window sees no window in front: a private window has the focus.
	r.Away(clock(day, "09:01:00"), "Brave", []int{7, 8})
	r.Look(clock(day, "09:01:10"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start tab app beat tab" || ls[5].Host != "" {
		t.Fatalf("kinds = %q", got)
	}
}

func TestASitesLastDotAndItsCapitalsAreNotKept(t *testing.T) {
	if got := cleanTab(Tab{Host: "WWW.YouTube.com.", Path: "/"}); got.Host != "youtube.com" {
		t.Errorf("host = %q", got.Host)
	}
}

func TestABrowserIsKnownByItsFamily(t *testing.T) {
	for _, c := range []struct{ id, name, want string }{
		{"arc.exe", "Arc", "Chrome"}, {"company.thebrowser.Browser", "Arc", "Chrome"}, {"zen.exe", "zen", "Firefox"},
		{"app.zen-browser.zen", "Zen", "Firefox"}, {"librewolf.exe", "librewolf", "Firefox"}, {"waterfox.exe", "waterfox", "Firefox"},
		{"floorp.exe", "floorp", "Firefox"}, {"browser.exe", "browser", "Browser"}, {"duckduckgo.exe", "DuckDuckGo", "Browser"},
		{"com.kagi.kagimacOS", "Orion", "Browser"}, {"org.torproject.torbrowser", "Tor Browser", "Browser"},
		{"com.brave.Browser", "Brave Browser", "Brave"}, {"msedge.exe", "msedge", "Edge"},
		// Aside is of the Chrome family: its extension reports as Chrome, and its window titles are pages' titles.
		{"aside.exe", "Aside", "Chrome"}, {"so.aside.app", "Aside", "Chrome"}, {"seaside.exe", "Seaside", ""}, {"asides.exe", "asides", ""},
		{"search.exe", "Search", ""}, {"zendesk.exe", "Zendesk", ""}, {"cursor.exe", "Cursor", ""}, {"notes.exe", "Notes", ""}, {"archiver.exe", "Archiver", ""},
	} {
		if got := browserKey(c.id, c.name); got != c.want {
			t.Errorf("browserKey(%q, %q) = %q, want %q", c.id, c.name, got, c.want)
		}
	}
}

// The pause is the person's own: a newer copy of the program, or a restart, must not end it.
func TestAPauseOutlivesARestart(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Pause(clock(day, "09:00:10"), 60)
	again, err := newRecorder(dir, "b2")
	if err != nil {
		t.Fatal(err)
	}
	again.Look(clock(day, "09:05:00"), sys)
	if got := again.Status().Paused; got != ms(day, "10:00:10") {
		t.Fatalf("paused until %d, want %d", got, ms(day, "10:00:10"))
	}
	again.Tab(clock(day, "09:05:05"), "Brave", Tab{Host: "bank.example", Path: "/x", Title: "T"})
	sys.front = Front{Name: "Messages", ID: "com.apple.MobileSMS"}
	again.Look(clock(day, "09:05:10"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start pause start pause" {
		t.Fatalf("kinds = %q", got)
	}
	for _, l := range ls {
		if l.Host != "" || l.App == "Messages" {
			t.Errorf("something from the pause was written: %+v", l)
		}
	}
	// It ends at its hour, and a pause ended by hand is not brought back by the next start.
	again.Look(clock(day, "10:00:15"), sys)
	if got := kinds(fileLines(t, dir, day)); got != "set start pause start pause resume beat app" {
		t.Fatalf("kinds = %q", got)
	}
	again.Pause(clock(day, "10:01:00"), 60)
	again.Resume(clock(day, "10:02:00"))
	third, _ := newRecorder(dir, "b3")
	third.Look(clock(day, "10:03:00"), sys)
	if third.Status().Paused != 0 {
		t.Error("a pause that was ended came back")
	}
}

// A line that cannot be written (a full disk) must not leave the record saying what it does not know:
// the run ends there, and the next line that can be written starts a new one.
func TestALineThatCannotBeWrittenEndsTheRun(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "09:00:05"), sys)
	file := filepath.Join(dir, day+".jsonl")
	os.Chmod(file, 0o400)
	sys.front = Front{Name: "Notes", ID: "com.apple.Notes"}
	r.Look(clock(day, "09:00:10"), sys)
	if !r.Status().Fail {
		t.Error("a line that was not written is not said")
	}
	r.Look(clock(day, "09:00:15"), sys)
	os.Chmod(file, 0o600)
	r.Look(clock(day, "09:00:20"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app start app" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[4].App != "Notes" || r.Status().Fail {
		t.Errorf("after the disk had room again: %+v, fail %v", ls[4], r.Status().Fail)
	}
}

func TestThePrivateListKeepsTitleAndPathOut(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Private(clock(day, "09:00:01"), []string{"bank.example", "Messages"})
	r.Tab(clock(day, "09:00:05"), "Brave", Tab{Host: "my.bank.example", Path: "/accounts", Title: "Balance 12"})
	sys.front = Front{Name: "Messages", ID: "com.apple.MobileSMS", Title: "A name"}
	r.Look(clock(day, "09:00:10"), sys)
	ls := fileLines(t, dir, day)
	tab, app := ls[len(ls)-2], ls[len(ls)-1]
	if tab.K != "tab" || tab.Host != "my.bank.example" || !tab.Private || tab.Path != "" || tab.Title != "" {
		t.Errorf("tab = %+v", tab)
	}
	if app.K != "app" || app.App != "Messages" || !app.Private || app.Title != "" {
		t.Errorf("app = %+v", app)
	}
}

func TestABrowserNobodyReportsForReadsNotKnown(t *testing.T) {
	r, sys, dir := recOn(t)
	sys.front = Front{Name: "Brave Browser", ID: "com.brave.Browser"}
	r.Look(clock(day, "09:00:05"), sys)
	r.Look(clock(day, "09:00:10"), sys)
	r.Tab(clock(day, "09:00:20"), "Brave", Tab{Host: "claude.ai", Path: "/"})
	r.Look(clock(day, "09:00:25"), sys)
	r.Look(clock(day, "09:02:00"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start app tab tab beat tab" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[3].Host != "" || ls[3].Browser != "Brave" || ls[4].Host != "claude.ai" || ls[6].Host != "" {
		t.Errorf("tabs = %+v, %+v, %+v", ls[3], ls[4], ls[6])
	}
}

func TestABrowserInFrontWhoseExtensionSeesNoWindowReadsNotKnown(t *testing.T) {
	r, sys, dir := recOn(t)
	sys.front = Front{Name: "Brave Browser", ID: "com.brave.Browser"}
	r.Tab(clock(day, "09:00:01"), "Brave", Tab{Host: "claude.ai", Path: "/"})
	r.Look(clock(day, "09:00:05"), sys)
	r.Away(clock(day, "09:00:10"), "Brave", nil) // a private window took the focus
	r.Look(clock(day, "09:00:12"), sys)          // too soon to say
	r.Look(clock(day, "09:00:17"), sys)
	r.Look(clock(day, "09:00:22"), sys)
	r.Tab(clock(day, "09:00:30"), "Brave", Tab{Host: "claude.ai", Path: "/"})
	// With another app in front, the same word from the extension writes nothing.
	sys.front = Front{Name: "Cursor", ID: "c"}
	r.Away(clock(day, "09:00:35"), "Brave", nil)
	r.Look(clock(day, "09:00:45"), sys)
	ls := fileLines(t, dir, day)
	if got := kinds(ls); got != "set start tab app tab tab app" {
		t.Fatalf("kinds = %q", got)
	}
	if ls[4].Host != "" || ls[5].Host != "claude.ai" {
		t.Errorf("tabs = %+v, %+v", ls[4], ls[5])
	}
}

func TestANewRunGoesOnCountingAndHealsAHalfLine(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "09:00:05"), sys)
	before := fileLines(t, dir, day)
	file := filepath.Join(dir, day+".jsonl")
	f, _ := os.OpenFile(file, os.O_APPEND|os.O_WRONLY, 0o600)
	f.WriteString(`{"t":1,"k":"be`)
	f.Close()

	again, err := newRecorder(dir, "b2")
	if err != nil {
		t.Fatal(err)
	}
	if !again.Status().On {
		t.Fatal("the switch was not kept")
	}
	again.Look(clock(day, "09:30:00"), sys)
	after := fileLines(t, dir, day)
	if got := kinds(after); got != "set start app start app" {
		t.Fatalf("kinds = %q", got)
	}
	if after[3].N <= before[len(before)-1].N || after[3].Build != "b2" {
		t.Errorf("the new run's first line = %+v, after number %d", after[3], before[len(before)-1].N)
	}
}

func TestOneFilePerDayThatOnlyTheOwnerReads(t *testing.T) {
	r, sys, dir := recOn(t)
	r.Look(clock(day, "23:59:58"), sys)
	sys.front = Front{Name: "Notes", ID: "com.apple.Notes"}
	r.Look(clock("2026-12-09", "00:00:03"), sys)
	if got := kinds(fileLines(t, dir, "2026-12-09")); got != "app" {
		t.Fatalf("the next day's file = %q", got)
	}
	for _, p := range []string{dir, filepath.Join(dir, day+".jsonl"), filepath.Join(dir, "settings.json")} {
		info, err := os.Stat(p)
		if err != nil {
			t.Fatal(err)
		}
		want := os.FileMode(0o600)
		if info.IsDir() {
			want = 0o700
		}
		if info.Mode().Perm() != want {
			t.Errorf("%s has mode %o, want %o", filepath.Base(p), info.Mode().Perm(), want)
		}
	}
}

// --- reading ---

func L(hms, k string) line { return line{T: ms(day, hms), K: k} }

func on(hms string, v bool) line { l := L(hms, "set"); l.On = &v; return l }

func began(hms, boot string) line {
	l := L(hms, "start")
	l.V, l.Boot = 1, ms(day, boot)
	return l
}

func app(hms, name, id string) line { l := L(hms, "app"); l.App, l.ID = name, id; return l }

func tab(hms, browser, host string) line {
	l := L(hms, "tab")
	l.Browser, l.Host = browser, host
	return l
}

// beats gives one beat a minute from the minute after `from` up to `to`.
func beats(from, to string) []line {
	var ls []line
	for tm := clock(day, from).Add(time.Minute); !tm.After(clock(day, to)); tm = tm.Add(time.Minute) {
		ls = append(ls, line{T: tm.UnixMilli(), K: "beat"})
	}
	return ls
}

func join(parts ...[]line) []line {
	var ls []line
	for _, p := range parts {
		ls = append(ls, p...)
	}
	return ls
}

func oneDay(t *testing.T, ls []line, now string) Day {
	t.Helper()
	ds := days(ls, clock(day, "00:00:00"), clock(day, "00:00:00"), clock(day, now))
	if len(ds) != 1 {
		t.Fatalf("%d days", len(ds))
	}
	return ds[0]
}

func sum(m map[string]int64) (n int64) {
	for _, v := range m {
		n += v
	}
	return
}

func share(list []Share, name string) int64 {
	for _, s := range list {
		if s.Name == name {
			return s.S
		}
	}
	return -1
}

func TestAPlainDayAddsUp(t *testing.T) {
	idle := L("10:33:00", "idle")
	idle.Since = ms(day, "10:30:00")
	pause := L("11:00:00", "pause")
	pause.Min = 15
	d := oneDay(t, join(
		[]line{on("09:00:00", true), began("09:00:00", "07:00:00"), app("09:00:00", "Cursor", "com.todesktop.cursor")},
		beats("09:00:00", "12:00:00"),
		[]line{
			app("10:00:00", "Brave Browser", "com.brave.Browser"), tab("10:00:00", "Brave", "mail.google.com"),
			tab("10:20:00", "Brave", "claude.ai"), idle, L("10:40:00", "back"), pause, L("11:15:00", "resume"),
			on("12:00:00", false),
		},
	), "13:00:00")
	want := map[string]int64{"recoff": 36000, "active": 9300, "idle": 600, "paused": 900}
	for k, v := range want {
		if d.Secs[k] != v {
			t.Errorf("%s = %d, want %d", k, d.Secs[k], v)
		}
	}
	if d.Len != 46800 || sum(d.Secs) != d.Len {
		t.Errorf("len %d, the states add up to %d", d.Len, sum(d.Secs))
	}
	if share(d.Apps, "Cursor") != 3600 || share(d.Apps, "Brave Browser") != 5700 {
		t.Errorf("apps = %+v", d.Apps)
	}
	// A browser's row says so, so its time can be read by site.
	for _, a := range d.Apps {
		if a.Browser != (a.Name == "Brave Browser") {
			t.Errorf("%s: browser = %v", a.Name, a.Browser)
		}
	}
	if share(d.Sites, "mail.google.com") != 1200 || share(d.Sites, "claude.ai") != 4500 {
		t.Errorf("sites = %+v", d.Sites)
	}
	if d.Long.From != ms(day, "09:00:00")/1000 || d.Long.To-d.Long.From != 5400 {
		t.Errorf("the longest stretch = %+v", d.Long)
	}
	for minute, want := range map[int]byte{0: 'x', 540: 'a', 631: 'i', 660: 'p', 700: 'a', 720: 'x', 779: 'x', 780: '.', 1439: '.'} {
		if d.Strip[minute] != want {
			t.Errorf("minute %d of the strip is %q, want %q", minute, d.Strip[minute], want)
		}
	}
	if len(d.Strip) != 1440 {
		t.Errorf("the strip has %d minutes", len(d.Strip))
	}
}

func TestGapsAreNamedByWhatFollows(t *testing.T) {
	last := L("15:00:00", "beat")
	last.Awake = 1_000_000
	slept := began("16:00:00", "07:00:00")
	slept.Awake = 1_000_000 + 5*60_000
	ran := began("17:30:00", "07:00:00")
	ran.Awake = slept.Awake + 90*60_000
	d := oneDay(t, join(
		[]line{on("09:00:00", true), began("09:00:00", "07:00:00"), app("09:00:00", "Cursor", "c")},
		beats("09:00:00", "10:00:00"),
		// The same run goes on an hour later: the computer slept.
		beats("10:59:00", "12:00:00"),
		// A new run on the same start of the computer: the recorder was not running.
		[]line{began("12:30:00", "07:00:00"), app("12:30:00", "Cursor", "c")},
		beats("12:30:00", "13:00:00"),
		// A new run after the computer started again: it was off.
		[]line{began("14:00:00", "13:50:00"), app("14:00:00", "Cursor", "c")},
		beats("14:00:00", "14:59:00"),
		// The computer was awake 5 of the 60 minutes before this run: off or asleep, whatever its start time says.
		[]line{last, slept, app("16:00:00", "Cursor", "c")},
		beats("16:00:00", "16:29:00"),
		func() []line { b := L("16:30:00", "beat"); b.Awake = slept.Awake + 30*60_000; return []line{b} }(),
		// Awake the whole hour before this run: the recorder was not running.
		[]line{ran, app("17:30:00", "Cursor", "c")},
		beats("17:30:00", "18:00:00"),
	), "18:00:00")
	want := map[string]int64{"asleep": 3600, "norun": 1800 + 3600, "off": 3600 + 3600, "recoff": 9 * 3600}
	for k, v := range want {
		if d.Secs[k] != v {
			t.Errorf("%s = %d, want %d", k, d.Secs[k], v)
		}
	}
	if sum(d.Secs) != d.Len {
		t.Errorf("the states add up to %d of %d", sum(d.Secs), d.Len)
	}
	if len(d.Gaps) != 2 || d.Gaps[0].From != ms(day, "12:00:00")/1000 || d.Gaps[0].To != ms(day, "12:30:00")/1000 {
		t.Errorf("gaps = %+v", d.Gaps)
	}
}

func TestTheTailWithNoLifeReadsNotRunning(t *testing.T) {
	d := oneDay(t, join(
		[]line{on("09:00:00", true), began("09:00:00", "07:00:00"), app("09:00:00", "Cursor", "c")},
		beats("09:00:00", "10:00:00"),
	), "12:00:00")
	if d.Secs["active"] != 3600 || d.Secs["norun"] != 7200 {
		t.Errorf("secs = %v", d.Secs)
	}
}

func TestMidnightSplitsTheTimeBetweenTheDays(t *testing.T) {
	next := "2026-12-09"
	ls := join(
		[]line{on("23:00:00", true), began("23:00:00", "07:00:00"), app("23:00:00", "Cursor", "c")},
		beats("23:00:00", "23:59:00"),
	)
	for tm := clock(next, "00:00:00"); !tm.After(clock(next, "00:30:00")); tm = tm.Add(time.Minute) {
		ls = append(ls, line{T: tm.UnixMilli(), K: "beat"})
	}
	ds := days(ls, clock(day, "00:00:00"), clock(next, "00:00:00"), clock(next, "00:30:00"))
	if len(ds) != 2 {
		t.Fatalf("%d days", len(ds))
	}
	if ds[0].Secs["active"] != 3600 || ds[0].Secs["recoff"] != 23*3600 || ds[0].Len != 86400 {
		t.Errorf("the first day = %v, len %d", ds[0].Secs, ds[0].Len)
	}
	if ds[1].Secs["active"] != 1800 || ds[1].Len != 1800 || share(ds[1].Apps, "Cursor") != 1800 {
		t.Errorf("the second day = %v, len %d, apps %+v", ds[1].Secs, ds[1].Len, ds[1].Apps)
	}
}

func TestABrowserWithNoTabLineIsItsOwnRow(t *testing.T) {
	d := oneDay(t, join(
		[]line{on("09:00:00", true), began("09:00:00", "07:00:00"), app("09:00:00", "Safari", "com.apple.Safari")},
		beats("09:00:00", "10:00:00"),
	), "10:00:00")
	if len(d.Sites) != 1 || d.Sites[0].Name != "" || d.Sites[0].In != "Safari" || d.Sites[0].S != 3600 {
		t.Errorf("sites = %+v", d.Sites)
	}
}

func TestAnUnknownKindAndAHalfLineAreSkipped(t *testing.T) {
	blob := fmt.Sprintf(`{"t":%d,"k":"set","n":1,"on":true}
{"t":%d,"k":"start","n":2,"v":1,"boot":%d}
{"t":%d,"k":"shot","n":3,"file":"a.jpg"}
not a line at all
{"t":%d,"k":"app","n":4,"app":"Cursor","id":"c"}
{"t":%d,"k":"be`, ms(day, "09:00:00"), ms(day, "09:00:00"), ms(day, "07:00:00"), ms(day, "09:00:30"), ms(day, "09:01:00"), ms(day, "09:02:00"))
	ls := parseLines([]byte(blob))
	if got := kinds(ls); got != "set start shot app" {
		t.Fatalf("kinds = %q", got)
	}
	d := oneDay(t, ls, "09:02:00")
	if d.Secs["active"] != 120 || sum(d.Secs) != d.Len {
		t.Errorf("secs = %v of %d", d.Secs, d.Len)
	}
}

func TestIdleSinceBeforeTheLastLineIsHeldToIt(t *testing.T) {
	idle := L("09:10:00", "idle")
	idle.Since = ms(day, "08:00:00")
	d := oneDay(t, join(
		[]line{on("09:00:00", true), began("09:00:00", "07:00:00"), app("09:00:00", "Cursor", "c")},
		beats("09:00:00", "09:20:00"),
		[]line{app("09:05:00", "Notes", "n"), idle},
	), "09:20:00")
	if d.Secs["active"] != 300 || d.Secs["idle"] != 900 || sum(d.Secs) != d.Len {
		t.Errorf("secs = %v of %d", d.Secs, d.Len)
	}
}

func TestTheNightsTheClocksChange(t *testing.T) {
	for d, want := range map[string]int64{"2027-03-28": 23 * 3600, "2026-10-25": 25 * 3600, "2026-12-08": 24 * 3600} {
		ds := days(nil, clock(d, "00:00:00"), clock(d, "00:00:00"), clock("2028-01-01", "00:00:00"))
		if ds[0].Len != want || ds[0].Secs["recoff"] != want || int64(len(ds[0].Strip)) != want/60 {
			t.Errorf("%s: len %d, recoff %d, strip %d", d, ds[0].Len, ds[0].Secs["recoff"], len(ds[0].Strip))
		}
	}
}

// Over thousands of made-up days, in any order of events: every second is in exactly one state,
// the apps add up to the active time, and the sites add up to the browsers' time.
func TestEveryMadeUpDayAddsUp(t *testing.T) {
	rng := rand.New(rand.NewSource(11))
	apps := [][2]string{{"Cursor", "c"}, {"Brave Browser", "com.brave.Browser"}, {"Safari", "com.apple.Safari"}, {"Notes", "n"}}
	hosts := []string{"mail.google.com", "claude.ai", ""}
	for i := 0; i < 3000; i++ {
		tm := clock(day, "00:00:00").Add(time.Duration(rng.Intn(3600)) * time.Second)
		var ls []line
		boot := tm.UnixMilli() - 1000
		for n := 0; n < 60; n++ {
			tm = tm.Add(time.Duration(1+rng.Intn(1500)) * time.Second)
			l := line{T: tm.UnixMilli()}
			switch rng.Intn(12) {
			case 0:
				v := rng.Intn(3) > 0
				l.K, l.On = "set", &v
			case 1:
				if rng.Intn(2) == 0 {
					boot = tm.UnixMilli() - 5000
				}
				l.K, l.V, l.Boot = "start", 1, boot
			case 2, 3:
				a := apps[rng.Intn(len(apps))]
				l.K, l.App, l.ID = "app", a[0], a[1]
			case 4:
				l.K, l.Browser, l.Host = "tab", "Brave", hosts[rng.Intn(len(hosts))]
			case 5:
				l.K, l.Since = "idle", tm.UnixMilli()-int64(rng.Intn(400_000))
			case 6:
				l.K = "back"
			case 7:
				l.K, l.Min = "pause", 15
			case 8:
				l.K = "resume"
			case 9:
				l.K = "later-kind"
			default:
				l.K = "beat"
			}
			ls = append(ls, l)
		}
		now := tm.Add(time.Duration(rng.Intn(7200)) * time.Second)
		for _, d := range days(ls, clock(day, "00:00:00"), clock("2026-12-09", "00:00:00"), now) {
			if sum(d.Secs) != d.Len {
				t.Fatalf("run %d, %s: the states add up to %d of %d: %v", i, d.Day, sum(d.Secs), d.Len, d.Secs)
			}
			var inApps, inBrowsers, inSites int64
			for _, a := range d.Apps {
				inApps += a.S
				if browserKey(a.ID, a.Name) != "" {
					inBrowsers += a.S
				}
			}
			for _, s := range d.Sites {
				inSites += s.S
			}
			if inApps != d.Secs["active"] || inSites != inBrowsers {
				t.Fatalf("run %d, %s: active %d, apps %d, browsers %d, sites %d", i, d.Day, d.Secs["active"], inApps, inBrowsers, inSites)
			}
			if int64(len(d.Strip)) != 1440 {
				t.Fatalf("run %d: strip of %d", i, len(d.Strip))
			}
		}
	}
}

// The program runs for days without a new start: the computer sleeps at night and the same run goes on.
// A later day is read from the start that still holds for it, however many files back that line is.
func TestARunOfSeveralDaysIsReadOnItsLaterDays(t *testing.T) {
	dir := t.TempDir()
	r, err := newRecorder(dir, "b1")
	if err != nil {
		t.Fatal(err)
	}
	sys := &fakeSys{front: Front{Name: "Cursor", ID: "c"}, boot: ms("2026-12-01", "08:00:00")}
	r.Switch(clock("2026-12-01", "09:00:00"), true, sys)
	for _, d := range []string{"2026-12-01", "2026-12-02", "2026-12-03"} {
		for tm := clock(d, "09:00:00"); !tm.After(clock(d, "10:00:00")); tm = tm.Add(30 * time.Second) {
			r.Look(tm, sys)
		}
	}
	ds, err := r.Days("2026-12-03", "2026-12-03", clock("2026-12-03", "10:00:00"))
	if err != nil || len(ds) != 1 {
		t.Fatalf("%d days, %v", len(ds), err)
	}
	if thu := ds[0]; thu.Secs["active"] != 3600 || thu.Secs["asleep"] != 9*3600 || thu.Secs["recoff"] != 0 || share(thu.Apps, "Cursor") != 3600 {
		t.Errorf("Thursday = %v, apps %+v", thu.Secs, thu.Apps)
	}
}

func TestAWeekIsReadFromTheFiles(t *testing.T) {
	dir := t.TempDir()
	r, err := newRecorder(dir, "b1")
	if err != nil {
		t.Fatal(err)
	}
	sys := &fakeSys{front: Front{Name: "Cursor", ID: "c"}, boot: ms("2026-12-04", "08:00:00")}
	// Friday: on from 16:00, last seen at 18:00. Then nothing until Monday 09:00, after the computer started again.
	r.Switch(clock("2026-12-04", "16:00:00"), true, sys)
	for tm := clock("2026-12-04", "16:00:00"); !tm.After(clock("2026-12-04", "18:00:00")); tm = tm.Add(30 * time.Second) {
		r.Look(tm, sys)
	}
	again, _ := newRecorder(dir, "b1")
	sys.boot = ms("2026-12-07", "08:55:00")
	for tm := clock("2026-12-07", "09:00:00"); !tm.After(clock("2026-12-07", "10:00:00")); tm = tm.Add(30 * time.Second) {
		again.Look(tm, sys)
	}
	ds, err := again.Days("2026-12-07", "2026-12-13", clock("2026-12-07", "10:00:00"))
	if err != nil || len(ds) != 7 {
		t.Fatalf("%d days, %v", len(ds), err)
	}
	mon := ds[0]
	if mon.Day != "2026-12-07" || mon.Secs["off"] != 9*3600 || mon.Secs["active"] != 3600 || mon.Len != 10*3600 {
		t.Errorf("Monday = %v, len %d", mon.Secs, mon.Len)
	}
	if ds[1].Len != 0 || strings.Trim(ds[1].Strip, ".") != "" {
		t.Errorf("a day that has not come: len %d", ds[1].Len)
	}
	if _, err := again.Days("2026-12-13", "2026-12-07", clock("2026-12-07", "10:00:00")); err == nil {
		t.Error("a week that ends before it starts was read")
	}
	if _, err := again.Days("2026-01-01", "2026-12-31", clock("2026-12-07", "10:00:00")); err == nil {
		t.Error("a whole year was read in one go")
	}
}

// Deep Focus' own window is drawn by a browser, in a profile no extension lives in. The record names it as what it is:
// its minutes are not that browser's, and nobody is told a site in it is "not known".
func TestTheProgramsOwnWindowIsNamedDeepFocus(t *testing.T) {
	r, sys, dir := recOn(t)
	last := func() line {
		var l line
		for _, each := range fileLines(t, dir, day) {
			if each.K == "app" {
				l = each
			}
		}
		return l
	}
	// A window of its own shows the page's title and nothing more: here a block's, which holds the step.
	sys.front = Front{Name: "msedge", ID: "msedge.exe", Title: "12 min · write the offer · Deep Focus", Pid: 7}
	r.Look(clock(day, "09:00:05"), sys)
	r.Look(clock(day, "09:02:00"), sys)
	if l := last(); l.App != "CyberFocus" || l.ID != "deep focus" || l.Title != "" {
		t.Errorf("the own window's line = %+v", l)
	}
	if got := kinds(fileLines(t, dir, day)); strings.Contains(got, "tab") {
		t.Errorf("a site was told for the own window: kinds = %q", got)
	}
	// The same page as a tab: the browser adds its own name after the title.
	for _, title := range []string{"Today · CyberFocus - Google Chrome", "Notes · Deep Focus — Mozilla Firefox", "Week · CyberFocus"} {
		sys.front = Front{Name: "chrome", ID: "chrome.exe", Title: title, Pid: 8}
		r.Look(clock(day, "09:02:05"), sys)
		if l := last(); l.App != "CyberFocus" {
			t.Errorf("%q: the line = %+v", title, l)
		}
	}
	// Any other page in that browser is the browser's, and so is a title that only names Deep Focus somewhere.
	sys.front = Front{Name: "msedge", ID: "msedge.exe", Title: "Music · Deep Focus playlist - Microsoft Edge", Pid: 7}
	r.Look(clock(day, "09:02:10"), sys)
	if l := last(); l.App != "msedge" || l.Title != "" {
		t.Errorf("another page's line = %+v", l)
	}
	// A program that is no browser keeps its name, whatever its title ends with.
	sys.front = Front{Name: "notepad", ID: "notepad.exe", Title: "plan · Deep Focus", Pid: 9}
	r.Look(clock(day, "09:02:15"), sys)
	if l := last(); l.App != "notepad" || l.Title != "plan · Deep Focus" {
		t.Errorf("the editor's line = %+v", l)
	}
}
