package main

import (
	"encoding/json"
	"html/template"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"

	"deepfocus/team"
)

// The program's own state and its routes: the rule that closes sites and apps, the running block, the record,
// the notebook (notebook.go) and the CRM's tasks (tasks.go).
// The panel asks and shows; the extension reports its tabs and is told which to send back. What closes is decided here.

// ExtID is the extension's one identifier, fixed by the key in its manifest, so only it may report tabs.
const (
	ExtID     = "hkbhbjhoiajfdodoejlicdmgdiagngah"
	extOrigin = "chrome-extension://" + ExtID
	blockMax  = 8 * time.Hour
)

type App struct {
	dir   string
	port  int
	build string
	sys   System
	clock func() time.Time
	rec   *Recorder

	mu      sync.Mutex
	rule    Rule
	damaged bool
	focus   Focus
	heard   map[string]int64 // browser: when its extension last reported
	// The gate (gate.go): what passes through the program now, and what the computer was told of the script.
	tunnels   map[[2]net.Conn]struct{}
	dial      func(addr string) (net.Conn, error)
	pacSet    func(url, mine string) string
	gateURL   string
	gateAt    time.Time
	gateState string
	gateSeen  time.Time              // when a browser last read the script
	gateProof time.Time              // when a browser's request for the check host last arrived; kept in gate.json
	browse    func(url string) error // opens an address in this person's default browser
	// Closing apps (close.go) runs apart from the look: what is being closed, and the wait before a tray app is made to end.
	ending map[int]bool
	ends   sync.WaitGroup
	wait   func(time.Duration)
	check  *checkin
	pop    func(sound bool) // shows the check-in's question outside the panel; nil when nothing can
	who    Who
	notes  []note
	org    *team.Org // the firm this computer works for (org.json, team/); nil for none

	// Set once at the start, before anything is served (main.go). Without them the overview says "not there".
	started   time.Time
	exe       string
	installed bool
	login     Login
	upd       *Updater
	crm       *CRM
	menu      func() error // makes the Start-menu entry for the launcher; nil where there is no Start menu
}

func newApp(dir string, port int, build string, sys System, clock func() time.Time) (*App, error) {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	rec, err := newRecorder(filepath.Join(dir, "record"), build)
	if err != nil {
		return nil, err
	}
	a := &App{dir: dir, port: port, build: build, sys: sys, clock: clock, rec: rec, rule: starterRule(), heard: map[string]int64{}, started: clock(),
		tunnels: map[[2]net.Conn]struct{}{}, browse: browseDefault, ending: map[int]bool{}, wait: time.Sleep,
		dial: func(addr string) (net.Conn, error) { return net.DialTimeout("tcp", addr, 15*time.Second) }}
	a.pacSet = func(url, mine string) string { return setPAC(url, mine, filepath.Join(dir, "gate-before.json")) }
	a.crm = newCRM(crmHome, filepath.Join(dir, "crm.json"), clock)
	if o, ok := team.Load(dir); ok {
		// A firm's computer asks the firm's CRM or none, never Nordspike's, and records nothing before its notice was read.
		a.org, a.crm = &o, nil
		if o.CRM != "" {
			a.crm = newCRM(o.CRM, filepath.Join(dir, "crm.json"), clock)
		}
		if !team.Ever(dir) && rec.Status().On && rec.Switch(clock(), false, sys) == nil {
			a.note("The record was switched off: " + o.Name + "'s notice has not been read on this computer.")
		}
	}
	a.check = newCheckin(dir, a.org != nil)
	file := filepath.Join(dir, "rule.json")
	if _, err := os.Stat(file); err == nil {
		var saved Rule
		ok := load(file, &saved)
		clean, err := cleanRule(saved)
		if ok && err == nil {
			a.rule = clean
		} else {
			// A file that cannot be read is set aside, never overwritten, and the starter list holds meanwhile.
			a.damaged = true
			os.Rename(file, file+".damaged-"+clock().Format("20060102-150405"))
		}
	}
	// Once on every computer (20 Dec): a list kept from before the working hours gets 09:00 to 17:00. That it ran is
	// kept in hours.json, so hours cleared by hand afterwards stay cleared.
	hours := filepath.Join(dir, "hours.json")
	if _, err := os.Stat(hours); err != nil {
		filled := a.rule.From == "" && a.rule.To == ""
		if filled {
			a.rule.From, a.rule.To = starterRule().From, starterRule().To
		}
		if !filled || save(file, a.rule) == nil {
			save(hours, map[string]any{"at": clock().UnixMilli(), "filled": filled})
		}
		if filled {
			a.note("Working hours set to 09:00 to 17:00, once: the list had none. Settings changes them.")
		}
	}
	load(filepath.Join(dir, "focus.json"), &a.focus)
	load(filepath.Join(dir, "who.json"), &a.who)
	// A proof kept for another script's address (or before the address was kept) proves nothing here.
	var proof gateProofFile
	if load(filepath.Join(dir, "gate.json"), &proof) && proof.Proven > 0 {
		if proof.PAC == a.pacHome() {
			a.gateProof = time.UnixMilli(proof.Proven)
		} else {
			a.dropProof()
		}
	}
	return a, nil
}

// inBlock says whether a block runs now.
func (a *App) inBlock(now time.Time) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.focus.Until > now.UnixMilli()
}

func (a *App) closed(now time.Time) (Closed, Rule, Focus) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return closedAt(a.rule, a.focus, now), a.rule, a.focus
}

// Tick is the one step taken every few seconds: the record looks, and listed apps are asked to end while closed.
func (a *App) Tick() {
	now := a.clock()
	a.rec.Look(now, a.sys)
	c, rule, _ := a.closed(now)
	a.gateLook(now, c, rule)
	a.checkLook(now, a.inBlock(now))
	if c.On {
		a.closeListed(rule, func() bool {
			c, _, _ := a.closed(a.clock())
			return c.On
		})
	}
}

type nowOut struct {
	Now         int64            `json:"now"`
	Closed      bool             `json:"closed"`
	Until       int64            `json:"until"`
	Why         string           `json:"why"`
	Goal        string           `json:"goal"`
	Rule        Rule             `json:"rule"`
	RuleDamaged bool             `json:"ruleDamaged"`
	Record      RecStatus        `json:"record"`
	Private     []string         `json:"private"`
	Heard       map[string]int64 `json:"heard"`
	Checkin     *checkAsk        `json:"checkin,omitempty"`
	// The gate (gate.go): "proven", "obeyed" or "written" while the setting is the program's; "other", "failed", "off" or "" when not.
	Gate       string `json:"gate"`
	GateSeen   int64  `json:"gateSeen"`   // when a browser last read the script
	GateProven int64  `json:"gateProven"` // when a browser's request for the check host last arrived
	OS         string `json:"os"`
	ExtDir     string `json:"extDir"`
	Build      string `json:"build"`
	Who        string `json:"who"`
	Fresh      bool   `json:"fresh"` // nobody has gone through the first run on this computer yet
	// The firm this computer works for, with its notice; and, once, that the check-in's pictures stay on here.
	Team      *team.Shown `json:"team,omitempty"`
	ShotsKept bool        `json:"shotsKept,omitempty"`
}

func (a *App) now() nowOut {
	t := a.clock()
	c, rule, focus := a.closed(t)
	out := nowOut{Now: t.UnixMilli(), Closed: c.On, Why: c.Why, Rule: rule, Record: a.rec.Status(), Private: a.rec.PrivateList(),
		Heard: map[string]int64{}, OS: runtime.GOOS, ExtDir: filepath.Join(a.dir, "extension"), Build: a.build}
	if c.On {
		out.Until = c.Until.UnixMilli()
	}
	if focus.Until > out.Now {
		out.Goal = focus.Goal
	}
	out.Checkin = a.asked(focus.Until > out.Now)
	if a.org != nil {
		v := team.View(*a.org, team.Acked(a.dir, *a.org))
		out.Team = &v
	}
	a.check.mu.Lock()
	out.ShotsKept = a.check.tell
	a.check.mu.Unlock()
	a.mu.Lock()
	out.RuleDamaged, out.Gate = a.damaged, gateWord(a.gateState, a.gateSeen, a.gateProof, t)
	if !a.gateSeen.IsZero() {
		out.GateSeen = a.gateSeen.UnixMilli()
	}
	if !a.gateProof.IsZero() {
		out.GateProven = a.gateProof.UnixMilli()
	}
	// A computer that already keeps a record went through its first run before there was one.
	out.Who, out.Fresh = a.who.Name, a.who.At == 0 && !out.Record.On
	for k, v := range a.heard {
		out.Heard[k] = v
	}
	a.mu.Unlock()
	return out
}

type closeTab struct {
	ID   int    `json:"id"`
	Site string `json:"site"`
}

type tabsIn struct {
	Browser string `json:"browser"`
	Front   *Tab   `json:"front"`
	Wins    []int  `json:"wins"` // this extension's own windows
	Tabs    []struct {
		ID   int    `json:"id"`
		Host string `json:"host"`
	} `json:"tabs"`
}

type tabsOut struct {
	Closed bool       `json:"closed"`
	Until  int64      `json:"until"`
	Close  []closeTab `json:"close"`
}

func say(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	json.NewEncoder(w).Encode(v)
}

func refuse(w http.ResponseWriter, code int, why string) {
	say(w, code, map[string]string{"error": why})
}

// read takes a small JSON body into v.
func read(r *http.Request, v any) bool {
	b, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
	return err == nil && json.Unmarshal(b, v) == nil
}

func (a *App) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if isGate(r, "127.0.0.1:"+strconv.Itoa(a.port)) {
		a.gate(w, r)
		return
	}
	if r.URL.Path == "/closed" {
		a.closedPage(w, r)
		return
	}
	if r.URL.Path == "/proxy.pac" && r.Method == http.MethodGet {
		a.givePAC(w)
		return
	}
	// Every route needs the mark. A page elsewhere cannot send it without asking leave, which nothing here gives,
	// and a request that names an origin must name the panel's own or the extension's.
	origin := r.Header.Get("Origin")
	own := "http://127.0.0.1:" + strconv.Itoa(a.port)
	if r.Header.Get("X-Deep-Focus-Api") != "1" || (origin != "" && origin != own && origin != extOrigin) {
		refuse(w, http.StatusForbidden, "CYBERFOCUS answers its own panel only.")
		return
	}
	if a.crm == nil && (r.URL.Path == "/api/tasks" || r.URL.Path == "/api/task") {
		refuse(w, http.StatusNotFound, "Tasks are not part of CYBERFOCUS on this computer.")
		return
	}
	route := r.Method + " " + r.URL.Path
	switch route {
	case "GET /api/now":
		say(w, 200, a.now())
	case "POST /api/focus":
		a.setFocus(w, r)
	case "POST /api/rule":
		a.setRule(w, r)
	case "POST /api/tabs":
		if origin != extOrigin {
			refuse(w, http.StatusForbidden, "Tabs are taken from the CYBERFOCUS extension only.")
			return
		}
		a.tabs(w, r)
	case "GET /api/record/days":
		days, err := a.rec.Days(r.URL.Query().Get("from"), r.URL.Query().Get("to"), a.clock())
		if err != nil {
			refuse(w, http.StatusBadRequest, err.Error())
			return
		}
		say(w, 200, map[string]any{"days": days})
	case "POST /api/record/state":
		a.setRecord(w, r)
	case "GET /api/system":
		say(w, 200, a.system())
	case "GET /api/open":
		say(w, 200, a.openNow())
	case "POST /api/login":
		a.setLogin(w, r)
	case "POST /api/update":
		a.setUpdate(w, r)
	case "POST /api/who":
		a.setWho(w, r)
	case "GET /api/notes":
		a.listNotes(w)
	case "POST /api/notes":
		a.writeNote(w, r)
	case "POST /api/notes/delete", "POST /api/notes/restore":
		a.moveNote(w, r, r.URL.Path == "/api/notes/restore")
	case "POST /api/notes/pic":
		a.keepPic(w, r)
	case "GET /api/notes/pic":
		a.givePic(w, r)
	case "GET /api/state":
		a.giveState(w)
	case "POST /api/state":
		a.keepState(w, r)
	case "GET /api/checkin", "POST /api/checkin":
		a.checkRoute(w, r)
	case "GET /api/shots":
		a.shotsOf(w, r)
	case "GET /api/shot":
		a.giveShot(w, r)
	case "GET /api/tasks", "POST /api/tasks":
		a.setTasks(w, r)
	case "POST /api/task":
		a.oneTask(w, r)
	case "GET /api/running", "POST /api/running":
		a.runningRoute(w, r)
	case "POST /api/gate/check":
		a.openCheck(w)
	case "POST /api/team/ack":
		a.ackNotice(w, r)
	default:
		for _, known := range []string{"/api/now", "/api/focus", "/api/rule", "/api/tabs", "/api/record/days", "/api/record/state",
			"/api/system", "/api/open", "/api/login", "/api/update", "/api/who", "/api/notes", "/api/notes/delete", "/api/notes/restore", "/api/notes/pic", "/api/state", "/api/tasks", "/api/task", "/api/checkin", "/api/shots", "/api/shot", "/api/running", "/api/gate/check", "/api/team/ack"} {
			if r.URL.Path == known {
				refuse(w, http.StatusMethodNotAllowed, "That is not how this is asked.")
				return
			}
		}
		refuse(w, http.StatusNotFound, "There is nothing at this address.")
	}
}

func (a *App) setFocus(w http.ResponseWriter, r *http.Request) {
	var f Focus
	now := a.clock()
	if !read(r, &f) || f.Until < 0 || f.Until > now.Add(blockMax).UnixMilli() {
		refuse(w, http.StatusBadRequest, "A block needs an end within eight hours.")
		return
	}
	f.Goal = clipText(f.Goal)
	if f.Until <= now.UnixMilli() {
		f = Focus{}
	}
	a.mu.Lock()
	// A block's end only moves later: ended early, the sites stay closed until the end it was started with.
	if a.focus.Until > now.UnixMilli() && f.Until < a.focus.Until {
		f.Until = a.focus.Until
	}
	a.focus = f
	err := save(filepath.Join(a.dir, "focus.json"), f)
	a.mu.Unlock()
	if err != nil {
		refuse(w, http.StatusInternalServerError, "The block could not be saved, so a restart of CYBERFOCUS would forget it.")
		return
	}
	say(w, 200, a.now())
}

func (a *App) setRule(w http.ResponseWriter, r *http.Request) {
	var asked Rule
	if !read(r, &asked) {
		refuse(w, http.StatusBadRequest, "The list could not be read.")
		return
	}
	next, err := cleanRule(asked)
	if err != nil {
		refuse(w, http.StatusBadRequest, err.Error())
		return
	}
	now := a.clock()
	a.mu.Lock()
	if closedAt(a.rule, a.focus, now).On && loosens(a.rule, next) {
		a.mu.Unlock()
		refuse(w, http.StatusConflict, "Nothing comes off the list while it is closed. It can grow now, and be cut when it opens.")
		return
	}
	err = save(filepath.Join(a.dir, "rule.json"), next)
	if err == nil {
		a.rule, a.damaged = next, false
	}
	a.mu.Unlock()
	if err != nil {
		refuse(w, http.StatusInternalServerError, "The list could not be saved. Nothing changed.")
		return
	}
	say(w, 200, a.now())
}

// tabs takes one browser's tabs from its extension: the front one goes to the record, and those on closed sites are named.
func (a *App) tabs(w http.ResponseWriter, r *http.Request) {
	var in tabsIn
	if !read(r, &in) || in.Browser == "" || len(in.Tabs) > 2000 {
		refuse(w, http.StatusBadRequest, "The tabs could not be read.")
		return
	}
	now := a.clock()
	browser := clipText(in.Browser)
	a.mu.Lock()
	a.heard[browser] = now.UnixMilli()
	a.mu.Unlock()
	if in.Front == nil {
		a.rec.Away(now, browser, in.Wins)
	} else {
		a.rec.Tab(now, browser, *in.Front)
	}
	c, rule, _ := a.closed(now)
	out := tabsOut{Closed: c.On, Close: []closeTab{}}
	if c.On {
		out.Until = c.Until.UnixMilli()
		for _, t := range in.Tabs {
			if site := siteOf(t.Host, rule.Sites); site != "" {
				out.Close = append(out.Close, closeTab{t.ID, site})
			}
		}
	}
	say(w, 200, out)
}

func (a *App) setRecord(w http.ResponseWriter, r *http.Request) {
	var in struct {
		On      *bool     `json:"on"`
		Pause   int       `json:"pause"`
		Resume  bool      `json:"resume"`
		Private *[]string `json:"private"`
	}
	if !read(r, &in) {
		refuse(w, http.StatusBadRequest, "The request could not be read.")
		return
	}
	if in.On != nil && *in.On && a.org != nil && !team.Acked(a.dir, *a.org) {
		refuse(w, http.StatusConflict, "The record starts once "+a.org.Name+"'s notice has been read.")
		return
	}
	now := a.clock()
	var err error
	if in.On != nil {
		// Switched on, it looks at once: the first seconds have an app to their name.
		if err = a.rec.Switch(now, *in.On, a.sys); err == nil && *in.On {
			a.rec.Look(now, a.sys)
		}
	}
	if in.Private != nil && err == nil {
		err = a.rec.Private(now, *in.Private)
	}
	if err != nil {
		refuse(w, http.StatusInternalServerError, "The record's settings could not be saved. Nothing changed.")
		return
	}
	if in.Pause > 0 {
		a.rec.Pause(now, in.Pause)
	}
	if in.Resume {
		a.rec.Resume(now)
	}
	say(w, 200, a.now())
}

// ackNotice keeps that the firm's notice, in the version shown, was read on this computer.
func (a *App) ackNotice(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Notice int `json:"notice"`
	}
	switch {
	case a.org == nil:
		refuse(w, http.StatusNotFound, "This computer works for no firm, so there is no notice to read.")
	case !read(r, &in) || in.Notice != a.org.Notice:
		refuse(w, http.StatusBadRequest, "That is not the notice in force. Open CYBERFOCUS again to read it.")
	case team.Ack(a.dir, in.Notice, a.clock()) != nil:
		refuse(w, http.StatusInternalServerError, "That the notice was read could not be kept. Try again.")
	default:
		say(w, 200, a.now())
	}
}

var closedTmpl = template.Must(template.New("closed").Parse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>{{if .On}}Closed{{else}}Open again{{end}} · CYBERFOCUS</title>
<style>
html{background:#000;color:#fff;font:1.125rem/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
body{margin:0;min-height:100vh;display:grid;place-items:center}
main{max-width:34rem;padding:2rem}
h1{font-size:2rem;line-height:1.2;margin:0 0 .5rem;overflow-wrap:anywhere}
p{margin:.25rem 0;color:#a3a3a3;overflow-wrap:anywhere}
p.step{color:#fff;margin-top:1.5rem;font-size:1.25rem}
a{display:inline-block;margin-top:1.5rem;padding:.5rem 1rem;border:1px solid #fff;border-radius:.5rem;color:#fff;text-decoration:none}
a:focus-visible{outline:2px solid #fff;outline-offset:2px}
svg{display:block;width:2.5rem;height:2.5rem;margin:0 0 1.5rem}
</style></head><body><main>
<svg viewBox="-1.57 -12.5 65 65" aria-hidden="true"><path fill="#fff" d="M0 0L4 0L4 40L0 40ZM57.86 -4.94L61.86 -4.94L61.86 40L57.86 40ZM0 0L6.81 0L61.86 40L55.06 40ZM0 -4.94L6.81 0L0 0ZM61.86 44.94L55.06 40L61.86 40ZM0 40L6.81 40L0 44.94ZM16.09 28.31L22.90 28.31L6.81 40L0 40ZM61.86 -4.94L61.86 -4.94L61.86 0.01L45.77 11.69L38.96 11.69ZM61.86 -0.94L37.56 -0.94L33.56 -4.94L61.86 -4.94Z"/></svg>
{{if .On}}<h1>{{.Site}} is closed</h1>
<p>Until {{.Until}}{{if eq .Why "block"}}, for the block{{else}}, by the daily hours{{end}}.</p>
{{if .Goal}}<p class="step">{{.Goal}}</p>{{end}}
<a href="/">Back to CYBERFOCUS</a>
{{else}}<h1>{{.Site}} is open again</h1>
<p>Nothing is closed now.</p>
{{if .Link}}<a href="{{.Link}}">Go to {{.Site}}</a>{{else}}<a href="/">Back to CYBERFOCUS</a>{{end}}{{end}}
</main></body></html>
`))

// closedPage is where a tab on a closed site is sent: what is closed, until when, and the step he is on.
func (a *App) closedPage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.Error(w, "This page is read, nothing else.", http.StatusMethodNotAllowed)
		return
	}
	now := a.clock()
	c, _, focus := a.closed(now)
	data := struct {
		On                     bool
		Site, Until, Why, Goal string
		Link                   template.URL
	}{On: c.On, Site: "This site", Why: c.Why}
	if site, ok := cleanSite(r.URL.Query().Get("site")); ok {
		data.Site = site
		data.Link = template.URL("https://" + site + "/")
	}
	if c.On {
		data.Until = c.Until.Format("15:04")
		if c.Until.Sub(now) > 20*time.Hour {
			data.Until = c.Until.Format("15:04 on Monday 2 January")
		}
		if focus.Until > now.UnixMilli() {
			data.Goal = focus.Goal
		}
	}
	h := w.Header()
	h.Set("Content-Type", "text/html; charset=utf-8")
	h.Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
	closedTmpl.Execute(w, data)
}

// dataDir is where this person's rule and record live on this computer.
func dataDir() (string, error) {
	if runtime.GOOS == "windows" {
		if local := os.Getenv("LOCALAPPDATA"); local != "" {
			return filepath.Join(local, "Deep Focus"), nil
		}
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "Deep Focus"), nil
}

// isApi says whether a path is the program's own, not the panel's page.
func isApi(path string) bool {
	return path == "/closed" || path == "/proxy.pac" || strings.HasPrefix(path, "/api/")
}
