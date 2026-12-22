// Deep Focus: the small app that serves the panel on this computer.
//
// Started plainly it makes sure the server runs, opens the panel in the browser (on Windows in a window of its own) and ends.
// The server is the same program with -serve: it stays, apart from the one that started it,
// so a second start finds it and only opens the panel. A start from a newer copy of the
// program takes the older server's place, so the panel he gets is the one he opened.
package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"errors"
	"flag"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"time"

	"deepfocus/rel"
	"deepfocus/team"
)

//go:embed panel.html
var panel []byte

// The browser keeps the panel's lines per address, so the port never changes.
// The panel holds the same number (src/state/carry.ts).
const Port = 47800

// Set by -no-open: a script started this, so nothing is put on the screen.
var unseen bool

// Set by -data: another folder for the rule and the record than this person's own. Tests and the demo use it.
var folder string

// How long an older copy gets to end.
var makeWay = 3 * time.Second

const lookEvery = 5 * time.Second

const (
	down    = iota // nothing answers
	up             // Deep Focus answers
	foreign        // another program holds the port
)

func main() {
	serve := flag.Bool("serve", false, "serve in this process until it is stopped")
	port := flag.Int("port", Port, "the port on 127.0.0.1")
	flag.BoolVar(&unseen, "no-open", false, "open no browser and show no dialog")
	flag.StringVar(&folder, "data", "", "the folder for the rule and the record (default: this person's own)")
	menu := flag.Bool("start-menu", false, "put the launcher into the Start menu and end (Windows; the program asks itself)")
	crm := flag.String("crm", crmHome, "the CRM the tasks are asked of, an https address")
	gateOff := flag.Bool("gate-off", false, "take the gate off this computer and end: the script out of the setting, auto-detect as it was (Windows; stop the program first)")
	flag.Parse()
	// One small job, apart from the copy that serves: nothing is opened, and what fails is said to the one who asked.
	if *menu {
		if err := startMenu(); err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		return
	}
	if *gateOff {
		dir, err := folder, error(nil)
		if dir == "" {
			dir, err = dataDir()
		}
		if err == nil {
			err = clearPAC("http://127.0.0.1:"+strconv.Itoa(*port)+"/proxy.pac", filepath.Join(dir, "gate-before.json"))
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, "The gate could not be taken off:", err)
			os.Exit(1)
		}
		// The setting left the program: its proof proves nothing now.
		os.Remove(filepath.Join(dir, "gate.json"))
		return
	}
	addr := "127.0.0.1:" + strconv.Itoa(*port)
	url := "http://" + addr + "/"
	// A firm's org.json beside the program is kept in the data folder, before a download moves into its own place.
	orgSaid := ""
	if dir, err := dataFolder(); err == nil {
		if self, err := os.Executable(); err == nil {
			_, _, orgSaid = team.Adopt(filepath.Dir(self), dir)
		}
	}

	// The file's whole sum names a release; its first twelve signs name this copy everywhere else.
	sum := mine()
	build := sum
	if len(sum) > 12 {
		build = sum[:12]
	}

	if *serve {
		// It ends a moment after it is asked, so the answer still goes out.
		quit := func() { time.AfterFunc(200*time.Millisecond, func() { os.Exit(0) }) }
		dir, err := folder, error(nil)
		if dir == "" {
			dir, err = dataDir()
		}
		var app *App
		if err == nil {
			app, err = newApp(dir, *port, build, newSystem(), time.Now)
		}
		if err == nil && orgSaid != "" {
			app.note(orgSaid)
		}
		if err == nil {
			// The check-in's question, outside the panel. It never holds a look up.
			app.pop = func(sound bool) { go popUp(url, dir, sound) }
		}
		if err == nil && *crm != crmHome {
			app.crm = newCRM(*crm, filepath.Join(dir, "crm.json"), time.Now)
		}
		if err == nil {
			err = writeExtension(dir)
		}
		if err != nil {
			fail(fmt.Errorf("CyberFocus could not open its folder: %v.", err))
		}
		// Where this copy lies, whether that is the program's own place, and the two things that follow from it:
		// the entry that starts it at login, and updates. A copy on a folder of its own (a test, the demo) settles neither.
		home := installHome()
		app.exe, _ = os.Executable()
		app.installed = home != "" && app.exe != "" && samePath(filepath.Dir(app.exe), home)
		app.login = newLogin()
		if app.installed {
			app.menu = func() error { return apart(app.exe, "-start-menu") }
		}
		builtAt, _ := strconv.ParseInt(built, 10, 64)
		at := ""
		if folder == "" && app.installed {
			at = home
		}
		var key ed25519.PublicKey
		keys, _ := rel.Keys(updatePub)
		if len(keys) > 0 {
			key = keys[0]
		}
		app.upd = newUpdater(filepath.Join(dir, "update.json"), key, at, ".exe", sum, builtAt, func(path string) error {
			// Started plainly, the new copy asks this one to end and serves in its place.
			cmd := exec.Command(path, childArgs(*port)[1:]...)
			detach(cmd)
			if err := cmd.Start(); err != nil {
				return err
			}
			return cmd.Process.Release()
		}, time.Now)
		if len(keys) > 1 {
			app.upd.spare = keys[1:]
		}
		if app.upd.State().Can {
			go func() {
				last := ""
				for wait := time.Minute; ; wait = time.Hour {
					time.Sleep(wait)
					if said := app.upd.Check(); said != last {
						app.note("Update check: " + said)
						last = said
					}
				}
			}()
		}
		// The sampler: a look every five seconds, for the record and for the apps a closed list names.
		go func() {
			app.Tick()
			for range time.Tick(lookEvery) {
				app.Tick()
			}
		}()
		srv := &http.Server{Handler: handler(panel, *port, build, quit, app), ReadHeaderTimeout: 5 * time.Second}
		ln, err := net.Listen("tcp", addr)
		if err != nil {
			fail(err)
		}
		// Only a copy that has served for a while takes the place (takePlace). A copy on a folder of its own settles nothing.
		if folder == "" {
			time.AfterFunc(settleIn, func() { app.takePlace(home, builtAt) })
		}
		fail(srv.Serve(ln))
	}
	// On Windows a copy started from a download puts itself in its own place and goes on from there.
	// When a newer copy already lives there (an update came since the download), that one goes on.
	if home := installHome(); home != "" && folder == "" && build != "" {
		if self, err := os.Executable(); err == nil {
			builtAt, _ := strconv.ParseInt(built, 10, 64)
			at := newer(home, self, builtAt)
			if at == "" {
				if to, err := settle(self, home, build, ".exe"); err == nil && !samePath(to, self) {
					at = to
				}
			}
			if at != "" {
				cmd := exec.Command(at, os.Args[1:]...)
				detach(cmd)
				if cmd.Start() == nil {
					cmd.Process.Release()
					return
				}
			}
		}
	}
	if err := ready(url, *port, build, start); err != nil {
		// A copy that does not come up gives the place back to the one named as current: after an update,
		// the copy before it. That copy has none to fall back on, so this is one step at most.
		if home := installHome(); home != "" && folder == "" {
			if self, e := os.Executable(); e == nil {
				if at, _ := inPlace(home, self); at != "" {
					cmd := exec.Command(at, os.Args[1:]...)
					detach(cmd)
					if cmd.Start() == nil {
						cmd.Process.Release()
						fmt.Fprintln(os.Stderr, err)
						os.Exit(1)
					}
				}
			}
		}
		fail(err)
	}
	if !unseen {
		if err := open(url); err != nil {
			fail(fmt.Errorf("CyberFocus runs at %s, but the browser could not be opened: %v.", url, err))
		}
	}
}

// dataFolder is -data's folder, or this person's own.
func dataFolder() (string, error) {
	if folder != "" {
		return folder, nil
	}
	return dataDir()
}

// mine names this copy of the program by what is in its file, so a start can tell an older copy is still serving.
func mine() string {
	self, err := os.Executable()
	if err != nil {
		return ""
	}
	file, err := os.Open(self)
	if err != nil {
		return ""
	}
	defer file.Close()
	sum := sha256.New()
	if _, err := io.Copy(sum, file); err != nil {
		return ""
	}
	return hex.EncodeToString(sum.Sum(nil))
}

// ready makes sure this build serves the address: it starts the server, leaves its own alone,
// and takes the place of another copy's.
func ready(url string, port int, build string, start func(int) error) error {
	who, theirs, theirBuilt := peek(url)
	mine, _ := strconv.ParseInt(built, 10, 64)
	switch {
	case who == foreign:
		return fmt.Errorf("Port %d on this computer is taken by another program, so CyberFocus cannot start.", port)
	case who == up && (theirs == build || theirBuilt > mine):
		// This build serves, or one built after it: a start never puts a computer back a release.
		return nil
	case who == up && !retire(url):
		return errors.New("An older CyberFocus is still running and did not make way. Log out and back in, then open CyberFocus again.")
	}
	if err := start(port); err != nil {
		return fmt.Errorf("CyberFocus could not start: %v.", err)
	}
	// A first start is slow where a virus scanner reads a new program before it lets it run.
	if !wait(url, build, 15*time.Second) {
		return errors.New("CyberFocus did not start within fifteen seconds.")
	}
	return nil
}

// look asks the address who is there, and which build.
func look(url string) (int, string) {
	who, build, _ := peek(url)
	return who, build
}

// peek is that look with one thing more: when the copy that answers was built (0 when it does not say).
func peek(url string) (int, string, int64) {
	client := &http.Client{Timeout: 700 * time.Millisecond}
	res, err := client.Head(url)
	if err != nil {
		return down, "", 0
	}
	res.Body.Close()
	if res.Header.Get("X-Deep-Focus") == "1" {
		at, _ := strconv.ParseInt(res.Header.Get("X-Deep-Focus-Built"), 10, 64)
		return up, res.Header.Get("X-Deep-Focus-Build"), at
	}
	return foreign, "", 0
}

func wait(url, build string, limit time.Duration) bool {
	for end := time.Now().Add(limit); time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
		if who, theirs := look(url); who == up && theirs == build {
			return true
		}
	}
	return false
}

// retire asks the copy that serves the address to end, and says whether it did.
func retire(url string) bool {
	req, err := http.NewRequest(http.MethodPost, url+"quit", nil)
	if err != nil {
		return false
	}
	req.Header.Set("X-Deep-Focus-Quit", "1")
	client := &http.Client{Timeout: 700 * time.Millisecond}
	if res, err := client.Do(req); err == nil {
		res.Body.Close()
	}
	for end := time.Now().Add(makeWay); time.Now().Before(end); time.Sleep(50 * time.Millisecond) {
		if who, _ := look(url); who == down {
			return true
		}
	}
	return false
}

// childArgs is how the server is started. It puts nothing on the screen:
// when two starts race, the one that finds the port taken ends quietly.
func childArgs(port int) []string {
	args := []string{"-serve", "-port", strconv.Itoa(port), "-no-open"}
	if folder != "" {
		args = append(args, "-data", folder)
	}
	return args
}

// start runs this same program as the server, on its own, so it outlives this one.
func start(port int) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(self, childArgs(port)...)
	detach(cmd)
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

func open(url string) error {
	switch runtime.GOOS {
	case "darwin":
		return exec.Command("open", url).Run()
	case "windows":
		// A window of its own where one can be had and comes up, the browser's tab otherwise (show).
		dir := folder
		if dir == "" {
			dir, _ = dataDir()
		}
		return show(url, func() bool { return ownWindow(url, dir) }, func() error {
			return exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Run()
		}, windowIn)
	default:
		return exec.Command("xdg-open", url).Run()
	}
}

// fail says what went wrong where it will be seen, and ends. Started by a double-click there is no terminal, so a dialog says it too.
func fail(err error) {
	fmt.Fprintln(os.Stderr, err)
	if !unseen {
		alert(err.Error())
	}
	os.Exit(1)
}
