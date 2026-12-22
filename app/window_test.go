package main

import (
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"
)

// Only a browser known to show a page in a window of its own is started that way. Any other gets the page as a tab.
func TestOnlyABrowserThatCanIsAskedForAWindowOfItsOwn(t *testing.T) {
	for exe, want := range map[string]bool{
		`C:\Program Files\Google\Chrome\Application\chrome.exe`:                         true,
		`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`:                  true,
		`C:\Users\Alex\AppData\Local\BraveSoftware\Brave-Browser\Application\BRAVE.EXE`: true,
		`C:\Program Files\Mozilla Firefox\firefox.exe`:                                  false,
		`C:\Windows\System32\notchrome.exe`:                                             false,
		`C:\Windows\System32\LaunchWinApp.exe`:                                          false,
		`chrome.exe`:                                                                    false, // a bare name could be any file of that name
		``:                                                                              false,
	} {
		if got := takesApp(exe); got != want {
			t.Errorf("takesApp(%q) = %v, want %v", exe, got, want)
		}
	}
}

// Windows keeps Edge in one of three places. The first that holds the file is taken, and a place Windows does not
// name is not looked for in the folder this happens to run in.
func TestEdgeIsFoundWhereWindowsKeepsIt(t *testing.T) {
	root := t.TempDir()
	places := map[string]string{"ProgramFiles(x86)": filepath.Join(root, "x86"), "ProgramFiles": filepath.Join(root, "pf"), "LOCALAPPDATA": filepath.Join(root, "local")}
	env := func(name string) string { return places[name] }
	put := func(base string) string {
		at := filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe")
		if err := os.MkdirAll(filepath.Dir(at), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(at, []byte("edge"), 0o700); err != nil {
			t.Fatal(err)
		}
		return at
	}
	if got := edge(env); got != "" {
		t.Errorf("with no Edge anywhere: %q", got)
	}
	// A folder of that name is no program.
	os.MkdirAll(filepath.Join(places["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"), 0o700)
	for _, name := range []string{"LOCALAPPDATA", "ProgramFiles"} {
		if want, got := put(places[name]), edge(env); got != want {
			t.Errorf("with Edge in %s: %q, want %q", name, got, want)
		}
	}
	os.Remove(filepath.Join(places["ProgramFiles(x86)"], "Microsoft", "Edge", "Application", "msedge.exe"))
	if want, got := put(places["ProgramFiles(x86)"]), edge(env); got != want {
		t.Errorf("with Edge in all three: %q, want %q", got, want)
	}
	t.Chdir(places["ProgramFiles"])
	if got := edge(func(string) string { return "" }); got != "" {
		t.Errorf("with no place named: %q", got)
	}
}

// The window is Edge's, in a profile that is CYBERFOCUS' own, whatever browser opens this person's links.
// Without Edge it is that browser's, when it can give one. Otherwise there is none, and the panel opens as a tab.
func TestTheWindowIsEdgesInAProfileOfDeepFocusOwn(t *testing.T) {
	const url = "http://127.0.0.1:47800/"
	dir := filepath.Join(t.TempDir(), "CYBERFOCUS")
	const edgeAt, chrome, aside = `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`, `C:\Program Files\Google\Chrome\Application\chrome.exe`, `C:\Users\Alex\AppData\Local\Aside\Application\Aside.exe`
	// The mark tells the panel that it runs in the program's own window, which is no browser of his and takes no extension.
	own := []string{"--app=" + url + "?window", "--user-data-dir=" + filepath.Join(dir, "window"), "--no-first-run", "--no-default-browser-check", "--no-proxy-server"}
	for _, c := range []struct {
		what            string
		dir, edge, link string
		exe             string
		args            []string
	}{
		{"Edge is there, the links go to Aside", dir, edgeAt, aside, edgeAt, own},
		{"Edge is there, the links go to Chrome", dir, edgeAt, chrome, edgeAt, own},
		{"no Edge, the links go to Chrome", dir, "", chrome, chrome, []string{"--app=" + url + "?app"}},
		{"no Edge, the links go to Aside", dir, "", aside, "", nil},
		{"no folder for a profile, the links go to Edge", "", edgeAt, edgeAt, edgeAt, []string{"--app=" + url + "?app"}},
		{"no folder for a profile, the links go to Aside", "", edgeAt, aside, "", nil},
	} {
		exe, args := windowBy(url, c.dir, c.edge, c.link)
		if exe != c.exe || !slices.Equal(args, c.args) {
			t.Errorf("%s: %q %q, want %q %q", c.what, exe, args, c.exe, c.args)
		}
	}
}

// servingApp puts the program's whole handler, routes included, behind a real listener.
func servingApp(t *testing.T) (*testApp, string) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	port := ln.Addr().(*net.TCPAddr).Port
	ta := &testApp{sys: &fakeSys{}, now: clock(day, "10:00:00"), dir: t.TempDir()}
	if ta.App, err = newApp(ta.dir, port, "b1", ta.sys, func() time.Time { return ta.now }); err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: handler([]byte(page), port, "b1", func() {}, ta.App)}
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })
	return ta, home(port)
}

// send is one request to that listener, as the panel sends it.
func send(t *testing.T, method, url, body string) *http.Response {
	t.Helper()
	req, _ := http.NewRequest(method, url, strings.NewReader(body))
	req.Header.Set("X-Deep-Focus-Api", "1")
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	return res
}

// The program counts how often it gave the panel's page to a window of its own, so a start can tell that the window
// it asked for shows the page. A browser's tab is not counted (an old one may load at any time), and neither is a
// look at who answers or a question to the program.
func TestTheProgramSaysHowOftenAWindowTookThePage(t *testing.T) {
	_, url := servingApp(t)
	if got, ok := shownAt(url); got != 0 || !ok {
		t.Fatalf("before any window came: %d, %v", got, ok)
	}
	look(url)
	send(t, "GET", url+"api/now", "")
	send(t, "POST", url, "")
	send(t, "GET", url, "")
	send(t, "GET", url+"?other", "")
	send(t, "HEAD", url+"?window", "")
	if got, ok := shownAt(url); got != 0 || !ok {
		t.Errorf("after a tab, a look and a question: %d, %v", got, ok)
	}
	send(t, "GET", url+"?window", "")
	send(t, "GET", url+"?app", "")
	if got, ok := shownAt(url); got != 2 || !ok {
		t.Errorf("after two windows: %d, %v", got, ok)
	}
	if got, ok := shownAt("http://127.0.0.1:" + strconv.Itoa(freePort(t)) + "/"); got != 0 || ok {
		t.Errorf("with nothing there: %d, %v", got, ok)
	}
}

// Until the program holds a copy of the lines, they may live in the browser's tab only, so the tab opens once more:
// its page hands them over as it loads. A computer nobody used the panel on has none to hand over.
func TestTheWindowWaitsUntilTheLinesWereHandedOver(t *testing.T) {
	ta, url := servingApp(t)
	if !handedOver(url) {
		t.Error("a computer nobody used: the window was held back")
	}
	send(t, "POST", url+"api/who", `{"name":"Alex"}`)
	if handedOver(url) {
		t.Error("somebody used the panel and no copy is kept: the window was not held back")
	}
	send(t, "POST", url+"api/state", `{"state":{"v":1}}`)
	if !handedOver(url) {
		t.Error("a copy is kept: the window was held back")
	}
	// A copy that cannot be read is none.
	os.WriteFile(ta.keptFile(), []byte("{half"), 0o600)
	if handedOver(url) {
		t.Error("the copy is damaged: the window was not held back")
	}
	if handedOver("http://127.0.0.1:" + strconv.Itoa(freePort(t)) + "/") {
		t.Error("nothing answers: the window was not held back")
	}
}

// The panel always opens: in a window of its own where one comes up, as the browser's tab in every other case.
func TestThePanelOpensAsATabWheneverTheWindowDoesNotComeUp(t *testing.T) {
	_, url := servingApp(t)
	tabs := 0
	tab := func() error { tabs++; return nil }
	// The window is started and shows the page.
	asked := 0
	if err := show(url, func() bool { asked++; send(t, "GET", url+"?window", ""); return true }, tab, 5*time.Second); err != nil || asked != 1 || tabs != 0 {
		t.Errorf("a window that came up: asked %d, tabs %d, %v", asked, tabs, err)
	}
	// The browser was started and shows nothing: a first-run page of its own, a policy, a broken copy.
	began := time.Now()
	if err := show(url, func() bool { return true }, tab, 300*time.Millisecond); err != nil || tabs != 1 {
		t.Errorf("a window that did not come up: tabs %d, %v", tabs, err)
	}
	if waited := time.Since(began); waited < 300*time.Millisecond || waited > 3*time.Second {
		t.Errorf("waited %v for the window", waited)
	}
	// The browser was started and shows nothing, and meanwhile an old tab of the panel loads: that is not the window.
	if err := show(url, func() bool { send(t, "GET", url, ""); return true }, tab, 300*time.Millisecond); err != nil || tabs != 2 {
		t.Errorf("a tab that loaded in place of the window: tabs %d, %v", tabs, err)
	}
	tabs = 1
	// No window can be had: the tab at once.
	began = time.Now()
	if err := show(url, func() bool { return false }, tab, 5*time.Second); err != nil || tabs != 2 || time.Since(began) > 3*time.Second {
		t.Errorf("no window to be had: tabs %d, %v, after %v", tabs, err, time.Since(began))
	}
	// What the tab fails with is said.
	if err := show(url, func() bool { return false }, func() error { return errors.New("no browser") }, time.Second); err == nil {
		t.Error("a tab that could not be opened was not said")
	}
}

// Somebody used the panel in a browser's tab and the program holds no copy of the lines: the tab opens once more,
// its page hands the lines over, and the window follows in the same start.
func TestTheTabOpensOnceMoreAndTheWindowFollowsIt(t *testing.T) {
	// The tab's page never hands anything over (an old copy of the panel, a page that does not load): no window.
	ta, url := servingApp(t)
	send(t, "POST", url+"api/who", `{"name":"Alex"}`)
	tabs, asked := 0, 0
	began := time.Now()
	if err := show(url, func() bool { asked++; return true }, func() error { tabs++; return nil }, 300*time.Millisecond); err != nil || tabs != 1 || asked != 0 {
		t.Errorf("nothing was handed over: tabs %d, asked %d, %v", tabs, asked, err)
	}
	if waited := time.Since(began); waited < 300*time.Millisecond || waited > 3*time.Second {
		t.Errorf("waited %v for the lines", waited)
	}
	// The tab's page loads and hands its lines over: the window is asked for, after that and once.
	page := func() error {
		tabs++
		send(t, "GET", url, "")
		go func() {
			time.Sleep(200 * time.Millisecond)
			send(t, "POST", url+"api/state", `{"state":{"v":1,"lines":[{"text":"Write the offer"}]}}`)
		}()
		return nil
	}
	tabs = 0
	window := func() bool {
		if asked++; !handedOver(url) {
			t.Error("the window was asked for before the lines were handed over")
		}
		send(t, "GET", url+"?window", "")
		return true
	}
	if err := show(url, window, page, 5*time.Second); err != nil || tabs != 1 || asked != 1 {
		t.Errorf("the lines were handed over: tabs %d, asked %d, %v", tabs, asked, err)
	}
	// From then on the window opens at once, and no tab.
	if err := show(url, window, page, 5*time.Second); err != nil || tabs != 1 || asked != 2 {
		t.Errorf("the next start: tabs %d, asked %d, %v", tabs, asked, err)
	}
	// The window follows the tab and shows nothing: the tab is open already, and is not opened twice.
	os.Remove(ta.keptFile())
	tabs, asked = 0, 0
	if err := show(url, func() bool { asked++; return true }, page, 400*time.Millisecond); err != nil || tabs != 1 || asked != 1 {
		t.Errorf("a window that did not come up after the tab: tabs %d, asked %d, %v", tabs, asked, err)
	}
	// A tab that cannot be opened is said, and nothing else is tried.
	os.Remove(ta.keptFile())
	asked = 0
	if err := show(url, func() bool { asked++; return true }, func() error { return errors.New("no browser") }, time.Second); err == nil || asked != 0 {
		t.Errorf("a tab that could not be opened: asked %d, %v", asked, err)
	}
}

// A start that cannot read the count has nothing to tell the window by. It asks for none and opens the tab: read as
// a count of nought, the next count it could read would have passed for a window that came up.
func TestAStartThatCannotCountOpensTheTab(t *testing.T) {
	heads := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/api/state":
			w.Write([]byte(`{"state":{"v":1}}`))
		case r.Method == http.MethodHead:
			if heads++; heads > 1 {
				w.Header().Set("X-Deep-Focus-Shown", "3")
			}
		}
	}))
	defer srv.Close()
	tabs, asked := 0, 0
	err := show(srv.URL+"/", func() bool { asked++; return true }, func() error { tabs++; return nil }, 300*time.Millisecond)
	if err != nil || tabs != 1 || asked != 0 {
		t.Errorf("tabs %d, windows asked for %d, %v", tabs, asked, err)
	}
}

// The check-in's window is small, in the panel's own profile, at its own address, and outside the gate.
func TestTheCheckinWindowIsSmallAndItsOwn(t *testing.T) {
	got := strings.Join(popArgs("http://127.0.0.1:47800/", `C:\data\window`), " ")
	for _, want := range []string{"--app=http://127.0.0.1:47800/checkin", `--user-data-dir=C:\data\window`, "--window-size=480,340", "--no-proxy-server"} {
		if !strings.Contains(got, want) {
			t.Errorf("%q is not in %q", want, got)
		}
	}
}
