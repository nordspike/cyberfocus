package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"
)

// Reading the record: the lines become stretches of time, each in exactly one state, and the stretches become days.
// States, by their letter in a day's strip: a active, i idle, p paused, z asleep, o off (or asleep, where the
// computer cannot tell), n recorder not running, x record off. A dot is a minute that has not come yet.

const (
	gapSec  = 150 // no line for this long: the run was not alive
	gapShow = 300 // a stretch of "not running" this long is listed as a gap
	states  = "aipzonx"
)

var stateName = map[byte]string{'a': "active", 'i': "idle", 'p': "paused", 'z': "asleep", 'o': "off", 'n': "norun", 'x': "recoff"}

type seg struct {
	from, to               int64 // Unix seconds
	state                  byte
	app, id, browser, host string
}

type Share struct {
	Name string `json:"name"`
	ID   string `json:"id,omitempty"` // an app's identifier
	In   string `json:"in,omitempty"` // a site's browser
	// An app that is a browser: its time is told again by site, so a reader can show the sites in its place.
	Browser bool  `json:"browser,omitempty"`
	S       int64 `json:"s"`
}

type Span struct {
	From int64 `json:"from"`
	To   int64 `json:"to"`
}

type Day struct {
	Day   string           `json:"day"`
	Len   int64            `json:"len"`   // the seconds of the day that have passed; the states add up to it
	Secs  map[string]int64 `json:"secs"`  // by state
	Apps  []Share          `json:"apps"`  // active time by the app in front
	Sites []Share          `json:"sites"` // a browser's active time by site; an empty name is "site not known"
	Strip string           `json:"strip"` // one letter a minute
	Gaps  []Span           `json:"gaps"`  // recorder not running
	Long  Span             `json:"long"`  // the longest unbroken active stretch
	Notes []NoteAt         `json:"notes"` // the answers to the check-ins
}

// NoteAt is what the person said they were doing from From to At (Unix seconds).
type NoteAt struct {
	At   int64  `json:"at"`
	From int64  `json:"from"`
	Text string `json:"text"`
}

// timeline walks the lines in the order of their time and gives the stretches from the beginning of time to `end`.
func timeline(ls []line, end int64) []seg {
	sort.SliceStable(ls, func(i, j int) bool {
		if ls[i].T/1000 != ls[j].T/1000 {
			return ls[i].T < ls[j].T
		}
		return ls[i].N < ls[j].N
	})
	var (
		segs                 []seg
		cursor, alive, awake int64
		on, running, paused  bool
		idle                 bool
		front                line
		tabs                 = map[string]line{}
	)
	state := func() seg {
		switch {
		case !on:
			return seg{state: 'x'}
		case !running:
			return seg{state: 'n'}
		case paused:
			return seg{state: 'p'}
		case idle:
			return seg{state: 'i'}
		}
		g := seg{state: 'a', app: front.App, id: front.ID}
		if g.browser = browserKey(front.ID, front.App); g.browser != "" {
			g.host = tabs[g.browser].Host
		}
		return g
	}
	put := func(g seg, to int64) {
		if to <= cursor {
			return
		}
		g.from, g.to = cursor, to
		segs = append(segs, g)
		cursor = to
	}
	emit := func(to int64) { put(state(), to) }

	for _, l := range ls {
		// A filed block's line lies at the block's start, written later: it says nothing of the computer.
		if l.K == "block" {
			continue
		}
		t := l.T / 1000
		if t < cursor {
			t = cursor
		}
		// No sign of life for a while: the stretch ends at the last sign, and what follows names the gap.
		if on && running && t-alive > gapSec {
			emit(alive)
			gap := byte('z')
			if l.K == "start" {
				switch {
				case l.Boot/1000 > alive:
					gap = 'o'
				case l.Awake > 0 && awake > 0 && (l.Awake-awake)/1000 < t-alive-gapSec:
					gap = 'o'
				default:
					gap = 'n'
				}
			}
			put(seg{state: gap}, t)
		}
		switch l.K {
		case "set":
			if l.On != nil {
				emit(t)
				on = *l.On
				running = running && on
			}
		case "start":
			emit(t)
			on, running, paused, idle, front, tabs = true, true, false, false, line{}, map[string]line{}
			alive, awake = t, l.Awake
		case "beat":
			alive = t
			if l.Awake > 0 {
				awake = l.Awake
			}
		case "app":
			emit(t)
			front, alive = l, t
		case "tab":
			emit(t)
			tabs[l.Browser], alive = l, t
		case "idle":
			since := l.Since / 1000
			if since > t {
				since = t
			}
			emit(since) // does nothing when `since` lies before the last change: the idle time is held to it
			idle, alive = true, t
		case "back":
			emit(t)
			idle, alive = false, t
		case "pause":
			emit(t)
			paused, alive = true, t
		case "resume":
			emit(t)
			paused, alive = false, t
		}
	}
	if on && running && end-alive > gapSec {
		emit(alive)
		put(seg{state: 'n'}, end)
	}
	emit(end)
	return segs
}

// days reads the lines into one Day for each date from `from` to `to` (both at their local midnight).
func days(ls []line, from, to, now time.Time) []Day {
	segs := timeline(ls, now.Unix())
	var out []Day
	for d := from; !d.After(to); d = d.AddDate(0, 0, 1) {
		one := summarize(segs, d, d.AddDate(0, 0, 1), now)
		one.Notes = []NoteAt{}
		for _, l := range ls {
			if at := l.T / 1000; l.K == "note" && l.Text != "" && at >= d.Unix() && at < d.AddDate(0, 0, 1).Unix() {
				one.Notes = append(one.Notes, NoteAt{At: at, From: l.Since / 1000, Text: l.Text})
			}
		}
		out = append(out, one)
	}
	return out
}

func summarize(segs []seg, start, end, now time.Time) Day {
	s0, s1 := start.Unix(), end.Unix()
	lim := min(s1, now.Unix())
	if lim < s0 {
		lim = s0
	}
	d := Day{Day: start.Format("2006-01-02"), Len: lim - s0, Secs: map[string]int64{}, Apps: []Share{}, Sites: []Share{}, Gaps: []Span{}}
	minutes := int((s1 - s0) / 60)
	counts := make([][len(states)]int32, minutes)
	apps, sites := map[[2]string]int64{}, map[[2]string]int64{}
	var run, gap Span
	closeGap := func() {
		if gap.To-gap.From >= gapShow {
			d.Gaps = append(d.Gaps, gap)
		}
		gap = Span{}
	}
	for _, g := range segs {
		a, b := max(g.from, s0), min(g.to, lim)
		if b <= a {
			continue
		}
		d.Secs[stateName[g.state]] += b - a
		if g.state == 'a' {
			apps[[2]string{g.app, g.id}] += b - a
			if g.browser != "" {
				sites[[2]string{g.host, g.browser}] += b - a
			}
			if run.To != a {
				run = Span{From: a}
			}
			run.To = b
			if run.To-run.From > d.Long.To-d.Long.From {
				d.Long = run
			}
		}
		if g.state == 'n' {
			if gap.To != a {
				closeGap()
				gap.From = a
			}
			gap.To = b
		}
		which := strings.IndexByte(states, g.state)
		for m := (a - s0) / 60; s0+m*60 < b; m++ {
			counts[m][which] += int32(min(b, s0+(m+1)*60) - max(a, s0+m*60))
		}
	}
	closeGap()
	strip := make([]byte, minutes)
	for m := range strip {
		strip[m] = '.'
		if s0+int64(m)*60 < lim {
			best := 0
			for i := range counts[m] {
				if counts[m][i] > counts[m][best] {
					best = i
				}
			}
			strip[m] = states[best]
		}
	}
	d.Strip = string(strip)
	for k, s := range apps {
		d.Apps = append(d.Apps, Share{Name: k[0], ID: k[1], S: s, Browser: browserKey(k[1], k[0]) != ""})
	}
	for k, s := range sites {
		d.Sites = append(d.Sites, Share{Name: k[0], In: k[1], S: s})
	}
	for _, list := range [][]Share{d.Apps, d.Sites} {
		sort.Slice(list, func(i, j int) bool {
			if list[i].S != list[j].S {
				return list[i].S > list[j].S
			}
			return list[i].Name+list[i].ID+list[i].In < list[j].Name+list[j].ID+list[j].In
		})
	}
	return d
}

// Days reads a stretch of dates from the files: the files before it back to the last start (for the state it
// starts in), the files in it, and the first file after it (which names a gap at its end).
func (r *Recorder) Days(from, to string, now time.Time) ([]Day, error) {
	a, err1 := time.ParseInLocation("2006-01-02", from, time.Local)
	b, err2 := time.ParseInLocation("2006-01-02", to, time.Local)
	if err1 != nil || err2 != nil || b.Before(a) || b.Sub(a) > 31*24*time.Hour {
		return nil, errors.New("The dates must be a start and an end, at most a month apart.")
	}
	var earlier, in []string
	var after string
	for _, f := range dayFiles(r.dir) {
		switch name := strings.TrimSuffix(filepath.Base(f), ".jsonl"); {
		case name < from:
			earlier = append(earlier, f)
		case name > to:
			if after == "" {
				after = f
			}
		default:
			in = append(in, f)
		}
	}
	read := func(f string) ([]line, error) {
		blob, err := os.ReadFile(f)
		return parseLines(blob), err
	}
	// The program runs for days on one start, and a day's file need not hold one:
	// the files before the stretch are read backwards until one does.
	var ls []line
	for i := len(earlier) - 1; i >= 0; i-- {
		got, err := read(earlier[i])
		if err != nil {
			return nil, err
		}
		ls = append(got, ls...)
		if slices.ContainsFunc(got, func(l line) bool { return l.K == "start" }) {
			break
		}
	}
	for _, f := range append(in, after) {
		if f == "" {
			continue
		}
		got, err := read(f)
		if err != nil {
			return nil, err
		}
		ls = append(ls, got...)
	}
	return days(ls, a, b, now), nil
}
