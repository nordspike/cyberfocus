package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

const panelHost = "127.0.0.1:47800"

type testApp struct {
	*App
	sys *fakeSys
	now time.Time
	dir string
}

func newTestApp(t *testing.T, dir string) *testApp {
	t.Helper()
	ta := &testApp{sys: &fakeSys{front: Front{Name: "Cursor", ID: "c", Pid: 10}}, now: clock(day, "10:00:00"), dir: dir}
	a, err := newApp(dir, 47800, "b1", ta.sys, func() time.Time { return ta.now })
	if err != nil {
		t.Fatal(err)
	}
	ta.App = a
	// Tests start from a list without daily hours, unless they set some or keep a list of their own.
	if _, err := os.Stat(filepath.Join(dir, "rule.json")); err != nil {
		a.rule.From, a.rule.To = "", ""
	}
	a.wait = func(time.Duration) {}
	return ta
}

// tickAll takes one look and waits for the closes it started, the pids then in order.
func (ta *testApp) tickAll() {
	ta.Tick()
	ta.ends.Wait()
	slices.Sort(ta.sys.closed)
	slices.Sort(ta.sys.forced)
}

// call sends one request the way the panel does: to the one address, with the mark. A header set to "" is left out.
func (ta *testApp) call(method, path, body string, headers map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "http://"+panelHost+path, strings.NewReader(body))
	r.Host = panelHost
	r.Header.Set("X-Deep-Focus-Api", "1")
	for k, v := range headers {
		if v == "" {
			r.Header.Del(k)
		} else {
			r.Header.Set(k, v)
		}
	}
	w := httptest.NewRecorder()
	handler([]byte(page), 47800, "b1", func() {}, ta.App).ServeHTTP(w, r)
	return w
}

func (ta *testApp) state(t *testing.T) nowOut {
	t.Helper()
	w := ta.call("GET", "/api/now", "", nil)
	if w.Code != 200 {
		t.Fatalf("GET /api/now = %d: %s", w.Code, w.Body)
	}
	var out nowOut
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func (ta *testApp) block(t *testing.T, min int, goal string) {
	t.Helper()
	b, _ := json.Marshal(Focus{Until: ta.now.Add(time.Duration(min) * time.Minute).UnixMilli(), Goal: goal})
	if w := ta.call("POST", "/api/focus", string(b), nil); w.Code != 200 {
		t.Fatalf("POST /api/focus = %d: %s", w.Code, w.Body)
	}
}

var fromExt = map[string]string{"Origin": extOrigin}

func TestTheApiAnswersOnlyThePanelAndTheExtension(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	for name, c := range map[string]struct {
		method, path string
		headers      map[string]string
		want         int
	}{
		"the panel":                    {"GET", "/api/now", nil, 200},
		"the panel, with its origin":   {"GET", "/api/now", map[string]string{"Origin": "http://" + panelHost}, 200},
		"no mark":                      {"GET", "/api/now", map[string]string{"X-Deep-Focus-Api": ""}, 403},
		"a page elsewhere":             {"GET", "/api/now", map[string]string{"Origin": "https://evil.example"}, 403},
		"another extension":            {"GET", "/api/now", map[string]string{"Origin": "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}, 403},
		"a page asking leave first":    {"OPTIONS", "/api/now", map[string]string{"X-Deep-Focus-Api": "", "Origin": "https://evil.example"}, 403},
		"the week, without the mark":   {"GET", "/api/record/days?from=2026-12-07&to=2026-12-13", map[string]string{"X-Deep-Focus-Api": ""}, 403},
		"tabs, not from the extension": {"POST", "/api/tabs", nil, 403},
		"a route that is not there":    {"GET", "/api/nothing", nil, 404},
		"a wrong method":               {"GET", "/api/focus", nil, 405},
	} {
		w := ta.call(c.method, c.path, "{}", c.headers)
		if w.Code != c.want {
			t.Errorf("%s: %d, want %d", name, w.Code, c.want)
		}
		if w.Header().Get("Access-Control-Allow-Origin") != "" {
			t.Errorf("%s: leave was given to another origin", name)
		}
	}
	r := httptest.NewRequest("GET", "http://evil.example/api/now", nil)
	r.Header.Set("X-Deep-Focus-Api", "1")
	w := httptest.NewRecorder()
	handler([]byte(page), 47800, "b1", func() {}, ta.App).ServeHTTP(w, r)
	if w.Code != 403 {
		t.Errorf("under another name: %d", w.Code)
	}
}

func TestABlockClosesUntilItsEnd(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	if ta.state(t).Closed {
		t.Fatal("closed before any block")
	}
	ta.block(t, 50, "  Write the\noffer  ")
	s := ta.state(t)
	if !s.Closed || s.Why != "block" || s.Until != ta.now.Add(50*time.Minute).UnixMilli() || s.Goal != "Write the offer" {
		t.Errorf("in a block: %+v", s)
	}
	ta.now = ta.now.Add(51 * time.Minute)
	if ta.state(t).Closed {
		t.Error("still closed after the block's end")
	}
	// A block's end only moves later. Ended early, the sites stay closed until the end it was started with.
	ta.block(t, 50, "x")
	end := ta.now.Add(50 * time.Minute).UnixMilli()
	ta.call("POST", "/api/focus", `{"until":0}`, nil)
	if s := ta.state(t); !s.Closed || s.Until != end || s.Goal != "" {
		t.Errorf("after the block was ended early: %+v", s)
	}
	ta.block(t, 10, "y")
	if s := ta.state(t); s.Until != end || s.Goal != "y" {
		t.Errorf("after a shorter block was asked for: %+v", s)
	}
	ta.block(t, 65, "z")
	if s := ta.state(t); s.Until != ta.now.Add(65*time.Minute).UnixMilli() || s.Goal != "z" {
		t.Errorf("after the block grew: %+v", s)
	}
	ta.now = ta.now.Add(66 * time.Minute)
	if ta.state(t).Closed {
		t.Error("still closed after the grown block's end")
	}
	far, _ := json.Marshal(Focus{Until: ta.now.Add(9 * time.Hour).UnixMilli()})
	if w := ta.call("POST", "/api/focus", string(far), nil); w.Code != 400 {
		t.Errorf("a nine-hour block was taken: %d", w.Code)
	}
	if w := ta.call("POST", "/api/focus", `not json`, nil); w.Code != 400 {
		t.Errorf("a broken request was taken: %d", w.Code)
	}
}

func TestABlockOutlivesARestartOfTheProgram(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	ta.block(t, 50, "the offer")
	if s := newTestApp(t, dir).state(t); !s.Closed || s.Goal != "the offer" {
		t.Errorf("after a restart: %+v", s)
	}
}

func TestTheListOnlyGrowsWhileClosed(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	first := ta.state(t).Rule
	if len(first.Sites) == 0 || first.Sites[0] != "youtube.com" {
		t.Fatalf("a new computer starts with %v", first.Sites)
	}
	ta.block(t, 50, "x")
	fewer, _ := json.Marshal(Rule{Sites: first.Sites[1:]})
	w := ta.call("POST", "/api/rule", string(fewer), nil)
	if w.Code != 409 || !strings.Contains(w.Body.String(), "closed") {
		t.Fatalf("a site was taken off in a block: %d %s", w.Code, w.Body)
	}
	if got := ta.state(t).Rule.Sites; len(got) != len(first.Sites) {
		t.Fatalf("the list changed: %v", got)
	}
	more, _ := json.Marshal(Rule{Sites: append([]string{"https://www.reddit.com/r/all"}, first.Sites...), Apps: []string{"Spotify.app"}, From: "22:00", To: "17:00"})
	if w := ta.call("POST", "/api/rule", string(more), nil); w.Code != 200 {
		t.Fatalf("a site could not be added in a block: %d %s", w.Code, w.Body)
	}
	if got := ta.state(t).Rule; got.Sites[0] != "reddit.com" || got.Apps[0] != "Spotify" || got.From != "22:00" {
		t.Errorf("the rule after adding: %+v", got)
	}
	if w := ta.call("POST", "/api/rule", `{"sites":[],"from":"22:00"}`, nil); w.Code != 400 {
		t.Errorf("half an hour range was taken: %d", w.Code)
	}
	// After the block, at 11:00, the hours 22:00 to 17:00 still close: nothing comes off.
	ta.now = ta.now.Add(time.Hour)
	if w := ta.call("POST", "/api/rule", string(fewer), nil); w.Code != 409 {
		t.Errorf("a site was taken off in the closed hours: %d", w.Code)
	}
	// At 18:00 nothing is closed, and the list is his to cut.
	ta.now = clock(day, "18:00:00")
	if w := ta.call("POST", "/api/rule", string(fewer), nil); w.Code != 200 {
		t.Fatalf("a site could not be taken off while open: %d %s", w.Code, w.Body)
	}
	if got := newTestApp(t, dir).state(t).Rule; len(got.Sites) != len(first.Sites)-1 || got.From != "" {
		t.Errorf("the saved rule: %+v", got)
	}
}

func TestTabsOnClosedSitesAreSentBack(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	body := `{"browser":"Brave","front":{"host":"www.youtube.com","path":"/watch","title":"A video"},
		"tabs":[{"id":1,"host":"www.youtube.com"},{"id":2,"host":"claude.ai"},{"id":3,"host":"clips.twitch.tv"},{"id":4,"host":"127.0.0.1"}]}`
	var out tabsOut
	w := ta.call("POST", "/api/tabs", body, fromExt)
	if json.Unmarshal(w.Body.Bytes(), &out); w.Code != 200 || out.Closed || len(out.Close) != 0 {
		t.Fatalf("while open: %d %+v", w.Code, out)
	}
	ta.block(t, 50, "x")
	w = ta.call("POST", "/api/tabs", body, fromExt)
	out = tabsOut{}
	json.Unmarshal(w.Body.Bytes(), &out)
	if w.Code != 200 || !out.Closed || len(out.Close) != 2 || out.Close[0] != (closeTab{1, "youtube.com"}) || out.Close[1] != (closeTab{3, "twitch.tv"}) {
		t.Fatalf("in a block: %d %+v", w.Code, out)
	}
	if heard := ta.state(t).Heard["Brave"]; heard != ta.now.UnixMilli() {
		t.Errorf("the extension was heard at %d", heard)
	}
}

func TestTheFrontTabGoesIntoTheRecord(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	if w := ta.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 200 {
		t.Fatalf("switching on: %d %s", w.Code, w.Body)
	}
	if !ta.state(t).Record.On {
		t.Fatal("the record is not on")
	}
	ta.now = ta.now.Add(5 * time.Second)
	ta.call("POST", "/api/tabs", `{"browser":"Brave","front":{"host":"mail.google.com","path":"/mail/?q=secret","title":"Inbox"},"tabs":[]}`, fromExt)
	ls := fileLines(t, filepath.Join(ta.dir, "record"), day)
	last := ls[len(ls)-1]
	if last.K != "tab" || last.Host != "mail.google.com" || last.Path != "/mail/" || last.Browser != "Brave" {
		t.Errorf("the tab line = %+v", last)
	}
	ta.call("POST", "/api/record/state", `{"pause":15}`, nil)
	if got := ta.state(t).Record.Paused; got != ta.now.Add(15*time.Minute).UnixMilli() {
		t.Errorf("paused until %d", got)
	}
	ta.call("POST", "/api/record/state", `{"resume":true}`, nil)
	ta.call("POST", "/api/record/state", `{"private":["bank.example","Messages"]}`, nil)
	if s := ta.state(t); s.Record.Paused != 0 || len(s.Private) != 2 {
		t.Errorf("after resume and the private list: %+v, %v", s.Record, s.Private)
	}
	ta.call("POST", "/api/record/state", `{"on":false}`, nil)
	if ta.state(t).Record.On {
		t.Error("the record is still on")
	}
}

func TestTheRouteTellsOneProfilesWordFromAnothers(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.sys.front = Front{Name: "Brave Browser", ID: "com.brave.Browser", Pid: 11}
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	// How many times the record says "site not known" after the browser said this and stayed in front.
	blanks := func(body string) (n int) {
		ta.now = ta.now.Add(10 * time.Second)
		if w := ta.call("POST", "/api/tabs", body, fromExt); w.Code != 200 {
			t.Fatalf("POST /api/tabs = %d: %s", w.Code, w.Body)
		}
		ta.now = ta.now.Add(10 * time.Second)
		ta.rec.Look(ta.now, ta.sys)
		for _, l := range fileLines(t, filepath.Join(ta.dir, "record"), day) {
			if l.K == "tab" && l.Host == "" {
				n++
			}
		}
		return n
	}
	was := blanks(`{"browser":"Brave","front":{"host":"claude.ai","path":"/","title":"Claude","win":7},"wins":[7],"tabs":[]}`)
	for i := 0; i < 2; i++ {
		if got := blanks(`{"browser":"Brave","front":null,"wins":[31,32],"tabs":[]}`); got != was {
			t.Fatalf("another profile, seeing no window of its own in front, blanked the site: %d, was %d", got, was)
		}
	}
	if got := blanks(`{"browser":"Brave","front":null,"wins":[7,8],"tabs":[]}`); got != was+1 {
		t.Errorf("the profile's own word was not taken: %d, was %d", got, was)
	}
}

func TestTheWeekIsServed(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.call("POST", "/api/record/state", `{"on":true}`, nil)
	for i := 0; i < 120; i++ {
		ta.now = ta.now.Add(5 * time.Second)
		ta.Tick()
	}
	w := ta.call("GET", "/api/record/days?from=2026-12-07&to=2026-12-13", "", nil)
	var out struct{ Days []Day }
	if json.Unmarshal(w.Body.Bytes(), &out); w.Code != 200 || len(out.Days) != 7 {
		t.Fatalf("the week: %d, %d days", w.Code, len(out.Days))
	}
	if tue := out.Days[1]; tue.Day != day || tue.Secs["active"] != 600 || share(tue.Apps, "Cursor") != 600 {
		t.Errorf("Tuesday = %v, apps %+v", tue.Secs, tue.Apps)
	}
	if w := ta.call("GET", "/api/record/days?from=x&to=y", "", nil); w.Code != 400 {
		t.Errorf("dates that are none: %d", w.Code)
	}
}

func TestListedAppsAreClosedOnlyWhileClosed(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"Spotify", "com.valvesoftware.steam"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	ta.sys.running = []Front{
		{Name: "Spotify", ID: "com.spotify.client", Pid: 77}, {Name: "Notes", ID: "com.apple.Notes", Pid: 78},
		{Name: "Steam", ID: "com.valvesoftware.steam", Pid: 79}, {Name: "Spotify", ID: "x", Pid: os.Getpid()}, {Name: "Spotify", ID: "x", Pid: 1},
	}
	ta.Tick()
	if len(ta.sys.closed) != 0 {
		t.Fatalf("apps were closed while open: %v", ta.sys.closed)
	}
	ta.block(t, 50, "x")
	ta.tickAll()
	if len(ta.sys.closed) != 2 || ta.sys.closed[0] != 77 || ta.sys.closed[1] != 79 {
		t.Errorf("closed in a block: %v", ta.sys.closed)
	}
}

// The panel's own window is a browser's (window.go). A person may put that browser on the list of apps, to keep
// himself out of it: the copy of it that shows the panel is then left alone, or every block would close its own screen.
func TestTheBrowserThatShowsThePanelIsNeverAskedToEnd(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"msedge", "notepad"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	for pid := 501; pid <= 505; pid++ {
		ta.sys.running = append(ta.sys.running, Front{Name: "msedge", ID: "msedge.exe", Pid: pid})
	}
	ta.sys.running[3] = Front{Name: "notepad", ID: "notepad.exe", Pid: 504}
	ta.sys.wins = []Front{
		{Name: "msedge", ID: "msedge.exe", Pid: 501, Title: "12 min · Write the offer · CYBERFOCUS"},
		{Name: "msedge", ID: "msedge.exe", Pid: 502, Title: "News - Personal - Microsoft Edge"},
		// A program that is no browser gains nothing by the name.
		{Name: "notepad", ID: "notepad.exe", Pid: 504, Title: "Today · CYBERFOCUS"},
		// Nor does a browser that shows the panel as one of its tabs: it adds its own name, and it is the one he listed.
		{Name: "msedge", ID: "msedge.exe", Pid: 505, Title: "Today · CYBERFOCUS - Personal - Microsoft Edge"},
	}
	ta.block(t, 50, "Write the offer")
	ta.tickAll()
	if !slices.Equal(ta.sys.closed, []int{502, 503, 504, 505}) {
		t.Errorf("asked to end: %v, want all but the window of the panel (501)", ta.sys.closed)
	}
	// A window that was just opened is named by the address it was opened with until the page's own title is there.
	ta.sys.closed = nil
	ta.sys.wins = append(ta.sys.wins, Front{Name: "msedge", ID: "msedge.exe", Pid: 503, Title: "127.0.0.1:47800/?window"},
		Front{Name: "notepad", ID: "notepad.exe", Pid: 504, Title: "127.0.0.1:47800/?window"},
		Front{Name: "msedge", ID: "msedge.exe", Pid: 505, Title: "127.0.0.1:47800/?window - Personal - Microsoft Edge"})
	ta.tickAll()
	if !slices.Equal(ta.sys.closed, []int{502, 504, 505}) {
		t.Errorf("while the window loads: %v, want it left alone too (503)", ta.sys.closed)
	}
	// The windows go: nothing is left to spare.
	ta.sys.closed, ta.sys.wins = nil, ta.sys.wins[1:4]
	ta.tickAll()
	if !slices.Equal(ta.sys.closed, []int{501, 502, 503, 504, 505}) {
		t.Errorf("without the window: %v", ta.sys.closed)
	}
}

func TestTheClosedPage(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	ta.block(t, 50, `Write <b>the</b> offer`)
	w := ta.call("GET", "/closed?site=www.youtube.com", "", map[string]string{"X-Deep-Focus-Api": ""})
	body := w.Body.String()
	if w.Code != 200 || !strings.Contains(body, "youtube.com is closed") || !strings.Contains(body, "10:50") {
		t.Fatalf("the closed page: %d %s", w.Code, body)
	}
	// Nordspike's N stands over the words, drawn in the page itself: nothing is fetched for it.
	if !strings.Contains(body, `<svg viewBox="-1.57 -12.5 65 65" aria-hidden="true"><path fill="#fff" d="M0 0L4 0L4 40L0 40ZM57.86 -4.94`) || strings.Contains(body, "<img") {
		t.Error("the closed page does not carry the N")
	}
	if !strings.Contains(body, "Write &lt;b&gt;the&lt;/b&gt; offer") || strings.Contains(body, "<b>the") {
		t.Error("the step's words are not made safe")
	}
	if csp := w.Header().Get("Content-Security-Policy"); !strings.Contains(csp, "default-src 'none'") || !strings.Contains(csp, "frame-ancestors 'none'") {
		t.Errorf("Content-Security-Policy = %q", csp)
	}
	w = ta.call("GET", `/closed?site=%3Cscript%3Ealert(1)%3C/script%3E`, "", nil)
	if strings.Contains(w.Body.String(), "<script") {
		t.Error("a made-up site name reached the page as markup")
	}
	ta.now = ta.now.Add(time.Hour)
	if body := ta.call("GET", "/closed?site=youtube.com", "", nil).Body.String(); !strings.Contains(body, "open again") {
		t.Errorf("after the block: %s", body)
	}
}

func TestADamagedRuleFileKeepsTheStarterListAndTheFile(t *testing.T) {
	dir := t.TempDir()
	os.WriteFile(filepath.Join(dir, "rule.json"), []byte("{half"), 0o600)
	ta := newTestApp(t, dir)
	if s := ta.state(t); len(s.Rule.Sites) == 0 || !s.RuleDamaged {
		t.Errorf("with a damaged file: %+v", s)
	}
	if kept, _ := filepath.Glob(filepath.Join(dir, "rule.json.damaged*")); len(kept) != 1 {
		t.Errorf("the damaged file was not set aside: %v", kept)
	}
}
