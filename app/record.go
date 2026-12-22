package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"deepfocus/team"
)

// The record: what was in front, and when. One file per local day, one line per event, lines only ever added.
// Time is worked out when the record is read (read.go), never stored.

const (
	beatMs  = 60_000 // a sign of life a minute
	staleMs = 90_000 // a browser's extension unheard for this long: its site is not known
	awayMs  = 5_000  // a browser in front for this long while its extension sees no window: a private window
	clipAt  = 200
)

// System is what the recorder and the rule ask of the computer. Each system has its own (system_*.go).
type System interface {
	Front() (Front, error)        // the app in front
	Idle() (time.Duration, error) // since the last key or mouse move
	Boot() int64                  // when the computer started, Unix milliseconds; 0 when not known
	Awake() int64                 // milliseconds the computer has been awake since it started; 0 when not known
	Running() []Front             // the apps that run now
	Close(pid int) error          // asks an app to end
}

type Front struct {
	Name, ID, Title string
	Pid             int
}

// Tab is the front tab, as the extension reports it.
// Win is the browser's own number for the tab's window. It is not written: it tells one profile's word from another's.
type Tab struct {
	Host, Path, Title string
	Win               int
}

// line is one event. Every kind uses the fields it needs; the rest stay out of the file.
type line struct {
	T int64  `json:"t"`
	K string `json:"k"`
	N int64  `json:"n"`
	// start
	V     int    `json:"v,omitempty"`
	Build string `json:"build,omitempty"`
	OS    string `json:"os,omitempty"`
	Boot  int64  `json:"boot,omitempty"`
	TZ    *int   `json:"tz,omitempty"`
	// start and beat
	Awake int64 `json:"awake,omitempty"`
	// app
	App   string `json:"app,omitempty"`
	ID    string `json:"id,omitempty"`
	Title string `json:"title,omitempty"`
	// tab
	Browser string `json:"browser,omitempty"`
	Host    string `json:"host,omitempty"`
	Path    string `json:"path,omitempty"`
	// app and tab
	Private bool `json:"private,omitempty"`
	// idle
	Since int64 `json:"since,omitempty"`
	// pause
	Min int    `json:"min,omitempty"`
	Why string `json:"why,omitempty"`
	// set
	On *bool `json:"on,omitempty"`
	// note: the answer to a check-in; Since is when the stretch it speaks of began
	Text string `json:"text,omitempty"`
	// block: a filed block's piece of one day, numbers only; Since is the block's start, Min its minutes
	To     int64 `json:"to,omitempty"`
	Steps  int   `json:"steps,omitempty"`
	Breaks int   `json:"breaks,omitempty"`
	Ritual bool  `json:"ritual,omitempty"`
}

type RecSettings struct {
	V       int      `json:"v"`
	On      bool     `json:"on"`
	IdleMin int      `json:"idleMin"`
	Private []string `json:"private"`
	Paused  int64    `json:"paused,omitempty"` // until when: kept here so that a restart does not end a pause
}

type RecStatus struct {
	On     bool  `json:"on"`
	Paused int64 `json:"paused"` // until when, Unix milliseconds; 0 when not paused
	Fail   bool  `json:"fail"`   // the last line could not be written
}

// tabSeen is what the file says a browser's front tab is (an empty Tab: not known), and when its extension was last heard.
type tabSeen struct {
	said  Tab
	any   bool
	heard int64
	away  int64 // since when the extension sees no focused window; 0 when it sees one
	win   int   // the window the said tab is in
}

type Recorder struct {
	dir, build string
	mu         sync.Mutex
	set        RecSettings
	n          int64
	open       bool // this run has written its start line
	beat       int64
	paused     int64
	idle       bool
	front      Front
	private    bool
	tabs       map[string]tabSeen
	fail       bool
}

func newRecorder(dir, build string) (*Recorder, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	os.Chmod(dir, 0o700)
	r := &Recorder{dir: dir, build: build, set: RecSettings{V: 1, IdleMin: 3, Private: []string{}}, tabs: map[string]tabSeen{}}
	load(filepath.Join(dir, "settings.json"), &r.set)
	if r.set.IdleMin < 1 {
		r.set.IdleMin = 3
	}
	// The running number goes on from the newest line. A last line cut in half by a power cut is closed off.
	files := dayFiles(dir)
	for i := len(files) - 1; i >= 0 && r.n == 0; i-- {
		b, err := os.ReadFile(files[i])
		if err != nil {
			return nil, err
		}
		if len(b) > 0 && b[len(b)-1] != '\n' {
			if f, err := os.OpenFile(files[i], os.O_APPEND|os.O_WRONLY, 0o600); err == nil {
				f.WriteString("\n")
				f.Close()
			}
		}
		for _, l := range parseLines(b) {
			if l.N > r.n {
				r.n = l.N
			}
		}
	}
	return r, nil
}

// dayFiles lists the record's files, oldest first.
func dayFiles(dir string) []string {
	files, _ := filepath.Glob(filepath.Join(dir, "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9].jsonl"))
	sort.Strings(files)
	return files
}

func parseLines(b []byte) []line {
	var ls []line
	for _, raw := range strings.Split(string(b), "\n") {
		var l line
		if json.Unmarshal([]byte(raw), &l) == nil && l.K != "" && l.T > 0 {
			ls = append(ls, l)
		}
	}
	return ls
}

func (r *Recorder) write(l line) {
	r.n++
	l.N = r.n
	b, err := json.Marshal(l)
	if err == nil {
		name := filepath.Join(r.dir, time.UnixMilli(l.T).Format("2006-01-02")+".jsonl")
		var f *os.File
		if f, err = os.OpenFile(name, os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600); err == nil {
			_, err = f.Write(append(b, '\n'))
			if cerr := f.Close(); err == nil {
				err = cerr
			}
		}
	}
	// A line that was not written ends the run: what follows starts anew, so the record never says what it did not keep.
	if r.fail = err != nil; r.fail {
		r.open = false
	}
}

// begin writes the line every run starts with, and forgets what the run before had in front.
func (r *Recorder) begin(t int64, sys System) {
	_, offset := time.UnixMilli(t).Zone()
	tz := offset / 60
	r.write(line{T: t, K: "start", V: 1, Build: r.build, OS: runtime.GOOS, Boot: sys.Boot(), Awake: sys.Awake(), TZ: &tz})
	r.open, r.beat, r.paused, r.idle, r.front, r.private = !r.fail, t, 0, false, Front{}, false
	r.tabs = map[string]tabSeen{}
	// A pause set before this start still holds.
	if r.open && r.set.Paused > t {
		r.write(line{T: t, K: "pause", Min: int((r.set.Paused - t + 59_999) / 60_000), Why: "carried"})
		r.paused = r.set.Paused
	}
}

// pauseUntil keeps the pause's end where a restart finds it.
func (r *Recorder) pauseUntil(t int64) {
	r.paused, r.set.Paused = t, t
	save(filepath.Join(r.dir, "settings.json"), r.set)
}

// Look is the sampler's one step, taken every few seconds: a beat, idle or back, and the app in front.
func (r *Recorder) Look(now time.Time, sys System) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.set.On {
		return
	}
	t := now.UnixMilli()
	if !r.open {
		r.begin(t, sys)
	}
	if r.paused > 0 && t >= r.paused {
		r.write(line{T: t, K: "resume"})
		r.pauseUntil(0)
	}
	if t-r.beat >= beatMs {
		r.write(line{T: t, K: "beat", Awake: sys.Awake()})
		r.beat = t
	}
	if r.paused > 0 {
		return
	}
	if idle, err := sys.Idle(); err == nil {
		limit := time.Duration(r.set.IdleMin) * time.Minute
		switch {
		case !r.idle && idle >= limit:
			r.write(line{T: t, K: "idle", Since: t - idle.Milliseconds()})
			r.idle = true
		case r.idle && idle < limit:
			r.write(line{T: t, K: "back"})
			r.idle = false
		}
	}
	f, err := sys.Front()
	if err != nil || f.Name == "" {
		return
	}
	f = own(f)
	// A browser's window title is a page's title: it comes from the extension or not at all, private windows included.
	private := r.isPrivate(f.Name, f.ID, "")
	if private || browserKey(f.ID, f.Name) != "" {
		f.Title = ""
	}
	if f.Title = clipText(f.Title); addressLike(f.Title, "") {
		f.Title = ""
	}
	if f.Name != r.front.Name || f.ID != r.front.ID || f.Title != r.front.Title || private != r.private {
		r.write(line{T: t, K: "app", App: clipText(f.Name), ID: clipText(f.ID), Title: f.Title, Private: private})
		r.front, r.private = f, private
	}
	// A browser in front whose extension is not heard: say so, once, and never leave the last site standing.
	if k := browserKey(f.ID, f.Name); k != "" {
		seen := r.tabs[k]
		lost := t-seen.heard > staleMs || (seen.away > 0 && t-seen.away >= awayMs)
		if lost && !(seen.any && seen.said == (Tab{})) {
			r.write(line{T: t, K: "tab", Browser: k})
			r.tabs[k] = tabSeen{any: true, heard: seen.heard, away: seen.away}
		}
	}
}

// Tab takes the front tab of one browser from its extension. The text after "?" or "#" is cut here, whatever was sent.
func (r *Recorder) Tab(now time.Time, browser string, tab Tab) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.set.On || !r.open || r.paused > 0 || browser == "" {
		return
	}
	t := now.UnixMilli()
	win := tab.Win
	tab = cleanTab(tab)
	private := tab.Host != "" && r.isPrivate("", "", tab.Host)
	if private {
		tab.Path, tab.Title = "", ""
	}
	if seen := r.tabs[browser]; !seen.any || seen.said != tab {
		r.write(line{T: t, K: "tab", Browser: browser, Host: tab.Host, Path: tab.Path, Title: tab.Title, Private: private})
	}
	r.tabs[browser] = tabSeen{said: tab, any: true, heard: t, win: win}
}

// Away takes the extension's word that it sees no focused window: another app is in front, or a private window.
// Nothing is written for it. The sampler writes "not known" if the browser stays in front all the same.
// `wins` are that extension's own windows: another profile of the same browser, which has none of them in front
// while the first one does, says nothing about the tab the first one told.
func (r *Recorder) Away(now time.Time, browser string, wins []int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.set.On || !r.open || r.paused > 0 || browser == "" {
		return
	}
	seen := r.tabs[browser]
	if seen.win != 0 && !slices.Contains(wins, seen.win) {
		return
	}
	if seen.heard = now.UnixMilli(); seen.away == 0 {
		seen.away = seen.heard
	}
	r.tabs[browser] = seen
}

func cleanTab(tab Tab) Tab {
	host := strings.TrimPrefix(strings.TrimSuffix(strings.ToLower(strings.TrimSpace(tab.Host)), "."), "www.")
	if len(host) > 253 || strings.ContainsAny(host, " /\\?#@\"'<>") || host != clipText(host) {
		host = ""
	}
	if host == "" {
		return Tab{}
	}
	path := tab.Path
	if i := strings.IndexAny(path, "?#"); i >= 0 {
		path = path[:i]
	}
	title := clipText(tab.Title)
	if addressLike(title, host) {
		title = ""
	}
	return Tab{Host: host, Path: clipText(path), Title: title}
}

// addressLike says a title is really an address. A tab that is loading, and a page with no title of its own, show the
// address where the title goes, with the text after "?": such a title is not kept. A real title that only looks like one
// ("node.js/express") is dropped with it; the site and the path stay.
func addressLike(title, host string) bool {
	t := strings.ToLower(strings.TrimSpace(title))
	if k := strings.Index(t, "://"); k > 0 && k <= 10 && !strings.ContainsAny(t[:k], " \t") {
		t = t[k+3:]
	}
	i := strings.IndexAny(t, "/?#")
	if i <= 0 {
		return false
	}
	first := t[:i]
	if first == host {
		return true
	}
	if strings.ContainsAny(first, " \t") {
		return false
	}
	if j := strings.LastIndex(first, ":"); j > 0 {
		if _, err := strconv.Atoi(first[j+1:]); err == nil {
			return true
		}
	}
	return strings.Contains(first, ".")
}

// clipText keeps a name or a title to one short line.
func clipText(s string) string {
	s = strings.Join(strings.FieldsFunc(s, func(c rune) bool { return c < 0x20 || c == 0x7f }), " ")
	if rs := []rune(s); len(rs) > clipAt {
		s = string(rs[:clipAt])
	}
	return strings.TrimSpace(s)
}

func (r *Recorder) isPrivate(name, id, host string) bool {
	if host != "" {
		return siteOf(host, r.set.Private) != ""
	}
	return listsApp(r.set.Private, name, id)
}

// hides says whether an app is on the private list: its titles are written nowhere.
func (r *Recorder) hides(name, id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.isPrivate(name, id, "")
}

// fileSize is a file's size, or 0 when it cannot be read.
func fileSize(path string) int64 {
	info, err := os.Stat(path)
	if err != nil {
		return 0
	}
	return info.Size()
}

// Switch turns the record on or off. On, it starts a run at once; off, nothing more is written.
func (r *Recorder) Switch(now time.Time, on bool, sys System) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.set.On == on {
		return nil
	}
	r.set.On = on
	if err := save(filepath.Join(r.dir, "settings.json"), r.set); err != nil {
		r.set.On = !on
		return err
	}
	t := now.UnixMilli()
	r.write(line{T: t, K: "set", On: &on})
	r.open = false
	r.pauseUntil(0)
	if on {
		r.begin(t, sys)
	}
	return nil
}

// Private sets the apps and sites whose titles and paths are never written.
func (r *Recorder) Private(now time.Time, list []string) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	clean := []string{}
	for _, s := range list {
		if site, ok := cleanSite(s); ok {
			clean = append(clean, site)
		} else if app, ok := cleanApp(s); ok {
			clean = append(clean, app)
		}
	}
	old := r.set.Private
	r.set.Private = clean
	if err := save(filepath.Join(r.dir, "settings.json"), r.set); err != nil {
		r.set.Private = old
		return err
	}
	return nil
}

// Pause holds the record for some minutes: beats only, and nothing of what happens meanwhile.
func (r *Recorder) Pause(now time.Time, min int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.set.On || !r.open || min < 1 || min > 600 {
		return
	}
	t := now.UnixMilli()
	r.write(line{T: t, K: "pause", Min: min, Why: "person"})
	r.pauseUntil(t + int64(min)*60_000)
}

func (r *Recorder) Resume(now time.Time) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.paused == 0 {
		return
	}
	r.write(line{T: now.UnixMilli(), K: "resume"})
	r.pauseUntil(0)
}

// Working says whether the record runs (on, and in no pause), whether nobody is at the keys, and whether what is
// in front is left out of the record.
func (r *Recorder) Working() (on, idle, private bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	private = r.private
	// A browser in front: a site on the private list, or a window its extension cannot see (a private one).
	if k := browserKey(r.front.ID, r.front.Name); k != "" && !private {
		seen := r.tabs[k]
		private = seen.away > 0 || seen.said.Host != "" && r.isPrivate("", "", seen.said.Host)
	}
	return r.set.On && r.paused == 0, r.idle, private
}

// Note writes the answer to a check-in, and says whether it was written.
func (r *Recorder) Note(now time.Time, since int64, text string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.set.On {
		return false
	}
	r.write(line{T: now.UnixMilli(), K: "note", Since: since, Text: text})
	return !r.fail
}

// Block writes a filed block's numbers, a line for each day it touched, into the days the record already holds:
// a day deleted by its person is not written again. Off, nothing is written.
func (r *Recorder) Block(b team.Block, parts []team.Part) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, p := range parts {
		if _, err := os.Stat(filepath.Join(r.dir, time.UnixMilli(p.From).Format("2006-01-02")+".jsonl")); err == nil && r.set.On {
			r.write(line{T: p.From, K: "block", Since: b.Started, To: p.To, Min: b.Min, Steps: b.Steps, Breaks: b.Breaks, Ritual: b.Ritual})
		}
	}
}

func (r *Recorder) Status() RecStatus {
	r.mu.Lock()
	defer r.mu.Unlock()
	return RecStatus{On: r.set.On, Paused: r.paused, Fail: r.fail}
}

func (r *Recorder) PrivateList() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return append([]string{}, r.set.Private...)
}

// ownMark ends the title of every page of the panel (App.tsx). oldMark ended it before the name was CyberFocus
// (22 Dec 2026): a window still showing that panel is the app's own all the same.
const ownMark, oldMark = "· CyberFocus", "· Deep Focus"

// own names Deep Focus' own window as what it is. A browser draws it, in a window of its own whose profile no extension
// lives in, or as a tab: left as that browser's, its minutes would read as time in a browser on a site nobody knows.
// It is told by the page's title, at the end or before the name a browser adds. The title itself is not kept.
func own(f Front) Front {
	if !isOwn(f) {
		return f
	}
	return Front{Name: "CyberFocus", ID: "deep focus", Pid: f.Pid}
}

func isOwn(f Front) bool {
	if browserKey(f.ID, f.Name) == "" {
		return false
	}
	for _, mark := range []string{ownMark, oldMark} {
		if strings.HasSuffix(f.Title, mark) || strings.Contains(f.Title, mark+" - ") || strings.Contains(f.Title, mark+" — ") {
			return true
		}
	}
	return false
}

// showsPanel says whether a program holds the panel's own window now. That window has no tabs, so its title is the
// page's own with nothing after it or, in the moment before a page that was just opened has one, the address `at` it
// was opened with. A browser that shows the panel as one of its tabs adds its own name, and is not meant.
// The titles are looked at and not kept.
func showsPanel(sys System, pid int, at string) bool {
	lister, ok := sys.(windowLister)
	if !ok {
		return false
	}
	wins, _ := lister.Windows()
	return slices.ContainsFunc(wins, func(w Front) bool {
		t := strings.TrimPrefix(w.Title, "http://")
		return w.Pid == pid && (strings.HasSuffix(t, ownMark) || strings.HasSuffix(t, oldMark) || strings.HasPrefix(t, at) && !strings.Contains(t, " - ") && !strings.Contains(t, " — "))
	})
}

// browserKey names the browser an app is, or "" for any other app. The extension reports under the same names.
// A short name ("Arc", "Zen", "Aside") counts only as the app's whole name; any other app with "browser" in its name is one too.
func browserKey(id, name string) string {
	s, n := strings.ToLower(id+" "+name), strings.ToLower(name)
	has := func(words ...string) bool {
		return slices.ContainsFunc(words, func(w string) bool { return strings.Contains(s, w) })
	}
	switch {
	case has("brave"):
		return "Brave"
	case has("msedge", "microsoft edge", "edgemac"):
		return "Edge"
	case has("firefox", "librewolf", "waterfox", "floorp", "palemoon", "zen-browser"), n == "zen":
		return "Firefox"
	case has("safari"):
		return "Safari"
	case has("opera"):
		return "Opera"
	case has("chrome", "chromium", "vivaldi", "thebrowser"), n == "arc", n == "aside":
		return "Chrome"
	case has("browser", "duckduckgo"), n == "orion":
		return "Browser"
	}
	return ""
}

// named turns a program's file into the name and the identifier the record and the list use (Windows).
func named(file string, pid int) Front {
	base := file
	if i := strings.LastIndexAny(base, `\/`); i >= 0 {
		base = base[i+1:]
	}
	name := base
	if len(base) > 4 && strings.EqualFold(base[len(base)-4:], ".exe") {
		name = base[:len(base)-4]
	}
	return Front{Name: name, ID: strings.ToLower(base), Pid: pid}
}

// save writes a small file whole or not at all, readable by its owner only.
func save(path string, v any) error {
	b, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	tmp := path + ".new"
	if err := os.WriteFile(tmp, append(b, '\n'), 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

// load reads a small file into v. A missing or damaged file leaves v as it was, and says so.
func load(path string, v any) bool {
	b, err := os.ReadFile(path)
	return err == nil && json.Unmarshal(b, v) == nil
}
