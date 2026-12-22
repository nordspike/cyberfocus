package main

import (
	"encoding/json"
	"slices"
	"sync"
	"testing"
	"time"
)

// A program that hides in the tray when asked to quit is made to end 10 seconds later, if it still runs.
// Any other program is only ever asked.
func TestATrayAppThatStaysIsMadeToEnd(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"Discord", "notepad", "Spotify"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	// The waits come from the closes, each on its own goroutine: the list they add to is guarded.
	var mu sync.Mutex
	var waited []time.Duration
	ta.wait = func(d time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		waited = append(waited, d)
	}
	ta.sys.running = []Front{
		{Name: "Discord", ID: "discord.exe", Pid: 90}, {Name: "notepad", ID: "notepad.exe", Pid: 91},
		{Name: "Spotify", ID: "spotify.exe", Pid: 92},
	}
	ta.sys.quits = []int{92} // Spotify ends when asked
	ta.block(t, 50, "x")
	ta.tickAll()
	if !slices.Equal(ta.sys.closed, []int{90, 91, 92}) {
		t.Errorf("asked to end: %v", ta.sys.closed)
	}
	if !slices.Equal(ta.sys.forced, []int{90}) {
		t.Errorf("made to end: %v, want Discord alone", ta.sys.forced)
	}
	mu.Lock()
	defer mu.Unlock()
	for _, d := range waited {
		if d != 10*time.Second {
			t.Errorf("waited %v", d)
		}
	}
}

// A block that ends during the 10 seconds' wait makes nothing end: the program was asked, and is left alone after.
func TestATrayAppIsNotMadeToEndOnceTheBlockIsOver(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"Discord"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	ta.sys.running = []Front{{Name: "Discord", ID: "discord.exe", Pid: 90}}
	ta.block(t, 1, "x")
	var mu sync.Mutex
	ta.wait = func(time.Duration) {
		mu.Lock()
		defer mu.Unlock()
		ta.now = ta.now.Add(2 * time.Minute) // the block ended while Discord sat in the tray
	}
	ta.tickAll()
	if !slices.Equal(ta.sys.closed, []int{90}) || len(ta.sys.forced) != 0 {
		t.Errorf("asked %v, made %v, want asked alone", ta.sys.closed, ta.sys.forced)
	}
}

// Closing runs apart from the look: a program that takes long to answer never holds the next look up,
// and a program being closed is not asked again meanwhile.
func TestClosingNeverStallsTheLook(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"Steam"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	hold := make(chan struct{})
	ta.wait = func(time.Duration) { <-hold }
	ta.sys.running = []Front{{Name: "steam", ID: "steam.exe", Pid: 80}}
	ta.block(t, 50, "x")
	done := make(chan struct{})
	go func() {
		ta.Tick()
		ta.Tick()
		close(done)
	}()
	select {
	case <-done:
	case <-time.After(3 * time.Second):
		t.Fatal("the look waited for the close")
	}
	close(hold)
	ta.ends.Wait()
	if !slices.Equal(ta.sys.closed, []int{80}) || !slices.Equal(ta.sys.forced, []int{80}) {
		t.Errorf("asked %v, made %v", ta.sys.closed, ta.sys.forced)
	}
}

func TestTheRunningAppsAreNamedForThePicker(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"discord"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	// On Windows: the programs with a window, and the tray programs, which may have none.
	ta.sys.wins = []Front{
		{Name: "chrome", ID: "chrome.exe", Pid: 3, Title: "Mail"}, {Name: "chrome", ID: "chrome.exe", Pid: 4, Title: "News"},
		{Name: "explorer", ID: "explorer.exe", Pid: 5, Title: "Downloads"}, {Name: "obs64", ID: "obs64.exe", Pid: 6, Title: "OBS"},
	}
	ta.sys.running = []Front{
		{Name: "svchost", ID: "svchost.exe", Pid: 7}, {Name: "Discord", ID: "discord.exe", Pid: 8}, {Name: "Discord", ID: "discord.exe", Pid: 9},
		{Name: "chrome", ID: "chrome.exe", Pid: 3},
	}
	w := ta.call("GET", "/api/running", "", nil)
	var out struct {
		Apps []runningApp `json:"apps"`
	}
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &out) != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	want := []runningApp{
		{Name: "Discord", Label: "Discord", Listed: true},
		{Name: "chrome", Label: "Google Chrome"},
		{Name: "obs64", Label: "OBS Studio"},
	}
	if !slices.Equal(out.Apps, want) {
		t.Errorf("apps:\n got %+v\nwant %+v", out.Apps, want)
	}
}

// "Close these now": the listed apps that run are asked to end at once, also outside a block.
func TestTheListedAppsCanBeClosedNow(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	rule, _ := json.Marshal(Rule{Sites: []string{"youtube.com"}, Apps: []string{"Discord"}})
	ta.call("POST", "/api/rule", string(rule), nil)
	ta.sys.running = []Front{{Name: "Discord", ID: "discord.exe", Pid: 8}, {Name: "notepad", ID: "notepad.exe", Pid: 9}}
	w := ta.call("POST", "/api/running", `{"close":true}`, nil)
	ta.ends.Wait()
	if w.Code != 200 || !slices.Equal(ta.sys.closed, []int{8}) {
		t.Errorf("%d %s, closed %v", w.Code, w.Body, ta.sys.closed)
	}
}
