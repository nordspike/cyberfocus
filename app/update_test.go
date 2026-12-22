package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"deepfocus/rel"
)

func contains(s, sub string) bool { return strings.Contains(s, sub) }

// GitHub, stood in for: the newest release of one repo, and the store its files come from.
type hub struct {
	api, store *httptest.Server
	body       string
	file       []byte
	status     int
	asks       []string
	auth       []string // what the api was shown
	storeAuth  []string // what the store was shown
}

func newHub(t *testing.T) *hub {
	h := &hub{}
	h.store = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.storeAuth = append(h.storeAuth, r.Header.Get("Authorization"))
		w.Write(h.file)
	}))
	h.api = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h.asks = append(h.asks, r.URL.Path)
		h.auth = append(h.auth, r.Header.Get("Authorization"))
		switch {
		case h.status != 0:
			w.WriteHeader(h.status)
		case r.URL.Path == "/repos/o/r/releases/latest":
			json.NewEncoder(w).Encode(map[string]any{"body": h.body, "assets": []map[string]any{
				{"id": 1, "name": "notes.txt", "size": 3}, {"id": 7, "name": "DeepFocus.exe", "size": len(h.file)}}})
		case r.URL.Path == "/repos/o/r/releases/assets/7" && r.Header.Get("Accept") == "application/octet-stream":
			http.Redirect(w, r, h.store.URL+"/file", http.StatusFound)
		default:
			w.WriteHeader(404)
		}
	}))
	t.Cleanup(h.api.Close)
	t.Cleanup(h.store.Close)
	return h
}

type updTest struct {
	*Updater
	hub  *hub
	priv ed25519.PrivateKey
	home string
	ran  []string
}

const builtAt = 1797000000

// An installed copy with a token, whose own file is "the old program".
func newUpdTest(t *testing.T) *updTest {
	t.Helper()
	pub, priv, _ := ed25519.GenerateKey(nil)
	dir := t.TempDir()
	ut := &updTest{hub: newHub(t), priv: priv, home: filepath.Join(dir, "app")}
	os.MkdirAll(ut.home, 0o700)
	ut.Updater = newUpdater(filepath.Join(dir, "update.json"), pub, ut.home, ".exe", sumOf([]byte("the old program")), builtAt,
		func(path string) error { ut.ran = append(ut.ran, path); return nil },
		func() time.Time { return clock(day, "10:00:00") })
	ut.api, ut.repo = ut.hub.api.URL, "o/r"
	if err := ut.SetToken("github_pat_TESTONLY"); err != nil {
		t.Fatal(err)
	}
	return ut
}

func sumOf(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}

// release puts a signed release of these bytes on the hub.
func (ut *updTest) release(file []byte, made int64) {
	ut.hub.file = file
	ut.hub.body = rel.Text(rel.Manifest{Made: made, File: "DeepFocus.exe", Size: int64(len(file)), Sha256: sumOf(file)}, ut.priv)
}

func (ut *updTest) copies(t *testing.T) []string {
	t.Helper()
	list, _ := os.ReadDir(ut.home)
	var names []string
	for _, f := range list {
		names = append(names, f.Name())
	}
	return names
}

func TestASignedNewerReleaseIsTakenAndStarted(t *testing.T) {
	ut := newUpdTest(t)
	next := []byte("the new program")
	ut.release(next, builtAt+60)
	said := ut.Check()
	want := filepath.Join(ut.home, "DeepFocus-"+sumOf(next)[:12]+".exe")
	if len(ut.ran) != 1 || ut.ran[0] != want {
		t.Fatalf("started %v, want %s (said: %s)", ut.ran, want, said)
	}
	if b, _ := os.ReadFile(want); string(b) != string(next) {
		t.Errorf("the copy holds %q", b)
	}
	if info, err := os.Stat(want); err != nil || info.Mode().Perm()&0o100 == 0 {
		t.Errorf("the copy cannot be run: %v", err)
	}
	if s := ut.State(); !s.Can || s.Checked == 0 || !contains(s.Said, "Updated") {
		t.Errorf("state = %+v", s)
	}
	// What was taken is remembered across a restart, so an older signed release cannot be put back.
	again := newUpdater(ut.file, ut.key, ut.home, ".exe", ut.sum, builtAt, ut.run, ut.clock)
	if again.saved.Made != builtAt+60 {
		t.Errorf("remembered made = %d", again.saved.Made)
	}
}

func TestTheReleaseThatRunsIsNotFetchedAgain(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("the old program"), builtAt+60)
	if said := ut.Check(); !contains(said, "newest") || len(ut.ran) != 0 || len(ut.hub.asks) != 1 {
		t.Errorf("said %q, ran %v, asked %v", said, ut.ran, ut.hub.asks)
	}
}

func TestAReleaseSignedWithAnotherKeyIsRefused(t *testing.T) {
	ut := newUpdTest(t)
	_, thief, _ := ed25519.GenerateKey(nil)
	file := []byte("somebody else's program")
	ut.hub.file = file
	ut.hub.body = rel.Text(rel.Manifest{Made: builtAt + 60, File: "DeepFocus.exe", Size: int64(len(file)), Sha256: sumOf(file)}, thief)
	if said := ut.Check(); !contains(said, "not signed") || len(ut.ran) != 0 || len(ut.copies(t)) != 0 || len(ut.hub.asks) != 1 {
		t.Errorf("said %q, ran %v, kept %v, asked %v", said, ut.ran, ut.copies(t), ut.hub.asks)
	}
}

func TestAnOlderReleaseIsNotPutBack(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("an older program"), builtAt-60)
	if said := ut.Check(); !contains(said, "older") || len(ut.ran) != 0 || len(ut.copies(t)) != 0 {
		t.Errorf("older than this copy: said %q, ran %v, kept %v", said, ut.ran, ut.copies(t))
	}
	// One release is taken; the one before it, signed and newer than this copy's own date, is then refused.
	ut.release([]byte("release two"), builtAt+120)
	ut.Check()
	ut.release([]byte("release one"), builtAt+60)
	if said := ut.Check(); !contains(said, "older") || len(ut.ran) != 1 {
		t.Errorf("put back: said %q, ran %v", said, ut.ran)
	}
}

func TestAFileThatIsNotTheSignedOneIsRefusedAndRemoved(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("the new program"), builtAt+60)
	ut.hub.file = []byte("the mew program") // the same length, another content
	if said := ut.Check(); !contains(said, "did not match") || len(ut.ran) != 0 || len(ut.copies(t)) != 0 {
		t.Errorf("said %q, ran %v, kept %v", said, ut.ran, ut.copies(t))
	}
	ut.hub.file = []byte("the new program, and more")
	if said := ut.Check(); len(ut.ran) != 0 || len(ut.copies(t)) != 0 {
		t.Errorf("a longer file: said %q, ran %v, kept %v", said, ut.ran, ut.copies(t))
	}
}

func TestTheTokenGoesToGitHubAndNeverToTheFileStore(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("the new program"), builtAt+60)
	ut.Check()
	for _, a := range ut.hub.auth {
		if a != "Bearer github_pat_TESTONLY" {
			t.Errorf("GitHub was shown %q", a)
		}
	}
	if len(ut.hub.storeAuth) != 1 || ut.hub.storeAuth[0] != "" {
		t.Errorf("the file store was shown %q", ut.hub.storeAuth)
	}
}

func TestWithoutATokenNothingIsAsked(t *testing.T) {
	ut := newUpdTest(t)
	ut.SetToken("")
	ut.release([]byte("the new program"), builtAt+60)
	if said := ut.Check(); !contains(said, "token") || len(ut.hub.asks) != 0 {
		t.Errorf("said %q, asked %v", said, ut.hub.asks)
	}
}

func TestACopyThatIsNotInstalledTakesNoUpdates(t *testing.T) {
	ut := newUpdTest(t)
	ut.Updater.home = ""
	ut.release([]byte("the new program"), builtAt+60)
	ut.Check()
	if s := ut.State(); s.Can || s.Why == "" || len(ut.hub.asks) != 0 {
		t.Errorf("state = %+v, asked %v", s, ut.hub.asks)
	}
	ut.Updater.home, ut.Updater.key = ut.home, nil
	if s := ut.State(); s.Can || !contains(s.Why, "key") {
		t.Errorf("without a key = %+v", s)
	}
}

func TestAReleaseThatDidNotStartIsNotTriedEveryHour(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("a program that does not start"), builtAt+60)
	ut.Check()
	// The old copy is running again: the new one never took its place.
	again := newUpdater(ut.file, ut.key, ut.home, ".exe", ut.sum, builtAt, ut.run, ut.clock)
	again.api, again.repo = ut.api, "o/r"
	if said := again.Check(); !contains(said, "did not start") || len(ut.ran) != 1 {
		t.Errorf("said %q, ran %v", said, ut.ran)
	}
	// The next release is tried.
	ut.release([]byte("a program that starts"), builtAt+120)
	if again.Check(); len(ut.ran) != 2 {
		t.Errorf("the release after it was not tried: %v", ut.ran)
	}
}

func TestWhatGitHubRefusesIsSaidInWords(t *testing.T) {
	ut := newUpdTest(t)
	for status, word := range map[int]string{401: "token", 403: "token", 404: "release", 500: "500"} {
		ut.hub.status = status
		if said := ut.Check(); !contains(said, word) {
			t.Errorf("%d: said %q", status, said)
		}
	}
	ut.hub.api.Close()
	if said := ut.Check(); !contains(said, "could not be reached") {
		t.Errorf("no network: said %q", said)
	}
}

func TestTheTokenIsKeptForTheOwnerAndNeverShown(t *testing.T) {
	ut := newUpdTest(t)
	info, err := os.Stat(ut.file)
	if err != nil || info.Mode().Perm() != 0o600 {
		t.Fatalf("the token's file: %v, %v", info, err)
	}
	if b, _ := os.ReadFile(ut.file); !contains(string(b), "github_pat_TESTONLY") {
		t.Errorf("the file holds %s", b)
	}
	ta := newTestApp(t, t.TempDir())
	ta.upd = ut.Updater
	for _, path := range []string{"/api/system", "/api/now"} {
		if w := ta.call("GET", path, "", nil); contains(w.Body.String(), "TESTONLY") {
			t.Errorf("%s shows the token: %s", path, w.Body)
		}
	}
	if s := ta.system(t).Update; !s.Token || s.Repo != "o/r" {
		t.Errorf("update = %+v", s)
	}
	if err := ut.SetToken("two words"); err == nil {
		t.Error("a token with a space was taken")
	}
}

func TestTheTokenIsSetAndACheckAskedFromThePanel(t *testing.T) {
	ut := newUpdTest(t)
	ut.SetToken("")
	ta := newTestApp(t, t.TempDir())
	ta.upd = ut.Updater
	if w := ta.call("POST", "/api/update", `{"token":"  github_pat_FROMPANEL \n"}`, nil); w.Code != 200 || contains(w.Body.String(), "FROMPANEL") {
		t.Fatalf("= %d: %s", w.Code, w.Body)
	}
	ut.release([]byte("the new program"), builtAt+60)
	w := ta.call("POST", "/api/update", `{"check":true}`, nil)
	if w.Code != 200 || len(ut.ran) != 1 || ut.hub.auth[0] != "Bearer github_pat_FROMPANEL" {
		t.Errorf("= %d, ran %v, auth %v: %s", w.Code, ut.ran, ut.hub.auth, w.Body)
	}
	var out sysOut
	json.Unmarshal(w.Body.Bytes(), &out)
	if !contains(out.Update.Said, "Updated") {
		t.Errorf("the answer says %q", out.Update.Said)
	}
	// Without an updater there is nothing to set.
	if w := newTestApp(t, t.TempDir()).call("POST", "/api/update", `{"check":true}`, nil); w.Code != 409 {
		t.Errorf("without one = %d", w.Code)
	}
}

func TestTheOverviewSaysWhatRunsWhere(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.exe = "/Apps/deepfocus"
	ta.sys.front = Front{Name: "Cursor", ID: "c", Pid: 10, Title: "main.go"}
	ta.sys.idle = 42 * time.Second
	for _, d := range []string{"2026-12-07", "2026-12-08"} {
		os.WriteFile(filepath.Join(ta.dir, "record", d+".jsonl"), []byte(fmt.Sprintf(`{"t":1,"k":"beat","n":1}`+"\n")), 0o600)
	}
	s := ta.system(t)
	if s.Build != "b1" || s.Port != 47800 || s.Dir != ta.dir || s.Exe != "/Apps/deepfocus" || s.OS == "" || s.Started != ta.now.UnixMilli() {
		t.Errorf("system = %+v", s)
	}
	if s.Record.Days != 2 || s.Record.Bytes != 50 || s.Record.First != "2026-12-07" || s.Record.Last != "2026-12-08" {
		t.Errorf("record = %+v", s.Record)
	}
	// The record is off here, so the app in front is named without its title.
	if s.Front.App != "Cursor" || s.Front.Title != "" || s.Front.Idle != 42 || s.Front.Error != "" {
		t.Errorf("front = %+v", s.Front)
	}
	ta.sys.err = os.ErrPermission
	if s := ta.system(t); s.Front.Error == "" {
		t.Errorf("a look that fails is not said: %+v", s.Front)
	}
}

func TestOpenWindowsComeWithoutTheTitlesTheRecordLeavesOut(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	ta.call("POST", "/api/record/state", `{"private":["KeePass"]}`, nil)
	ta.sys.wins = []Front{
		{Name: "notepad", ID: "notepad.exe", Title: "plan.txt - Notepad", Pid: 1},
		{Name: "chrome", ID: "chrome.exe", Title: "A page nobody else should read - Google Chrome", Pid: 2},
		{Name: "KeePass", ID: "keepass.exe", Title: "bank.kdbx - KeePass", Pid: 3},
	}
	ta.sys.running = []Front{{Name: "a"}, {Name: "b"}, {Name: "c"}, {Name: "d"}}
	w := ta.call("GET", "/api/open", "", nil)
	var out openOut
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || w.Code != 200 {
		t.Fatalf("= %d, %v: %s", w.Code, err, w.Body)
	}
	if len(out.Windows) != 3 || out.Windows[0] != (openWin{"notepad", "plan.txt - Notepad"}) || out.Windows[1] != (openWin{"chrome", ""}) || out.Windows[2] != (openWin{"KeePass", ""}) {
		t.Errorf("windows = %+v", out.Windows)
	}
	if out.Programs != 4 || out.At != ta.now.UnixMilli() {
		t.Errorf("programs = %d, at = %d", out.Programs, out.At)
	}
	// The front app in the overview follows the same rule.
	ta.sys.front = ta.sys.wins[1]
	if f := ta.system(t).Front; f.App != "chrome" || f.Title != "" {
		t.Errorf("front = %+v", f)
	}
}

// A virus scanner may hold a new program for a moment, so that it cannot be started at all. Nothing was tried then:
// the release is taken again at the next check, by this copy or by the same copy after a restart.
func TestAReleaseThatCouldNotBeStartedAtAllIsTakenAgain(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("a program the scanner holds for a moment"), builtAt+60)
	held := true
	ut.run = func(path string) error {
		if held {
			return errors.New("access is denied")
		}
		ut.ran = append(ut.ran, path)
		return nil
	}
	if said := ut.Check(); !contains(said, "could not be started") {
		t.Fatalf("said %q", said)
	}
	again := newUpdater(ut.file, ut.key, ut.home, ".exe", ut.sum, builtAt, ut.run, ut.clock)
	again.api, again.repo = ut.api, "o/r"
	if said := again.Check(); !contains(said, "could not be started") {
		t.Errorf("after a restart it said %q", said)
	}
	held = false
	if said := ut.Check(); !contains(said, "Updated at") || len(ut.ran) != 1 {
		t.Errorf("said %q, ran %v", said, ut.ran)
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// GitHub's address, asked over a plain connection, is still not a place for the token.
func TestTheTokenIsNotSentOnOverAPlainConnection(t *testing.T) {
	u := newUpdater(filepath.Join(t.TempDir(), "update.json"), nil, "", ".exe", "", 0, nil, time.Now)
	u.api = "https://api.example"
	var seen []string
	u.client.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
		seen = append(seen, r.URL.String()+" "+r.Header.Get("Authorization"))
		res := &http.Response{StatusCode: 200, Header: http.Header{}, Body: http.NoBody, Request: r}
		if r.URL.Scheme == "https" {
			res.StatusCode = http.StatusFound
			res.Header.Set("Location", "http://api.example/plain")
		}
		return res, nil
	})
	res, err := u.get("/x", "application/json", "github_pat_TESTONLY")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if len(seen) != 2 || seen[0] != "https://api.example/x Bearer github_pat_TESTONLY" || seen[1] != "http://api.example/plain " {
		t.Errorf("asked: %q", seen)
	}
}

// Titles are record-grade: the overview reads them only while the record runs. Off or paused, it names the apps alone.
func TestOpenWindowsKeepTheirTitlesOnlyWhileTheRecordRuns(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.sys.wins = []Front{{Name: "notepad", ID: "notepad.exe", Title: "plan.txt - Notepad", Pid: 1}}
	ta.sys.front = ta.sys.wins[0]
	titles := func() [2]string {
		var out openOut
		json.Unmarshal(ta.call("GET", "/api/open", "", nil).Body.Bytes(), &out)
		if len(out.Windows) != 1 || out.Windows[0].App != "notepad" {
			t.Fatalf("windows = %+v", out.Windows)
		}
		return [2]string{out.Windows[0].Title, ta.system(t).Front.Title}
	}
	if got := titles(); got != [2]string{"", ""} {
		t.Errorf("with the record off: %q", got)
	}
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	if got := titles(); got != [2]string{"plan.txt - Notepad", "plan.txt - Notepad"} {
		t.Errorf("with the record on: %q", got)
	}
	ta.call("POST", "/api/record/state", `{"pause":15}`, nil)
	if got := titles(); got != [2]string{"", ""} {
		t.Errorf("in a pause: %q", got)
	}
	ta.now = ta.now.Add(16 * time.Minute)
	if got := titles(); got != [2]string{"plan.txt - Notepad", "plan.txt - Notepad"} {
		t.Errorf("after the pause: %q", got)
	}
}

// A window whose program the system would not name cannot be told from a browser or a private app: it gets no title.
func TestAWindowOfAProgramThatCouldNotBeNamedGetsNoTitle(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	ta.sys.wins = []Front{{Name: "pid 4242", Title: "A page nobody else should read - Some Browser", Pid: 4242}}
	var out openOut
	json.Unmarshal(ta.call("GET", "/api/open", "", nil).Body.Bytes(), &out)
	if len(out.Windows) != 1 || out.Windows[0] != (openWin{"pid 4242", ""}) {
		t.Errorf("windows = %+v", out.Windows)
	}
}

// The overview names Deep Focus' own window as the record does, and only while the record runs: off, no title is read.
func TestTheOverviewNamesTheProgramsOwnWindow(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.sys.wins = []Front{{Name: "msedge", ID: "msedge.exe", Title: "Notes · Deep Focus", Pid: 3}}
	ta.sys.front = ta.sys.wins[0]
	seen := func() [2]openWin {
		var out openOut
		json.Unmarshal(ta.call("GET", "/api/open", "", nil).Body.Bytes(), &out)
		if len(out.Windows) != 1 {
			t.Fatalf("windows = %+v", out.Windows)
		}
		f := ta.system(t).Front
		return [2]openWin{out.Windows[0], {f.App, f.Title}}
	}
	if got := seen(); got != [2]openWin{{"msedge", ""}, {"msedge", ""}} {
		t.Errorf("with the record off: %+v", got)
	}
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	if got := seen(); got != [2]openWin{{"CyberFocus", ""}, {"CyberFocus", ""}} {
		t.Errorf("with the record on: %+v", got)
	}
}

// Whether this copy is the newest is said outright, and only by a check that found it so.
func TestTheStateSaysWhetherThisCopyIsTheNewest(t *testing.T) {
	ut := newUpdTest(t)
	if ut.State().Newest {
		t.Error("the newest before anything was asked")
	}
	ut.release([]byte("the old program"), builtAt+60)
	ut.Check()
	if s := ut.State(); !s.Newest || s.Checked == 0 {
		t.Errorf("its own release is the one there: %+v", s)
	}
	// A check that got no answer knows nothing of it.
	ut.hub.status = 500
	ut.Check()
	if ut.State().Newest {
		t.Error("the newest after a check that was not answered")
	}
	// A newer release is there and is taken: this copy is no longer the newest.
	ut.hub.status = 0
	ut.Check()
	if !ut.State().Newest {
		t.Fatal("not the newest again after an answer")
	}
	ut.release([]byte("the new program"), builtAt+120)
	ut.Check()
	if s := ut.State(); s.Newest || !contains(s.Said, "Updated") {
		t.Errorf("a newer one was taken: %+v", s)
	}
}

// What a check said held for the token it was asked with: another token starts from nothing.
func TestANewTokenForgetsWhatTheLastCheckSaid(t *testing.T) {
	ut := newUpdTest(t)
	ut.release([]byte("the old program"), builtAt+60)
	ut.Check()
	if !ut.State().Newest {
		t.Fatal("not the newest after a check that found it so")
	}
	if err := ut.SetToken("github_pat_OTHERTEST"); err != nil {
		t.Fatal(err)
	}
	if s := ut.State(); s.Newest || s.Said != "" || s.Checked != 0 || !s.Token {
		t.Errorf("a new token, and the old answer still stands: %+v", s)
	}
}

func TestAReleaseSignedWithTheSpareKeyIsTaken(t *testing.T) {
	ut := newUpdTest(t)
	spare, sparePriv, _ := ed25519.GenerateKey(nil)
	ut.spare = []ed25519.PublicKey{spare}
	ut.priv = sparePriv
	ut.release([]byte("signed by the spare key"), builtAt+60)
	if said := ut.Check(); len(ut.ran) != 1 {
		t.Errorf("the spare key's release: %q", said)
	}
}
