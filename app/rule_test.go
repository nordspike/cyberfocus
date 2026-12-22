package main

import (
	"math/rand"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCleanSite(t *testing.T) {
	for _, c := range []struct {
		in, want string
		ok       bool
	}{
		{"https://www.YouTube.com/watch?v=1", "youtube.com", true},
		{"youtube.com/feed", "youtube.com", true},
		{"  m.youtube.com  ", "m.youtube.com", true},
		{"http://twitch.tv:443/x", "twitch.tv", true},
		{"WWW.hltv.org", "hltv.org", true},
		{"", "", false},
		{"localhost", "", false},
		{"127.0.0.1", "", false},
		{"http://127.0.0.1:47800/", "", false},
		{"bad host!.com", "", false},
		{".com", "", false},
		{"a..b", "", false},
		{"-bad.com", "", false},
	} {
		got, ok := cleanSite(c.in)
		if got != c.want || ok != c.ok {
			t.Errorf("cleanSite(%q) = %q, %v; want %q, %v", c.in, got, ok, c.want, c.ok)
		}
	}
}

func TestSiteOf(t *testing.T) {
	sites := []string{"youtube.com", "twitch.tv"}
	for host, want := range map[string]string{
		"youtube.com":          "youtube.com",
		"www.youtube.com":      "youtube.com",
		"music.youtube.com":    "youtube.com",
		"notyoutube.com":       "",
		"youtube.com.evil.org": "",
		"clips.twitch.tv":      "twitch.tv",
		"youtube.com.":         "youtube.com", // the same site, written with its last dot
		"WWW.YouTube.com.":     "youtube.com",
		"":                     "",
	} {
		if got := siteOf(host, sites); got != want {
			t.Errorf("siteOf(%q) = %q, want %q", host, got, want)
		}
	}
}

func at(day, hhmm string) time.Time {
	tm, err := time.ParseInLocation("2006-01-02 15:04", day+" "+hhmm, time.Local)
	if err != nil {
		panic(err)
	}
	return tm
}

func TestHoursThatWrapOverMidnight(t *testing.T) {
	r := Rule{Sites: []string{"youtube.com"}, From: "22:00", To: "17:00"}
	for _, c := range []struct {
		now   string
		on    bool
		until time.Time
	}{
		{"23:00", true, at("2026-12-09", "17:00")},
		{"03:00", true, at("2026-12-08", "17:00")},
		{"16:59", true, at("2026-12-08", "17:00")},
		{"17:00", false, time.Time{}},
		{"21:59", false, time.Time{}},
		{"22:00", true, at("2026-12-09", "17:00")},
	} {
		got := closedAt(r, Focus{}, at("2026-12-08", c.now))
		if got.On != c.on || !got.Until.Equal(c.until) {
			t.Errorf("at %s: closed %v until %v; want %v until %v", c.now, got.On, got.Until, c.on, c.until)
		}
		if c.on && got.Why != "hours" {
			t.Errorf("at %s: why = %q, want hours", c.now, got.Why)
		}
	}
}

func TestHoursInsideOneDay(t *testing.T) {
	r := Rule{From: "09:00", To: "12:30"}
	if got := closedAt(r, Focus{}, at("2026-12-08", "08:59")); got.On {
		t.Error("closed before the hours")
	}
	got := closedAt(r, Focus{}, at("2026-12-08", "09:00"))
	if !got.On || !got.Until.Equal(at("2026-12-08", "12:30")) {
		t.Errorf("at 09:00: %+v", got)
	}
	if got := closedAt(r, Focus{}, at("2026-12-08", "12:30")); got.On {
		t.Error("closed after the hours")
	}
}

func TestABlockCloses(t *testing.T) {
	now := at("2026-12-08", "10:00")
	end := now.Add(50 * time.Minute)
	got := closedAt(Rule{}, Focus{Until: end.UnixMilli(), Goal: "the offer"}, now)
	if !got.On || got.Why != "block" || !got.Until.Equal(end) {
		t.Errorf("in a block: %+v", got)
	}
	if got := closedAt(Rule{}, Focus{Until: end.UnixMilli()}, end); got.On {
		t.Error("still closed at the block's end")
	}
	// A block inside closed hours: closed until the later of the two.
	r := Rule{From: "09:00", To: "12:00"}
	if got := closedAt(r, Focus{Until: end.UnixMilli()}, now); !got.Until.Equal(at("2026-12-08", "12:00")) {
		t.Errorf("block inside hours: until %v", got.Until)
	}
}

func TestCleanRule(t *testing.T) {
	r, err := cleanRule(Rule{
		Sites: []string{"https://www.youtube.com/", "youtube.com", "Twitch.tv", "not a site"},
		Apps:  []string{" Spotify.app ", "spotify", "Steam.exe", ""},
		From:  "22:00", To: "17:00",
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(r.Sites) != 2 || r.Sites[0] != "youtube.com" || r.Sites[1] != "twitch.tv" {
		t.Errorf("sites = %v", r.Sites)
	}
	if len(r.Apps) != 2 || r.Apps[0] != "Spotify" || r.Apps[1] != "Steam" {
		t.Errorf("apps = %v", r.Apps)
	}
	for _, bad := range []Rule{{From: "22:00"}, {From: "25:00", To: "01:00"}, {From: "10:00", To: "10:00"}, {From: "9", To: "10:00"}} {
		if _, err := cleanRule(bad); err == nil {
			t.Errorf("hours %q to %q were taken", bad.From, bad.To)
		}
	}
}

func TestLoosens(t *testing.T) {
	base := Rule{Sites: []string{"youtube.com", "twitch.tv"}, Apps: []string{"Spotify"}, From: "22:00", To: "17:00"}
	with := func(f func(*Rule)) Rule {
		r := Rule{Sites: append([]string{}, base.Sites...), Apps: append([]string{}, base.Apps...), From: base.From, To: base.To}
		f(&r)
		return r
	}
	for name, c := range map[string]struct {
		next Rule
		want bool
	}{
		"the same":             {with(func(r *Rule) {}), false},
		"a site added":         {with(func(r *Rule) { r.Sites = append(r.Sites, "rumble.com") }), false},
		"a site removed":       {with(func(r *Rule) { r.Sites = r.Sites[:1] }), true},
		"a site made narrower": {with(func(r *Rule) { r.Sites[0] = "m.youtube.com" }), true},
		"an app removed":       {with(func(r *Rule) { r.Apps = nil }), true},
		"an app in other case": {with(func(r *Rule) { r.Apps[0] = "spotify" }), false},
		"hours made longer":    {with(func(r *Rule) { r.To = "18:00" }), false},
		"hours made shorter":   {with(func(r *Rule) { r.To = "16:00" }), true},
		"hours moved":          {with(func(r *Rule) { r.From, r.To = "23:00", "18:00" }), true},
		"hours removed":        {with(func(r *Rule) { r.From, r.To = "", "" }), true},
	} {
		if got := loosens(base, c.next); got != c.want {
			t.Errorf("%s: loosens = %v, want %v", name, got, c.want)
		}
	}
	wide := Rule{Sites: []string{"m.youtube.com"}}
	if loosens(wide, Rule{Sites: []string{"youtube.com"}}) {
		t.Error("a wider name was read as loosening")
	}
	if loosens(Rule{}, base) {
		t.Error("hours on a rule without hours were read as loosening")
	}
}

// Over thousands of made-up rules: a change that is let through never opens a site, an app or a minute that was closed.
func TestNothingLetThroughOpensWhatWasClosed(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	names := []string{"youtube.com", "m.youtube.com", "twitch.tv", "clips.twitch.tv", "hltv.org", "rumble.com"}
	apps := []string{"Spotify", "Steam", "Discord"}
	hours := []string{"", "00:00", "06:15", "09:00", "12:30", "17:00", "22:00", "23:45"}
	pick := func() Rule {
		var r Rule
		for _, n := range names {
			if rng.Intn(2) == 0 {
				r.Sites = append(r.Sites, n)
			}
		}
		for _, a := range apps {
			if rng.Intn(2) == 0 {
				r.Apps = append(r.Apps, a)
			}
		}
		from, to := hours[rng.Intn(len(hours))], hours[rng.Intn(len(hours))]
		if from != "" && to != "" && from != to {
			r.From, r.To = from, to
		}
		return r
	}
	day := at("2026-12-08", "00:00")
	for i := 0; i < 4000; i++ {
		old, next := pick(), pick()
		if loosens(old, next) {
			continue
		}
		for _, host := range []string{"youtube.com", "www.youtube.com", "m.youtube.com", "twitch.tv", "clips.twitch.tv", "hltv.org", "rumble.com"} {
			if siteOf(host, old.Sites) != "" && siteOf(host, next.Sites) == "" {
				t.Fatalf("%v to %v opens %s", old, next, host)
			}
		}
		for _, a := range old.Apps {
			if !listsApp(next.Apps, a, "") {
				t.Fatalf("%v to %v opens the app %s", old, next, a)
			}
		}
		for m := 0; m < 1440; m += 15 {
			now := day.Add(time.Duration(m) * time.Minute)
			if closedAt(old, Focus{}, now).On && !closedAt(next, Focus{}, now).On {
				t.Fatalf("%v to %v opens %s", old, next, now.Format("15:04"))
			}
		}
	}
}

func TestListsAnAppByNameOrId(t *testing.T) {
	apps := []string{"Spotify", "com.valvesoftware.steam"}
	if !listsApp(apps, "spotify", "com.spotify.client") {
		t.Error("an app was not found by its name")
	}
	if !listsApp(apps, "Steam", "com.valvesoftware.steam") {
		t.Error("an app was not found by its id")
	}
	if listsApp(apps, "Spotify Helper", "com.spotify.helper") {
		t.Error("another app was taken for a listed one")
	}
}

// A new computer closes the list in working hours too, so nothing waits on a block being started.
func TestANewComputerClosesTheListInWorkingHours(t *testing.T) {
	r := starterRule()
	if r.From != "09:00" || r.To != "17:00" {
		t.Fatalf("starter hours %q to %q", r.From, r.To)
	}
	if clean, err := cleanRule(r); err != nil || clean.From != "09:00" || clean.To != "17:00" {
		t.Errorf("cleaned: %+v %v", clean, err)
	}
	a, err := newApp(t.TempDir(), 47800, "b1", &fakeSys{}, func() time.Time { return clock(day, "10:00:00") })
	if err != nil {
		t.Fatal(err)
	}
	if s := a.now(); !s.Closed || s.Why != "hours" {
		t.Errorf("at 10:00 on a new computer: closed %v by %q", s.Closed, s.Why)
	}
}

// A computer that kept a list from before the working hours gets 09:00 to 17:00 once. The program notes that it did,
// so hours cleared by hand afterwards stay cleared.
func TestAnOlderListGetsTheWorkingHoursOnce(t *testing.T) {
	dir := t.TempDir()
	if err := save(filepath.Join(dir, "rule.json"), Rule{V: 1, Sites: []string{"youtube.com"}, Apps: []string{}}); err != nil {
		t.Fatal(err)
	}
	evening := func() time.Time { return clock(day, "18:00:00") }
	a, err := newApp(dir, 47800, "b1", &fakeSys{}, evening)
	if err != nil {
		t.Fatal(err)
	}
	if a.rule.From != "09:00" || a.rule.To != "17:00" {
		t.Fatalf("after the first start: %q to %q", a.rule.From, a.rule.To)
	}
	var kept Rule
	if !load(filepath.Join(dir, "rule.json"), &kept) || kept.From != "09:00" || kept.To != "17:00" || len(kept.Sites) != 1 {
		t.Errorf("on disk: %+v", kept)
	}
	if len(a.notes) != 1 || !strings.Contains(a.notes[0].What, "09:00 to 17:00") {
		t.Errorf("noted: %+v", a.notes)
	}
	// He clears the hours on purpose; the next start leaves them cleared.
	if err := save(filepath.Join(dir, "rule.json"), Rule{V: 1, Sites: []string{"youtube.com"}, Apps: []string{}}); err != nil {
		t.Fatal(err)
	}
	again, err := newApp(dir, 47800, "b1", &fakeSys{}, evening)
	if err != nil {
		t.Fatal(err)
	}
	if again.rule.From != "" || again.rule.To != "" || len(again.notes) != 0 {
		t.Errorf("after a clear by hand: %q to %q, notes %+v", again.rule.From, again.rule.To, again.notes)
	}
}

// Hours already set are never touched.
func TestSetHoursAreLeftAsTheyAre(t *testing.T) {
	dir := t.TempDir()
	if err := save(filepath.Join(dir, "rule.json"), Rule{V: 1, Sites: []string{"youtube.com"}, Apps: []string{}, From: "22:00", To: "06:00"}); err != nil {
		t.Fatal(err)
	}
	a, err := newApp(dir, 47800, "b1", &fakeSys{}, func() time.Time { return clock(day, "18:00:00") })
	if err != nil {
		t.Fatal(err)
	}
	if a.rule.From != "22:00" || a.rule.To != "06:00" || len(a.notes) != 0 {
		t.Errorf("%q to %q, notes %+v", a.rule.From, a.rule.To, a.notes)
	}
}
