package team

import (
	"encoding/json"
	"os"
	"time"
)

// A block as the panel files it, numbers only: what was written for it (its step, the ritual's words) is never read.
type Block struct {
	Started int64 `json:"started"` // Unix ms; it names the block
	Ended   int64 `json:"ended"`
	Min     int   `json:"min"`
	Steps   int   `json:"steps"`
	Breaks  int   `json:"breaks"`
	Ritual  bool  `json:"ritual"`
}

// Part is the piece of a block that lies in one local day.
type Part struct{ From, To int64 }

// Parts cuts a block at each local midnight, so each day's file holds its own minutes.
func Parts(b Block, loc *time.Location) []Part {
	var out []Part
	for from := b.Started; from < b.Ended; {
		t := time.UnixMilli(from).In(loc)
		next := time.Date(t.Year(), t.Month(), t.Day()+1, 0, 0, 0, 0, loc).UnixMilli()
		to := min(next, b.Ended)
		out = append(out, Part{from, to})
		from = to
	}
	return out
}

// New gives the blocks in the panel's state that were filed since the last state, each once, oldest first. The newest
// block's start is kept in `file`. The first state seen marks where filing starts: the blocks it already holds are the
// past and are not filed, so a day deleted from the record is never written again.
func New(state []byte, file string, now time.Time) []Block {
	var in struct {
		Blocks []Block `json:"blocks"`
	}
	if json.Unmarshal(state, &in) != nil {
		return nil
	}
	var mark struct {
		Last int64 `json:"last"`
	}
	b, err := os.ReadFile(file)
	first := err != nil || json.Unmarshal(b, &mark) != nil
	if first {
		mark.Last = now.UnixMilli()
	}
	var out []Block
	last := mark.Last
	for _, bl := range in.Blocks {
		if bl.Ended == 0 {
			bl.Ended = bl.Started + int64(bl.Min)*60_000
		}
		good := bl.Started > 0 && bl.Min >= 0 && bl.Min <= 600 && bl.Steps >= 0 && bl.Steps <= 10_000 && bl.Breaks >= 0 &&
			bl.Breaks <= 10_000 && bl.Ended >= bl.Started && bl.Ended-bl.Started <= 10*3_600_000
		if !good {
			continue
		}
		if first {
			last = max(last, bl.Started)
		} else if bl.Started > mark.Last {
			out = append(out, bl)
			last = max(last, bl.Started)
		}
	}
	if (first || last != mark.Last) && save(file, map[string]int64{"last": last}) != nil {
		return nil
	}
	// Oldest first, as the panel files them; a list out of order is put in order.
	for i := 1; i < len(out); i++ {
		for j := i; j > 0 && out[j].Started < out[j-1].Started; j-- {
			out[j], out[j-1] = out[j-1], out[j]
		}
	}
	return out
}
