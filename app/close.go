package main

import (
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Closing the listed apps. Each is asked to end the way the X in its window asks, apart from the look, so a program
// that is slow to answer never holds the next look up. A program that hides in the tray instead of ending is made to
// end when it still runs 10 seconds later. No other program is ever made to end: it may hold unsaved work.

// trayApps hide in the tray when asked to quit, by their program's name.
var trayApps = []string{"discord", "steam", "telegram", "spotify", "whatsapp", "slack"}

const trayWait = 10 * time.Second

// forcer is a system that can make a program end (Windows: taskkill /F).
type forcer interface{ Force(pid int) error }

func inTray(name string) bool {
	return slices.ContainsFunc(trayApps, func(t string) bool { return strings.EqualFold(t, name) })
}

// closeListed asks every listed app that runs to end, and says how many were asked. still, when not nil, is asked
// again after the tray wait: a tray app is made to end only while it still says yes (the list is still closed).
func (a *App) closeListed(rule Rule, still func() bool) int {
	if len(rule.Apps) == 0 {
		return 0
	}
	n := 0
	for _, p := range a.sys.Running() {
		// The panel's own window is a browser's (window.go): the copy of a listed browser that holds it is left alone.
		if p.Pid > 1 && p.Pid != os.Getpid() && listsApp(rule.Apps, p.Name, p.ID) &&
			!(browserKey(p.ID, p.Name) != "" && showsPanel(a.sys, p.Pid, "127.0.0.1:"+strconv.Itoa(a.port))) {
			a.end(p, still)
			n++
		}
	}
	return n
}

// end asks one program to end, apart from the look. A program already being closed is not asked again.
func (a *App) end(p Front, still func() bool) {
	a.mu.Lock()
	if a.ending[p.Pid] {
		a.mu.Unlock()
		return
	}
	a.ending[p.Pid] = true
	a.mu.Unlock()
	a.ends.Add(1)
	go func() {
		defer func() {
			a.mu.Lock()
			delete(a.ending, p.Pid)
			a.mu.Unlock()
			a.ends.Done()
		}()
		a.sys.Close(p.Pid)
		force, ok := a.sys.(forcer)
		if !ok || !inTray(p.Name) {
			return
		}
		a.wait(trayWait)
		if still != nil && !still() {
			return
		}
		for _, q := range a.sys.Running() {
			if q.Pid == p.Pid && strings.EqualFold(q.Name, p.Name) {
				if err := force.Force(p.Pid); err != nil {
					a.note(p.Name + " stayed in the tray and could not be made to end: " + err.Error())
				}
				return
			}
		}
	}()
}

// runningApp is a program that runs now, as the picker shows it.
type runningApp struct {
	Name   string `json:"name"`  // what goes on the list
	Label  string `json:"label"` // what a person calls it
	Listed bool   `json:"listed"`
}

// The names people know programs by, for the ones whose file says little.
var appLabels = map[string]string{
	"chrome": "Google Chrome", "msedge": "Microsoft Edge", "brave": "Brave", "firefox": "Firefox", "opera": "Opera",
	"discord": "Discord", "steam": "Steam", "telegram": "Telegram", "spotify": "Spotify", "whatsapp": "WhatsApp",
	"slack": "Slack", "code": "Visual Studio Code", "winword": "Word", "excel": "Excel", "powerpnt": "PowerPoint",
	"outlook": "Outlook", "ms-teams": "Microsoft Teams", "teams": "Microsoft Teams", "notepad": "Notepad",
	"obs64": "OBS Studio", "epicgameslauncher": "Epic Games", "battle.net": "Battle.net", "riotclientservices": "Riot Client",
	"leagueclient": "League of Legends", "cs2": "Counter-Strike 2", "vlc": "VLC", "zoom": "Zoom", "signal": "Signal",
}

// Windows' own programs with a window: never worth listing.
var appsLeftOut = []string{"explorer", "applicationframehost", "textinputhost", "systemsettings", "shellexperiencehost",
	"searchhost", "startmenuexperiencehost", "lockapp", "deepfocus"}

func appLabel(name string) string {
	if l, ok := appLabels[strings.ToLower(name)]; ok {
		return l
	}
	if name == "" {
		return name
	}
	return strings.ToUpper(name[:1]) + name[1:]
}

// running gives the programs a person could list, once each, by the name a person knows: on Windows those with a
// window and the tray programs, which may have none; elsewhere the running apps.
func (a *App) running() []runningApp {
	_, rule, _ := a.closed(a.clock())
	var found []Front
	if lister, ok := a.sys.(windowLister); ok {
		found, _ = lister.Windows()
		for _, p := range a.sys.Running() {
			if inTray(p.Name) {
				found = append(found, p)
			}
		}
	} else {
		found = a.sys.Running()
	}
	out := []runningApp{}
	seen := map[string]bool{}
	for _, p := range found {
		name, ok := cleanApp(p.Name)
		low := strings.ToLower(name)
		if !ok || p.Pid == os.Getpid() || seen[low] || slices.Contains(appsLeftOut, low) || strings.HasPrefix(low, "deepfocus") {
			continue
		}
		seen[low] = true
		out = append(out, runningApp{Name: name, Label: appLabel(name), Listed: listsApp(rule.Apps, name, p.ID)})
	}
	slices.SortFunc(out, func(x, y runningApp) int { return strings.Compare(strings.ToLower(x.Label), strings.ToLower(y.Label)) })
	return out
}

// runningRoute: GET names the programs that run; POST {"close": true} asks the listed ones to end now.
func (a *App) runningRoute(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodPost {
		var in struct {
			Close bool `json:"close"`
		}
		if !read(r, &in) || !in.Close {
			refuse(w, http.StatusBadRequest, "The request could not be read.")
			return
		}
		_, rule, _ := a.closed(a.clock())
		// Asked by the person: a tray app is made to end after the wait, closed or not.
		say(w, 200, map[string]any{"asked": a.closeListed(rule, nil), "apps": a.running()})
		return
	}
	say(w, 200, map[string]any{"apps": a.running()})
}
