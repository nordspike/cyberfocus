package main

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// A window of its own. A browser of the Chromium family shows a page without tabs or an address field when it is
// started with --app. Windows carries one, Edge, so the window is Edge's whatever browser this person opens links
// with, in a profile that is Deep Focus' own: the lines live in Deep Focus' folder, and no browser's own data,
// extensions or sign-in come into it. The extension stays in the browsers it closes sites in, and talks to the program.

// How long a window that was asked for gets to show the page before the tab opens in its place.
const windowIn = 20 * time.Second

// takesApp says whether a program is a browser known to show a page in a window of its own.
// Any other program, or a name without its folder, gets the page the old way: as a tab.
func takesApp(exe string) bool {
	i := strings.LastIndexAny(exe, `\/`)
	if i < 0 {
		return false
	}
	switch strings.ToLower(exe[i+1:]) {
	case "chrome.exe", "msedge.exe", "brave.exe":
		return true
	}
	return false
}

// edge finds Microsoft Edge where Windows keeps it: the first of three places that holds the file, "" when none does.
func edge(env func(string) string) string {
	for _, name := range []string{"ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA"} {
		base := env(name)
		if base == "" {
			continue
		}
		at := filepath.Join(base, "Microsoft", "Edge", "Application", "msedge.exe")
		if info, err := os.Stat(at); err == nil && info.Mode().IsRegular() {
			return at
		}
	}
	return ""
}

// windowBy says which program gives the panel a window of its own and how it is asked, or "" when none can:
// Edge with a profile in Deep Focus' folder `dir`, or without Edge the browser that opens links, when it is one that can.
// The address carries a mark, by which the program counts the windows that took the page (shownAt). In Edge's
// profile it is "window": the panel then knows it is in no browser of his, and asks for no extension.
func windowBy(url, dir, edge, link string) (string, []string) {
	switch {
	case edge != "" && dir != "":
		return edge, []string{"--app=" + url + "?window", "--user-data-dir=" + filepath.Join(dir, "window"), "--no-first-run", "--no-default-browser-check", "--no-proxy-server"}
	case takesApp(link):
		return link, []string{"--app=" + url + "?app"}
	}
	return "", nil
}

// popArgs asks Edge for the check-in's small window, in the profile the panel's own window uses. Its page has an
// address of its own, so Edge keeps its size and place apart from the panel's.
func popArgs(url, profile string) []string {
	return []string{"--app=" + url + "checkin", "--user-data-dir=" + profile, "--window-size=480,340", "--no-first-run", "--no-default-browser-check", "--no-proxy-server"}
}

// asked puts one of the program's answers into v, and says whether it came.
func asked(url string, v any) bool {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return false
	}
	req.Header.Set("X-Deep-Focus-Api", "1")
	res, err := (&http.Client{Timeout: 2 * time.Second}).Do(req)
	if err != nil {
		return false
	}
	defer res.Body.Close()
	return res.StatusCode == http.StatusOK && json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(v) == nil
}

// handedOver says whether the window may open: the program holds a copy of the lines, or nobody has used the panel
// on this computer yet. Until then the lines may live in the browser's tab only, so the tab opens once more (show):
// its page hands them to the program as it loads, and the window, which holds nothing, takes them up.
func handedOver(url string) bool {
	var kept struct {
		State json.RawMessage `json:"state"`
	}
	if !asked(url+"api/state", &kept) {
		return false
	}
	if s := string(kept.State); s != "" && s != "null" {
		return true
	}
	var now struct {
		Fresh bool `json:"fresh"`
	}
	return asked(url+"api/now", &now) && now.Fresh
}

// shownAt asks the program how often it has given the panel's page to a window of its own, and says whether it answered.
func shownAt(url string) (int64, bool) {
	res, err := (&http.Client{Timeout: 700 * time.Millisecond}).Head(url)
	if err != nil {
		return 0, false
	}
	res.Body.Close()
	n, err := strconv.ParseInt(res.Header.Get("X-Deep-Focus-Shown"), 10, 64)
	return n, err == nil
}

// within waits until `ok` holds, and says whether it did before `limit` was up.
func within(limit time.Duration, ok func() bool) bool {
	for end := time.Now().Add(limit); ; time.Sleep(150 * time.Millisecond) {
		if ok() {
			return true
		}
		if !time.Now().Before(end) {
			return false
		}
	}
}

// show opens the panel: in a window of its own, where one can be had and shows the page within `limit`, and as the
// browser's tab in every other case, so the panel always opens. While the lines were not handed over, the tab opens
// first and once: its page hands them over as it loads, and the window follows.
func show(url string, window func() bool, tab func() error, limit time.Duration) error {
	tabbed := false
	if !handedOver(url) {
		if err := tab(); err != nil {
			return err
		}
		if tabbed = true; !within(limit, func() bool { return handedOver(url) }) {
			return nil
		}
	}
	// Without a count to tell the window by, none is asked for.
	before, counted := shownAt(url)
	came := func() bool { n, ok := shownAt(url); return ok && n > before }
	if counted && window() && within(limit, came) || tabbed {
		return nil
	}
	return tab()
}
