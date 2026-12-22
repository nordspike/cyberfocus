package main

import (
	"encoding/base64"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"deepfocus/team"
)

// The check-in: every half hour of work the person is asked what they were doing, and a picture of the screen is
// kept. The answer is a line of the record, so it is in the day and in the week's report. The picture is for the
// person alone: it lies in this computer's data folder, is in no report, and nothing sends it anywhere.
// Both follow the record: off, in a pause, or away from the keys, nobody is asked and nothing is pictured, and
// what the record leaves out (a private app, a private window) is not pictured either.

const answerMax = 500 // letters in one answer

type CheckSet struct {
	V     int    `json:"v"`
	On    bool   `json:"on"`
	Every int    `json:"every"` // minutes
	Show  string `json:"show"`  // "quiet": in the panel only; "window": a small window; "sound": the window, with a sound
	Shots bool   `json:"shots"`
	Keep  int    `json:"keep"` // days a picture is kept
}

type checkAsk struct {
	Due   int64 `json:"due"`
	Since int64 `json:"since"`
	Shot  bool  `json:"shot"` // a picture was kept with this question
}

type shotsOut struct {
	Count int   `json:"count"`
	Bytes int64 `json:"bytes"`
}

type checkOut struct {
	Set   CheckSet `json:"set"`
	Shots shotsOut `json:"shots"`
}

type checkin struct {
	mu     sync.Mutex
	set    CheckSet
	last   int64 // since when the question asks: the start, the last answer, or the return from a long rest
	tick   int64 // the last look
	worked int64 // milliseconds at work since `last`
	rested int64 // milliseconds away from the keys in one stretch
	due    int64
	shot   bool
	popped bool
	tell   bool // the pictures stay on here from before: the panel says so once
}

// shooter is a system that can keep a picture of the screen in a file.
type shooter interface{ Shot(path string) error }

var (
	dayName  = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
	shotName = regexp.MustCompile(`^\d{2}-\d{2}$`)
	// A browser's private window says so in its title, in each browser's own words.
	privateWindow = regexp.MustCompile(`(?i)inprivate|incognito|private (browsing|window|tab)`)
)

func newCheckin(dir string, firm bool) *checkin {
	existing := team.Existing(dir)
	c := &checkin{set: CheckSet{V: 1, On: true, Every: 30, Show: "window", Shots: true, Keep: 14}}
	var kept CheckSet
	if load(filepath.Join(dir, "checkin.json"), &kept) && okSet(kept) {
		c.set = kept
	} else {
		// A new computer starts without pictures, a firm's asks every hour (22 Dec); one that ran before keeps what it had.
		// Kept at once, so the start is decided once.
		if !existing {
			c.set.Shots = false
			if firm {
				c.set.Every = 60
			}
		}
		save(filepath.Join(dir, "checkin.json"), c.set)
	}
	c.tell = team.Tell(dir, existing, c.set.Shots)
	return c
}

func okSet(s CheckSet) bool {
	return s.Every >= 5 && s.Every <= 240 && s.Keep >= 1 && s.Keep <= 90 && (s.Show == "quiet" || s.Show == "window" || s.Show == "sound")
}

// checkLook is the check-in's part of every look.
func (a *App) checkLook(now time.Time, inBlock bool) {
	c := a.check
	t := now.UnixMilli()
	on, idle, private := a.rec.Working()
	c.mu.Lock()
	defer c.mu.Unlock()
	every := int64(c.set.Every) * 60_000
	gap := t - c.tick
	c.tick = t
	anew := func() {
		// What was asked already stays as it was asked.
		if c.due == 0 {
			c.last, c.worked = t, 0
		}
	}
	// No look for minutes (the computer slept, the program was stopped) or a clock set back: that was not work.
	if c.last == 0 || gap < 0 || gap > 2*60_000 {
		anew()
		gap = 0
	}
	if !c.set.On || !on {
		anew()
		return
	}
	if idle {
		// A short rest is not work and does not start the count anew; a rest as long as the stretch does.
		if c.rested += gap; c.rested >= every {
			anew()
		}
		return
	}
	c.rested = 0
	c.worked += gap
	if c.due == 0 && c.worked >= every {
		c.due, c.shot, c.popped = t, false, false
		if c.set.Shots && !private {
			c.shot = a.shoot(now, c.set.Keep)
		}
	}
	// A block is not broken into: the question shows when it has ended.
	if c.due > 0 && !c.popped && !inBlock {
		c.popped = true
		if c.set.Show != "quiet" && a.pop != nil {
			a.pop(c.set.Show == "sound")
		}
	}
}

// shoot keeps one picture of the screen, and throws away the days older than `keep`. It says whether one was kept.
func (a *App) shoot(now time.Time, keep int) bool {
	sys, can := a.sys.(shooter)
	if !can {
		return false
	}
	if f, err := a.sys.Front(); err != nil || privateWindow.MatchString(f.Title) {
		return false
	}
	root := filepath.Join(a.dir, "shots")
	dir := filepath.Join(root, now.Format("2006-01-02"))
	if os.MkdirAll(dir, 0o700) != nil {
		return false
	}
	a.prune(now, keep)
	path := filepath.Join(dir, now.Format("15-04")+".jpg")
	if sys.Shot(path) != nil {
		os.Remove(path)
		return false
	}
	os.Chmod(path, 0o600)
	return true
}

// prune throws away the days of pictures older than `keep` days.
func (a *App) prune(now time.Time, keep int) {
	root := filepath.Join(a.dir, "shots")
	oldest := now.AddDate(0, 0, -keep).Format("2006-01-02")
	days, _ := os.ReadDir(root)
	for _, d := range days {
		if dayName.MatchString(d.Name()) && d.Name() < oldest {
			os.RemoveAll(filepath.Join(root, d.Name()))
		}
	}
}

// asked is the question as the panel shows it, or nil: none is due, or a block is running.
func (a *App) asked(inBlock bool) *checkAsk {
	c := a.check
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.due == 0 || inBlock {
		return nil
	}
	return &checkAsk{Due: c.due, Since: c.last, Shot: c.shot}
}

func (a *App) shotsKept() shotsOut {
	var out shotsOut
	filepath.WalkDir(filepath.Join(a.dir, "shots"), func(_ string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(d.Name(), ".jpg") {
			if info, err := d.Info(); err == nil {
				out.Count++
				out.Bytes += info.Size()
			}
		}
		return nil
	})
	return out
}

func (a *App) checkRoute(w http.ResponseWriter, r *http.Request) {
	c := a.check
	if r.Method == http.MethodPost {
		var in struct {
			Text  *string   `json:"text"`
			Skip  bool      `json:"skip"`
			Clear bool      `json:"clear"`
			Told  bool      `json:"told"`
			Set   *CheckSet `json:"set"`
		}
		if !read(r, &in) {
			refuse(w, http.StatusBadRequest, "The request could not be read.")
			return
		}
		now := a.clock()
		switch {
		case in.Set != nil:
			in.Set.V = 1
			if !okSet(*in.Set) {
				refuse(w, http.StatusBadRequest, "Those are not settings the check-in takes.")
				return
			}
			if save(filepath.Join(a.dir, "checkin.json"), *in.Set) != nil {
				refuse(w, http.StatusInternalServerError, "The check-in's settings could not be saved. Nothing changed.")
				return
			}
			c.mu.Lock()
			if c.set = *in.Set; !c.set.On {
				// Switched off, what was asked is asked no more.
				c.due = 0
			}
			c.mu.Unlock()
		case in.Told:
			if team.Told(a.dir) != nil {
				refuse(w, http.StatusInternalServerError, "That it was seen could not be kept.")
				return
			}
			c.mu.Lock()
			c.tell = false
			c.mu.Unlock()
		case in.Clear:
			if os.RemoveAll(filepath.Join(a.dir, "shots")) != nil {
				refuse(w, http.StatusInternalServerError, "The pictures could not be thrown away.")
				return
			}
		case in.Skip || in.Text != nil:
			text := ""
			if in.Text != nil {
				text = strings.Join(strings.Fields(clipText(*in.Text)), " ")
				if rs := []rune(text); len(rs) > answerMax {
					text = string(rs[:answerMax])
				}
				if text == "" {
					refuse(w, http.StatusBadRequest, "An answer is a few words.")
					return
				}
			}
			// The answer is written before the question goes: one that cannot be kept leaves it standing.
			c.mu.Lock()
			said := ""
			switch {
			case c.due == 0:
				said = "Nothing is asked just now."
			case text != "" && !a.rec.Note(now, c.last, text):
				c.mu.Unlock()
				refuse(w, http.StatusInternalServerError, "The answer was not kept: the record is off, or its file cannot be written. Switch the record on, or skip.")
				return
			default:
				c.due, c.last, c.worked = 0, now.UnixMilli(), 0
			}
			c.mu.Unlock()
			if said != "" {
				refuse(w, http.StatusConflict, said)
				return
			}
		}
	}
	c.mu.Lock()
	set := c.set
	c.mu.Unlock()
	a.prune(a.clock(), set.Keep)
	say(w, 200, checkOut{Set: set, Shots: a.shotsKept()})
}

// shotsOf lists one day's pictures, by the time in their names.
func (a *App) shotsOf(w http.ResponseWriter, r *http.Request) {
	day := r.URL.Query().Get("day")
	if !dayName.MatchString(day) {
		refuse(w, http.StatusBadRequest, "That is not a day.")
		return
	}
	names := []string{}
	files, _ := os.ReadDir(filepath.Join(a.dir, "shots", day))
	for _, f := range files {
		if name := strings.TrimSuffix(f.Name(), ".jpg"); shotName.MatchString(name) && name != f.Name() {
			names = append(names, name)
		}
	}
	say(w, 200, map[string][]string{"shots": names})
}

func (a *App) giveShot(w http.ResponseWriter, r *http.Request) {
	day, name := r.URL.Query().Get("day"), r.URL.Query().Get("name")
	if !dayName.MatchString(day) || !shotName.MatchString(name) {
		refuse(w, http.StatusBadRequest, "That is not a picture's name.")
		return
	}
	data, err := os.ReadFile(filepath.Join(a.dir, "shots", day, name+".jpg"))
	if err != nil {
		refuse(w, http.StatusNotFound, "That picture is not on this computer.")
		return
	}
	say(w, 200, map[string]string{"type": "image/jpeg", "data": base64.StdEncoding.EncodeToString(data)})
}
