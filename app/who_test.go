package main

import "testing"

func TestTheFirstRunEndsOnceTheComputerHasItsPersonsName(t *testing.T) {
	dir := t.TempDir()
	ta := newTestApp(t, dir)
	if s := ta.state(t); !s.Fresh || s.Who != "" || s.Build != "b1" {
		t.Fatalf("at first = fresh %v, who %q, build %q", s.Fresh, s.Who, s.Build)
	}
	if w := ta.call("POST", "/api/who", `{"name":"  Alex\tTamm \n"}`, nil); w.Code != 200 {
		t.Fatalf("= %d: %s", w.Code, w.Body)
	}
	if s := ta.state(t); s.Fresh || s.Who != "Alex Tamm" {
		t.Errorf("after = fresh %v, who %q", s.Fresh, s.Who)
	}
	// It is kept across a restart, and a name may be left empty: the first run is over either way.
	if s := newTestApp(t, dir).state(t); s.Fresh || s.Who != "Alex Tamm" {
		t.Errorf("after a restart = fresh %v, who %q", s.Fresh, s.Who)
	}
	other := newTestApp(t, t.TempDir())
	other.call("POST", "/api/who", `{"name":""}`, nil)
	if s := other.state(t); s.Fresh || s.Who != "" {
		t.Errorf("without a name = fresh %v, who %q", s.Fresh, s.Who)
	}
	if w := ta.call("POST", "/api/who", `not json`, nil); w.Code != 400 {
		t.Errorf("a body that cannot be read = %d", w.Code)
	}
}

// His own Mac keeps a record since before there was a first run. It is not asked whether to start one.
func TestAComputerThatAlreadyKeepsARecordIsNotGreeted(t *testing.T) {
	ta := newTestApp(t, t.TempDir())
	if w := ta.call("POST", "/api/record/state", `{"on":true}`, nil); w.Code != 200 {
		t.Fatalf("= %d: %s", w.Code, w.Body)
	}
	if s := ta.state(t); s.Fresh {
		t.Error("greeted, though the record is on")
	}
}
