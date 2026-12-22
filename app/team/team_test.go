package team

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func write(t *testing.T, path, text string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

const firm = `{"v":1,"name":"Näide OÜ","contact":"info@naide.ee","notice":1,"crm":""}`

func TestAFirmsFileIsCheckedWhole(t *testing.T) {
	good := Org{V: 1, Name: " Näide OÜ ", Contact: "info@naide.ee", Notice: 1}
	o, err := Clean(good)
	if err != nil || o.Name != "Näide OÜ" || o.Keep != 12 || o.CRM != "" {
		t.Fatalf("a plain firm: %+v %v", o, err)
	}
	if o, err := Clean(Org{V: 1, Name: "A", Contact: "a@b.ee", Notice: 2, CRM: "https://crm.naide.ee/"}); err != nil || o.CRM != "https://crm.naide.ee" {
		t.Errorf("a CRM: %+v %v", o, err)
	}
	bad := []Org{
		{V: 2, Name: "A", Contact: "a@b.ee", Notice: 1},
		{V: 1, Name: "", Contact: "a@b.ee", Notice: 1},
		{V: 1, Name: strings.Repeat("a", 81), Contact: "a@b.ee", Notice: 1},
		{V: 1, Name: "A", Contact: "", Notice: 1},
		{V: 1, Name: "A", Contact: "a@b.ee", Notice: 0},
		{V: 1, Name: "A", Contact: "a@b.ee", Notice: 1, Keep: 25},
		{V: 1, Name: "A", Contact: "a@b.ee", Notice: 1, CRM: "http://crm.naide.ee"},
		{V: 1, Name: "A", Contact: "a@b.ee", Notice: 1, CRM: "https://"},
		{V: 1, Name: "A", Contact: "a@b.ee", Notice: 1, EN: "Only English."},
		{V: 1, Name: "A\x07", Contact: "a@b.ee", Notice: 1},
	}
	for _, b := range bad {
		if _, err := Clean(b); err == nil {
			t.Errorf("taken: %+v", b)
		}
	}
}

func TestTheFileBesideTheProgramIsTakenIntoTheDataFolderOnlyWhenNewer(t *testing.T) {
	exe, data := t.TempDir(), t.TempDir()
	if _, ok, said := Adopt(exe, data); ok || said != "" {
		t.Fatalf("no file anywhere: %v %q", ok, said)
	}
	write(t, filepath.Join(exe, "org.json"), firm)
	o, ok, said := Adopt(exe, data)
	if !ok || o.Name != "Näide OÜ" || o.Notice != 1 || !strings.Contains(said, "Näide OÜ") {
		t.Fatalf("taken: %+v %v %q", o, ok, said)
	}
	if got, ok := Load(data); !ok || got != o {
		t.Fatalf("kept in the data folder: %+v %v", got, ok)
	}
	// The download is deleted: the kept copy holds.
	os.Remove(filepath.Join(exe, "org.json"))
	if got, ok, said := Adopt(exe, data); !ok || got != o || said != "" {
		t.Errorf("after the download went: %+v %v %q", got, ok, said)
	}
	// An older or equal notice beside an old download never takes the place of the kept one.
	write(t, filepath.Join(data, "org.json"), strings.Replace(firm, `"notice":1`, `"notice":3`, 1))
	write(t, filepath.Join(exe, "org.json"), strings.Replace(strings.Replace(firm, `"notice":1`, `"notice":3`, 1), "Näide", "Teine", 1))
	if got, _, _ := Adopt(exe, data); got.Name != "Näide OÜ" || got.Notice != 3 {
		t.Errorf("an equal notice was taken: %+v", got)
	}
	write(t, filepath.Join(exe, "org.json"), strings.Replace(firm, `"notice":1`, `"notice":4`, 1))
	if got, _, _ := Adopt(exe, data); got.Notice != 4 {
		t.Errorf("a newer notice was not taken: %+v", got)
	}
	// A damaged file beside the program is said, and the kept one holds.
	write(t, filepath.Join(exe, "org.json"), `{"v":1,"name":`)
	if got, ok, said := Adopt(exe, data); !ok || got.Notice != 4 || !strings.Contains(said, "could not be read") {
		t.Errorf("a damaged file: %+v %v %q", got, ok, said)
	}
	// The same folder for both (a copy that runs from its data folder) takes nothing twice.
	if _, ok, said := Adopt(data, data); !ok || said != "" {
		t.Errorf("one folder: %v %q", ok, said)
	}
}

func TestTheNoticeIsTheFirmsOwnOrTheTemplateInBothLanguages(t *testing.T) {
	o, _ := Clean(Org{V: 1, Name: "Näide OÜ", Contact: "info@naide.ee", Notice: 1, Keep: 6})
	en, et := Text(o)
	for _, want := range []string{"Näide OÜ", "info@naide.ee", "6 months", "keys you press", "Article 6(1)(f)", "never sent", "What Näide OÜ sees"} {
		if !strings.Contains(en, want) {
			t.Errorf("English lacks %q:\n%s", want, en)
		}
	}
	// Formal Estonian: Teie, never sina.
	for _, want := range []string{"Näide OÜ", "info@naide.ee", "6 kuud", "Teie", "Andmekaitse Inspektsioon", "artikli 6 lõike 1 punkt f"} {
		if !strings.Contains(et, want) {
			t.Errorf("Estonian lacks %q:\n%s", want, et)
		}
	}
	for _, informal := range []string{" sa ", " sinu ", " Sa ", " Sinu ", " sul ", " sind "} {
		if strings.Contains(et, informal) {
			t.Errorf("Estonian uses %q", informal)
		}
	}
	for _, text := range []string{en, et} {
		if strings.ContainsAny(text, "\u2013\u2014{}") {
			t.Errorf("a dash or an unfilled slot:\n%s", text)
		}
	}
	own := o
	own.EN, own.ET = "Our words.", "Meie sõnad."
	if en, et := Text(own); en != "Our words." || et != "Meie sõnad." {
		t.Errorf("the firm's own words: %q %q", en, et)
	}
}

func TestTheNoticeIsReadOnceForEachVersion(t *testing.T) {
	data := t.TempDir()
	o, _ := Clean(Org{V: 1, Name: "A", Contact: "a@b.ee", Notice: 2})
	if Acked(data, o) || Ever(data) {
		t.Fatal("read before anything")
	}
	at := time.Date(2026, 12, 22, 9, 0, 0, 0, time.UTC)
	if err := Ack(data, 2, at); err != nil {
		t.Fatal(err)
	}
	if !Acked(data, o) || !Ever(data) {
		t.Error("not read after reading")
	}
	o.Notice = 3
	if Acked(data, o) || !Ever(data) {
		t.Error("a newer notice counts as read")
	}
	v := View(o, false)
	if v.Name != "A" || v.Notice != 3 || v.Acked || v.EN == "" || v.ET == "" || v.Tasks {
		t.Errorf("the view: %+v", v)
	}
}

func TestPicturesAreOffOnANewComputerAndToldOnceOnAnOldOne(t *testing.T) {
	fresh := t.TempDir()
	os.MkdirAll(filepath.Join(fresh, "record"), 0o700)
	if Existing(fresh) {
		t.Fatal("an empty folder is an old computer")
	}
	if Tell(fresh, false, false) {
		t.Error("a new computer is told")
	}
	// Decided once: the same computer, a person later and pictures switched on by hand, is never told.
	write(t, filepath.Join(fresh, "who.json"), `{"name":"Alex"}`)
	if Tell(fresh, true, true) {
		t.Error("told after the first start")
	}

	old := t.TempDir()
	write(t, filepath.Join(old, "record", "2026-12-20.jsonl"), `{"t":1,"k":"start"}`+"\n")
	if !Existing(old) {
		t.Fatal("a computer with a record is new")
	}
	if !Tell(old, true, true) || !Tell(old, true, true) {
		t.Fatal("an old computer with pictures on is not told, or not until it says it saw it")
	}
	if err := Told(old); err != nil {
		t.Fatal(err)
	}
	if Tell(old, true, true) {
		t.Error("told again after it was seen")
	}
	off := t.TempDir()
	write(t, filepath.Join(off, "checkin.json"), `{"v":1}`)
	if !Existing(off) || Tell(off, true, false) {
		t.Error("an old computer with pictures off is told")
	}
}

func TestABlockIsSplitAtEachLocalMidnight(t *testing.T) {
	tz := time.FixedZone("EET", 2*3600)
	at := func(d, hm string) int64 {
		x, _ := time.ParseInLocation("2006-01-02 15:04", d+" "+hm, tz)
		return x.UnixMilli()
	}
	one := Parts(Block{Started: at("2026-12-22", "10:00"), Ended: at("2026-12-22", "11:00")}, tz)
	if len(one) != 1 || one[0] != (Part{at("2026-12-22", "10:00"), at("2026-12-22", "11:00")}) {
		t.Errorf("inside a day: %+v", one)
	}
	two := Parts(Block{Started: at("2026-12-22", "23:30"), Ended: at("2026-12-23", "00:45")}, tz)
	want := []Part{{at("2026-12-22", "23:30"), at("2026-12-23", "00:00")}, {at("2026-12-23", "00:00"), at("2026-12-23", "00:45")}}
	if len(two) != 2 || two[0] != want[0] || two[1] != want[1] {
		t.Errorf("over midnight: %+v", two)
	}
	if got := Parts(Block{Started: at("2026-12-22", "23:00"), Ended: at("2026-12-23", "00:00")}, tz); len(got) != 1 {
		t.Errorf("ending at midnight: %+v", got)
	}
	if got := Parts(Block{Started: at("2026-12-22", "10:00"), Ended: at("2026-12-22", "10:00")}, tz); len(got) != 0 {
		t.Errorf("no length: %+v", got)
	}
}

func TestEachBlockIsFiledOnceAndOnlyFromNowOn(t *testing.T) {
	file := filepath.Join(t.TempDir(), "blocks.json")
	now := time.Date(2026, 12, 22, 12, 0, 0, 0, time.UTC)
	ms := func(h int) int64 { return now.Add(time.Duration(h) * time.Hour).UnixMilli() }
	state := func(starts ...int64) []byte {
		var bs []map[string]any
		for _, s := range starts {
			bs = append(bs, map[string]any{"day": "2026-12-22", "started": s, "min": 60, "steps": 2, "breaks": 1, "end": "wired",
				"goal": "call the Tartu list", "ended": s + 3_600_000, "ritual": true, "len": 60})
		}
		b, _ := json.Marshal(map[string]any{"v": 1, "lines": []any{}, "blocks": bs})
		return b
	}
	// The first state after this build, three hours ago: what is already filed is the past, and nothing of it is written.
	if got := New(state(ms(-30), ms(-5)), file, now.Add(-3*time.Hour)); len(got) != 0 {
		t.Fatalf("the past was filed: %+v", got)
	}
	got := New(state(ms(-30), ms(-5), ms(-2)), file, now)
	want := Block{Started: ms(-2), Ended: ms(-1), Min: 60, Steps: 2, Breaks: 1, Ritual: true}
	if len(got) != 1 || got[0] != want {
		t.Fatalf("the new block: %+v", got)
	}
	// The same state again, and a state from another place that knows an older list: nothing twice.
	if again := New(state(ms(-30), ms(-5), ms(-2)), file, now); len(again) != 0 {
		t.Errorf("filed twice: %+v", again)
	}
	if again := New(state(ms(-5)), file, now); len(again) != 0 {
		t.Errorf("an older list: %+v", again)
	}
	// Numbers out of their range are not a block.
	b, _ := json.Marshal(map[string]any{"blocks": []map[string]any{{"started": ms(1), "min": 9000, "steps": 1, "breaks": 0}}})
	if odd := New(b, file, now); len(odd) != 0 {
		t.Errorf("a block of 9000 minutes: %+v", odd)
	}
	// An empty first state marks now.
	other := filepath.Join(t.TempDir(), "blocks.json")
	if got := New([]byte(`{"blocks":[]}`), other, now); len(got) != 0 {
		t.Fatal(got)
	}
	if got := New(state(ms(-1)), other, now); len(got) != 0 {
		t.Errorf("a block from before the first state: %+v", got)
	}
	if got := New(state(ms(1)), other, now); len(got) != 1 {
		t.Errorf("a block after it: %+v", got)
	}
	// A block without its end, filed before ends were kept, ends at its minutes.
	b, _ = json.Marshal(map[string]any{"blocks": []map[string]any{{"started": ms(2), "min": 30, "steps": 1, "breaks": 0}}})
	if got := New(b, other, now); len(got) != 1 || got[0].Ended != ms(2)+30*60_000 {
		t.Errorf("no end: %+v", got)
	}
}
