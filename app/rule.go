package main

import (
	"errors"
	"strings"
	"time"
)

const (
	sitesMax = 200
	appsMax  = 40
)

// Rule is what closes, and when: in every block, and daily between From and To when both are set.
type Rule struct {
	V     int      `json:"v"`
	Sites []string `json:"sites"`
	Apps  []string `json:"apps"`
	From  string   `json:"from"`
	To    string   `json:"to"`
}

// Focus is the running block, as the panel told it.
type Focus struct {
	Until int64  `json:"until"` // Unix milliseconds; 0 for no block
	Goal  string `json:"goal"`
}

// Closed says whether the rule closes now, until when, and by what: "block" or "hours".
type Closed struct {
	On    bool
	Until time.Time
	Why   string
}

// The list a new computer starts with. Sites that work may need (mail, the ad managers) are left out on purpose.
// It closes in the working day too, so nothing waits on a block being started. Settings changes the hours.
func starterRule() Rule {
	return Rule{V: 1, Sites: []string{"youtube.com", "twitch.tv", "rumble.com", "hltv.org", "netflix.com", "tiktok.com"}, Apps: []string{},
		From: "09:00", To: "17:00"}
}

// cleanSite takes a link or a name and gives the site's name, without "www." and in small letters.
// A bare address made of numbers is refused: this computer's own is one of them.
func cleanSite(s string) (string, bool) {
	s = strings.ToLower(strings.TrimSpace(s))
	if i := strings.Index(s, "://"); i >= 0 {
		s = s[i+3:]
	}
	if i := strings.IndexAny(s, "/?#"); i >= 0 {
		s = s[:i]
	}
	if i := strings.LastIndex(s, "@"); i >= 0 {
		s = s[i+1:]
	}
	if i := strings.LastIndex(s, ":"); i >= 0 {
		s = s[:i]
	}
	s = strings.TrimPrefix(s, "www.")
	if len(s) > 253 || !strings.Contains(s, ".") {
		return "", false
	}
	letters := false
	for _, label := range strings.Split(s, ".") {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return "", false
		}
		for _, c := range label {
			switch {
			case c >= 'a' && c <= 'z':
				letters = true
			case c >= '0' && c <= '9', c == '-':
			default:
				return "", false
			}
		}
	}
	if !letters {
		return "", false
	}
	return s, true
}

// siteOf gives the listed name that closes a host, or "". A name closes itself and every name under it.
func siteOf(host string, sites []string) string {
	host = strings.TrimPrefix(strings.TrimSuffix(strings.ToLower(host), "."), "www.")
	if host == "" {
		return ""
	}
	for _, s := range sites {
		if host == s || strings.HasSuffix(host, "."+s) {
			return s
		}
	}
	return ""
}

func cleanApp(s string) (string, bool) {
	s = strings.Join(strings.Fields(s), " ")
	for _, end := range []string{".app", ".exe"} {
		if len(s) > len(end) && strings.EqualFold(s[len(s)-len(end):], end) {
			s = s[:len(s)-len(end)]
		}
	}
	if s == "" || len(s) > 80 || strings.ContainsAny(s, `/\"`) {
		return "", false
	}
	for _, c := range s {
		if c < 0x20 || c == 0x7f {
			return "", false
		}
	}
	return s, true
}

// listsApp says whether a running app is on the list, by its name or its identifier, in any case.
func listsApp(apps []string, name, id string) bool {
	name, _ = cleanApp(name)
	for _, a := range apps {
		if strings.EqualFold(a, name) || (id != "" && strings.EqualFold(a, id)) {
			return true
		}
	}
	return false
}

func minuteOf(hhmm string) (int, bool) {
	if len(hhmm) != 5 || hhmm[2] != ':' {
		return 0, false
	}
	t, err := time.Parse("15:04", hhmm)
	if err != nil {
		return 0, false
	}
	return t.Hour()*60 + t.Minute(), true
}

// cleanRule puts a rule into its one form: names cleaned, nothing twice, the hours both set or both empty.
func cleanRule(r Rule) (Rule, error) {
	out := Rule{V: 1, Sites: []string{}, Apps: []string{}}
	for _, s := range r.Sites {
		if name, ok := cleanSite(s); ok && siteOf(name, out.Sites) != name {
			out.Sites = append(out.Sites, name)
		}
	}
	for _, a := range r.Apps {
		if name, ok := cleanApp(a); ok && !listsApp(out.Apps, name, "") {
			out.Apps = append(out.Apps, name)
		}
	}
	if len(out.Sites) > sitesMax || len(out.Apps) > appsMax {
		return Rule{}, errors.New("The list is too long.")
	}
	if r.From != "" || r.To != "" {
		from, ok1 := minuteOf(r.From)
		to, ok2 := minuteOf(r.To)
		if !ok1 || !ok2 || from == to {
			return Rule{}, errors.New("The hours need a start and an end, as 22:00 and 17:00.")
		}
		out.From, out.To = r.From, r.To
	}
	return out, nil
}

func minuteClosed(r Rule, m int) bool {
	from, ok1 := minuteOf(r.From)
	to, ok2 := minuteOf(r.To)
	switch {
	case !ok1 || !ok2 || from == to:
		return false
	case from < to:
		return m >= from && m < to
	}
	return m >= from || m < to
}

// hoursUntil says whether the daily hours close now, and when they end.
func hoursUntil(r Rule, now time.Time) (time.Time, bool) {
	m := now.Hour()*60 + now.Minute()
	if !minuteClosed(r, m) {
		return time.Time{}, false
	}
	from, _ := minuteOf(r.From)
	to, _ := minuteOf(r.To)
	y, mo, d := now.Date()
	if from > to && m >= from {
		d++
	}
	return time.Date(y, mo, d, to/60, to%60, 0, 0, now.Location()), true
}

// closedAt is the whole rule: closed in a block, closed in the hours, until the later of the two.
func closedAt(r Rule, f Focus, now time.Time) Closed {
	var c Closed
	if until := time.UnixMilli(f.Until); f.Until > 0 && until.After(now) {
		c = Closed{true, until, "block"}
	}
	if until, ok := hoursUntil(r, now); ok && until.After(c.Until) {
		c = Closed{true, until, "hours"}
	}
	return c
}

// loosens says whether a change opens anything that was closed: a site, an app, or a minute of the day.
// While something is closed such a change is refused, so the list can only grow until it opens.
func loosens(old, next Rule) bool {
	for _, s := range old.Sites {
		if siteOf(s, next.Sites) == "" {
			return true
		}
	}
	for _, a := range old.Apps {
		if !listsApp(next.Apps, a, "") {
			return true
		}
	}
	for m := 0; m < 1440; m++ {
		if minuteClosed(old, m) && !minuteClosed(next, m) {
			return true
		}
	}
	return false
}
