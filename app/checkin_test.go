package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// checkApp is the program with the record on, the pictures switched on by the person (a new computer starts without
// them, 22 Dec) and somebody at work, and the pop-ups it asked for counted.
type checkApp struct {
	*testApp
	pops []bool // each pop-up asked for, with whether it was to sound
}

func newCheckApp(t *testing.T) *checkApp {
	t.Helper()
	c := &checkApp{testApp: newTestApp(t, t.TempDir())}
	c.pop = func(sound bool) { c.pops = append(c.pops, sound) }
	if w := c.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 200 {
		t.Fatalf("record on: %d %s", w.Code, w.Body)
	}
	if w := c.call("POST", "/api/checkin", `{"set":{"on":true,"every":30,"show":"window","shots":true,"keep":14}}`, nil); w.Code != 200 {
		t.Fatalf("pictures on: %d %s", w.Code, w.Body)
	}
	c.Tick()
	return c
}

// after moves the clock on and looks, a look every minute as the hours pass.
func (c *checkApp) after(d time.Duration) {
	for end := c.now.Add(d); c.now.Before(end); {
		c.now = c.now.Add(min(time.Minute, end.Sub(c.now)))
		c.Tick()
	}
}

func (c *checkApp) check(t *testing.T, method, body string) (int, checkOut) {
	t.Helper()
	w := c.call(method, "/api/checkin", body, nil)
	var out checkOut
	json.Unmarshal(w.Body.Bytes(), &out)
	return w.Code, out
}

func TestEveryHalfHourOfWorkAsksOnceAndKeepsAPicture(t *testing.T) {
	c := newCheckApp(t)
	c.after(29 * time.Minute)
	if got := c.state(t).Checkin; got != nil || len(c.pops) != 0 || len(c.sys.shots) != 0 {
		t.Fatalf("before the half hour: %+v, pops %v, shots %v", got, c.pops, c.sys.shots)
	}
	c.after(time.Minute)
	got := c.state(t).Checkin
	if got == nil || got.Due != c.now.UnixMilli() || got.Since != c.now.Add(-30*time.Minute).UnixMilli() || !got.Shot {
		t.Fatalf("at the half hour: %+v", got)
	}
	want := filepath.Join(c.dir, "shots", "2026-12-08", "10-30.jpg")
	if len(c.sys.shots) != 1 || c.sys.shots[0] != want || len(c.pops) != 1 || c.pops[0] {
		t.Errorf("shots %v, pops %v", c.sys.shots, c.pops)
	}
	if info, err := os.Stat(want); err != nil || info.Mode().Perm() != 0o600 {
		t.Errorf("the picture's file: %v %v", info, err)
	}
	// Unanswered, it is asked once and not again, and no second picture is taken for the same question.
	c.after(40 * time.Minute)
	if len(c.pops) != 1 || len(c.sys.shots) != 1 || c.state(t).Checkin.Due != got.Due {
		t.Errorf("unanswered: pops %v, shots %v", c.pops, c.sys.shots)
	}
}

func TestTheAnswerIsALineOfTheRecordAndOfItsDay(t *testing.T) {
	c := newCheckApp(t)
	c.after(30 * time.Minute)
	if code, _ := c.check(t, "POST", `{"text":"   "}`); code != 400 {
		t.Errorf("an empty answer = %d", code)
	}
	if code, _ := c.check(t, "POST", `{"text":"  Wrote the roofer's\n offer  "}`); code != 200 {
		t.Fatalf("answer = %d", code)
	}
	if c.state(t).Checkin != nil {
		t.Error("answered, and still asked")
	}
	days, err := c.rec.Days(day, day, c.now)
	if err != nil || len(days) != 1 || len(days[0].Notes) != 1 {
		t.Fatalf("days: %+v %v", days, err)
	}
	n := days[0].Notes[0]
	if n.Text != "Wrote the roofer's offer" || n.At != c.now.Unix() || n.From != c.now.Add(-30*time.Minute).Unix() {
		t.Errorf("the note: %+v", n)
	}
	// The next half hour counts from the answer.
	c.after(29 * time.Minute)
	if c.state(t).Checkin != nil {
		t.Error("asked again before half an hour had passed since the answer")
	}
	c.after(time.Minute)
	if got := c.state(t).Checkin; got == nil || got.Since != n.At*1000 {
		t.Errorf("the second question: %+v", got)
	}
	// Skipped, nothing is written and the count begins anew.
	if code, _ := c.check(t, "POST", `{"skip":true}`); code != 200 || c.state(t).Checkin != nil {
		t.Errorf("skip = %d", code)
	}
	if days, _ = c.rec.Days(day, day, c.now); len(days[0].Notes) != 1 {
		t.Errorf("after a skip: %+v", days[0].Notes)
	}
	// An answer nobody was asked for is refused.
	if code, _ := c.check(t, "POST", `{"text":"Out of turn"}`); code != 409 {
		t.Errorf("an answer with no question = %d", code)
	}
}

func TestNobodyIsAskedWhoIsNotAtWorkOrNotRecorded(t *testing.T) {
	// Away from the keys: no question, no picture, and the half hour begins when he is back.
	c := newCheckApp(t)
	c.sys.idle = 10 * time.Minute
	c.after(45 * time.Minute)
	if c.state(t).Checkin != nil || len(c.sys.shots) != 0 {
		t.Errorf("idle: %+v, shots %v", c.state(t).Checkin, c.sys.shots)
	}
	c.sys.idle = 0
	c.after(25 * time.Minute)
	if c.state(t).Checkin != nil {
		t.Error("asked 25 minutes after coming back")
	}
	// In a pause of the record: neither.
	c.call("POST", "/api/record/state", `{"pause":60}`, nil)
	c.after(45 * time.Minute)
	if c.state(t).Checkin != nil || len(c.sys.shots) != 0 || len(c.pops) != 0 {
		t.Errorf("paused: %+v, shots %v", c.state(t).Checkin, c.sys.shots)
	}
	// With the record off: neither.
	c.call("POST", "/api/record/state", `{"resume":true}`, nil)
	c.call("POST", "/api/record/state", `{"on":false}`, nil)
	c.after(45 * time.Minute)
	if c.state(t).Checkin != nil || len(c.sys.shots) != 0 {
		t.Errorf("record off: %+v, shots %v", c.state(t).Checkin, c.sys.shots)
	}
}

func TestNoPictureIsTakenOfWhatTheRecordLeavesOut(t *testing.T) {
	for name, front := range map[string]Front{
		"a private app":            {Name: "1Password", ID: "com.1password.1password", Pid: 3},
		"a private window by name": {Name: "Aside", ID: "aside.exe", Title: "New InPrivate tab - Aside", Pid: 4},
		"an incognito window":      {Name: "Chrome", ID: "chrome.exe", Title: "Bank - Google Chrome (Incognito)", Pid: 5},
	} {
		c := newCheckApp(t)
		c.call("POST", "/api/record/state", `{"private":["1Password"]}`, nil)
		c.sys.front = front
		c.after(30 * time.Minute)
		got := c.state(t).Checkin
		if got == nil || got.Shot || len(c.sys.shots) != 0 {
			t.Errorf("%s: %+v, shots %v", name, got, c.sys.shots)
		}
	}
	// A picture that fails leaves the question, and says nothing of a picture.
	c := newCheckApp(t)
	c.sys.noShot = os.ErrPermission
	c.after(30 * time.Minute)
	if got := c.state(t).Checkin; got == nil || got.Shot {
		t.Errorf("a failed picture: %+v", got)
	}
}

func TestInABlockTheQuestionWaitsForItsEndAndThePictureDoesNot(t *testing.T) {
	c := newCheckApp(t)
	c.after(20 * time.Minute)
	c.call("POST", "/api/focus", `{"until":`+itoa(int(c.now.Add(50*time.Minute).UnixMilli()))+`,"goal":"One step"}`, nil)
	c.after(15 * time.Minute)
	if c.state(t).Checkin != nil || len(c.pops) != 0 || len(c.sys.shots) != 1 {
		t.Errorf("in the block: %+v, pops %v, shots %v", c.state(t).Checkin, c.pops, c.sys.shots)
	}
	c.after(40 * time.Minute)
	if got := c.state(t).Checkin; got == nil || len(c.pops) != 1 {
		t.Errorf("after the block: %+v, pops %v", got, c.pops)
	}
}

func TestTheSettingsAreKeptAndDecideHowItIsAsked(t *testing.T) {
	c := newCheckApp(t)
	code, out := c.check(t, "GET", "")
	if code != 200 || !out.Set.On || out.Set.Every != 30 || out.Set.Show != "window" || !out.Set.Shots || out.Set.Keep != 14 {
		t.Fatalf("to begin with: %d %+v", code, out.Set)
	}
	for _, bad := range []string{`{"set":{"on":true,"every":3,"show":"window","shots":true,"keep":14}}`, `{"set":{"on":true,"every":30,"show":"siren","shots":true,"keep":14}}`,
		`{"set":{"on":true,"every":30,"show":"quiet","shots":true,"keep":0}}`} {
		if code, _ := c.check(t, "POST", bad); code != 400 {
			t.Errorf("%s = %d", bad, code)
		}
	}
	if code, out = c.check(t, "POST", `{"set":{"on":true,"every":15,"show":"sound","shots":false,"keep":7}}`); code != 200 || out.Set.Every != 15 {
		t.Fatalf("set: %d %+v", code, out.Set)
	}
	kept, _ := os.ReadFile(filepath.Join(c.dir, "checkin.json"))
	if !strings.Contains(string(kept), `"every": 15`) {
		t.Errorf("the file: %s", kept)
	}
	c.after(15 * time.Minute)
	if got := c.state(t).Checkin; got == nil || got.Shot || len(c.sys.shots) != 0 || len(c.pops) != 1 || !c.pops[0] {
		t.Errorf("a quarter of an hour, with a sound and no picture: %+v, pops %v, shots %v", got, c.pops, c.sys.shots)
	}
	c.check(t, "POST", `{"skip":true}`)
	// Quiet: the panel shows the question, and nothing pops up.
	c.check(t, "POST", `{"set":{"on":true,"every":15,"show":"quiet","shots":false,"keep":7}}`)
	c.after(15 * time.Minute)
	if c.state(t).Checkin == nil || len(c.pops) != 1 {
		t.Errorf("quiet: %+v, pops %v", c.state(t).Checkin, c.pops)
	}
	// Off: nothing at all.
	c.check(t, "POST", `{"set":{"on":false,"every":15,"show":"quiet","shots":true,"keep":7}}`)
	c.after(time.Hour)
	if c.state(t).Checkin != nil || len(c.sys.shots) != 0 {
		t.Errorf("off: %+v, shots %v", c.state(t).Checkin, c.sys.shots)
	}
}

func TestThePicturesAreListedGivenAndThrownAwayOnThisComputerOnly(t *testing.T) {
	c := newCheckApp(t)
	c.after(30 * time.Minute)
	c.check(t, "POST", `{"skip":true}`)
	c.after(30 * time.Minute)
	_, out := c.check(t, "GET", "")
	if out.Shots.Count != 2 || out.Shots.Bytes != 18 {
		t.Fatalf("count: %+v", out.Shots)
	}
	w := c.call("GET", "/api/shots?day=2026-12-08", "", nil)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"10-30"`) || !strings.Contains(w.Body.String(), `"11-00"`) {
		t.Fatalf("the day's list: %d %s", w.Code, w.Body)
	}
	if w = c.call("GET", "/api/shot?day=2026-12-08&name=10-30", "", nil); w.Code != 200 || !strings.Contains(w.Body.String(), `"image/jpeg"`) {
		t.Errorf("one picture: %d %s", w.Code, w.Body)
	}
	for _, q := range []string{"day=2026-12-08&name=..%2F..%2Fcrm", "day=..&name=10-30", "day=2026-12-08&name=09-00"} {
		if w = c.call("GET", "/api/shot?"+q, "", nil); w.Code == 200 {
			t.Errorf("%s was given", q)
		}
	}
	// A picture needs the panel's mark like every route.
	if w = c.call("GET", "/api/shot?day=2026-12-08&name=10-30", "", map[string]string{"X-Deep-Focus-Api": ""}); w.Code != 403 {
		t.Errorf("without the mark = %d", w.Code)
	}
	// Pictures older than the days kept go when the next one is taken.
	old := filepath.Join(c.dir, "shots", "2026-11-20")
	os.MkdirAll(old, 0o700)
	os.WriteFile(filepath.Join(old, "09-00.jpg"), []byte("old"), 0o600)
	c.check(t, "POST", `{"skip":true}`)
	c.after(30 * time.Minute)
	if _, err := os.Stat(old); !os.IsNotExist(err) {
		t.Errorf("the old day is still there: %v", err)
	}
	// Thrown away at a word, all of them.
	if code, out := c.check(t, "POST", `{"clear":true}`); code != 200 || out.Shots.Count != 0 {
		t.Errorf("clear: %d %+v", code, out.Shots)
	}
	if left, _ := os.ReadDir(filepath.Join(c.dir, "shots")); len(left) != 0 {
		t.Errorf("left: %v", left)
	}
}

func TestNoPictureOfAPrivateSiteOrOfAWindowTheExtensionCannotSee(t *testing.T) {
	chrome := Front{Name: "Google Chrome", ID: "com.google.Chrome", Pid: 7}
	key := browserKey(chrome.ID, chrome.Name)
	// A site on the private list, in an ordinary window.
	c := newCheckApp(t)
	c.call("POST", "/api/record/state", `{"private":["bank.example"]}`, nil)
	c.sys.front = chrome
	c.Tick()
	c.after(29*time.Minute + 30*time.Second)
	c.rec.Tab(c.now, key, Tab{Host: "www.bank.example", Title: "Accounts", Win: 1})
	c.after(30 * time.Second)
	if got := c.state(t).Checkin; got == nil || got.Shot || len(c.sys.shots) != 0 {
		t.Errorf("a private site: %+v, shots %v", got, c.sys.shots)
	}
	// A browser in front whose extension sees no window of its own in front: a private window.
	c = newCheckApp(t)
	c.sys.front = chrome
	c.Tick()
	c.rec.Tab(c.now, key, Tab{Host: "news.example", Win: 1})
	c.rec.Away(c.now, key, []int{1})
	c.after(30 * time.Minute)
	if got := c.state(t).Checkin; got == nil || got.Shot || len(c.sys.shots) != 0 {
		t.Errorf("a window the extension cannot see: %+v, shots %v", got, c.sys.shots)
	}
	// An ordinary site in an ordinary window is pictured.
	c = newCheckApp(t)
	c.sys.front = chrome
	c.Tick()
	c.rec.Tab(c.now, key, Tab{Host: "news.example", Win: 1})
	c.after(30 * time.Minute)
	if got := c.state(t).Checkin; got == nil || !got.Shot {
		t.Errorf("an ordinary site: %+v", got)
	}
}

func TestAnAnswerThatCannotBeWrittenLeavesTheQuestion(t *testing.T) {
	c := newCheckApp(t)
	c.after(30 * time.Minute)
	c.call("POST", "/api/record/state", `{"on":false}`, nil)
	if code, _ := c.check(t, "POST", `{"text":"Wrote the offer"}`); code != 500 {
		t.Errorf("with the record off = %d", code)
	}
	if c.state(t).Checkin == nil {
		t.Fatal("the question went with an answer that was not kept")
	}
	c.call("POST", "/api/record/state", `{"on":true}`, nil)
	if code, _ := c.check(t, "POST", `{"text":"Wrote the offer"}`); code != 200 || c.state(t).Checkin != nil {
		t.Errorf("with the record on again = %d", code)
	}
	if days, _ := c.rec.Days(day, day, c.now); len(days[0].Notes) != 1 {
		t.Errorf("notes: %+v", days[0].Notes)
	}
}

func TestSleepIsNotWorkAndAShortRestDoesNotStartTheCountAnew(t *testing.T) {
	// The lid closed for eight hours: nothing is asked on waking, and the half hour begins there.
	c := newCheckApp(t)
	c.after(20 * time.Minute)
	c.now = c.now.Add(8 * time.Hour)
	c.Tick()
	woke := c.now
	if c.state(t).Checkin != nil || len(c.sys.shots) != 0 {
		t.Fatalf("on waking: %+v, shots %v", c.state(t).Checkin, c.sys.shots)
	}
	c.after(30 * time.Minute)
	if got := c.state(t).Checkin; got == nil || got.Since != woke.UnixMilli() {
		t.Errorf("half an hour after waking: %+v, woke %d", got, woke.UnixMilli())
	}
	// Five minutes away from the keys are not work, and do not start the count anew.
	c = newCheckApp(t)
	began := c.now
	c.after(20 * time.Minute)
	c.sys.idle = 4 * time.Minute
	c.after(5 * time.Minute)
	c.sys.idle = 0
	c.after(9 * time.Minute)
	if c.state(t).Checkin != nil {
		t.Error("asked after 29 minutes of work")
	}
	c.after(time.Minute)
	if got := c.state(t).Checkin; got == nil || got.Since != began.UnixMilli() {
		t.Errorf("after 30 minutes of work with a rest in them: %+v", got)
	}
}
