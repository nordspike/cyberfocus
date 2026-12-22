package main

import (
	"bytes"
	"debug/pe"
	"encoding/binary"
	"image/png"
	"os"
	"testing"
)

func theMark(t *testing.T) mark {
	t.Helper()
	src, err := os.ReadFile("../../panel/src/lib/n.ts")
	if err != nil {
		t.Fatal(err)
	}
	m, err := readMark(string(src))
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestTheMarkIsReadFromThePanelsOwnFile(t *testing.T) {
	m := theMark(t)
	if m.side <= 0 || len(m.shapes) < 3 {
		t.Fatalf("the mark: a square of %v with %d shapes", m.side, len(m.shapes))
	}
	// The middle of the square is the middle of the N: on its diagonal. Outside the square there is nothing.
	if x, y := m.left+m.side/2, m.top+m.side/2; !m.holds(x, y) {
		t.Errorf("the middle of the N (%v, %v) is not in it", x, y)
	}
	if m.holds(m.left-1, m.top-1) || m.holds(m.left+m.side/2, m.top+1) {
		t.Error("a place outside the N is taken for a part of it")
	}
	for name, src := range map[string]string{
		"no mark at all":         `export const N = {}`,
		"a curve in the outline": `ui: { box: [0, 0, 10], d: "M0 0C1 1 2 2 3 3Z" }`,
		"a shape of two corners": `ui: { box: [0, 0, 10], d: "M0 0L4 0Z" }`,
		"a square of no size":    `ui: { box: [0, 0, 0], d: "M0 0L4 0L4 4Z" }`,
	} {
		if _, err := readMark(src); err == nil {
			t.Errorf("%s was read as a mark", name)
		}
	}
}

func TestTheIconIsAWhiteNOnABlackTile(t *testing.T) {
	m := theMark(t)
	for _, size := range sizes {
		img := draw(m, size)
		if c := img.NRGBAAt(0, 0); c.A != 0 {
			t.Errorf("%d px: the tile's corner is not rounded off: %+v", size, c)
		}
		white, black := 0, 0
		for y := 0; y < size; y++ {
			for x := 0; x < size; x++ {
				c := img.NRGBAAt(x, y)
				if c.R != c.G || c.G != c.B {
					t.Fatalf("%d px: a colour at %d, %d: %+v", size, x, y, c)
				}
				if c.A == 255 && c.R >= 128 {
					white++
				}
				if c.A == 255 && c.R < 128 {
					black++
				}
			}
		}
		if share := float64(white) / float64(size*size); share < 0.05 || share > 0.35 || black <= white {
			t.Errorf("%d px: %d white and %d black of %d", size, white, black, size*size)
		}
	}
	// Across its middle an N is three strokes: the left stem, the diagonal, the right stem.
	img := draw(m, 64)
	runs, in := 0, false
	for x := 0; x < 64; x++ {
		lit := img.NRGBAAt(x, 32).R >= 128
		if lit && !in {
			runs++
		}
		in = lit
	}
	if runs != 3 {
		t.Errorf("the middle row of the 64 px icon crosses %d strokes, want 3", runs)
	}
}

// A stroke thinner than a pixel comes out grey, so the small sizes are drawn a little heavier.
func TestTheSmallSizesAreDrawnHeavyEnoughToRead(t *testing.T) {
	m := theMark(t)
	for _, size := range []int{16, 20, 24} {
		img := draw(m, size)
		// Both stems cross the middle row, and each must have a point that is nearly white.
		left, right := uint8(0), uint8(0)
		for x := 0; x < size/3; x++ {
			left = max(left, img.NRGBAAt(x, size/2).R)
			right = max(right, img.NRGBAAt(size-1-x, size/2).R)
		}
		if left < 200 || right < 200 {
			t.Errorf("%d px: the stems reach %d and %d of 255", size, left, right)
		}
	}
}

func TestASmallPictureIsABitmapAndTheLargestAPNG(t *testing.T) {
	pics := pictures(theMark(t))
	if len(pics) != len(sizes) {
		t.Fatalf("%d pictures for %d sizes", len(pics), len(sizes))
	}
	for _, p := range pics {
		if p.size == 256 {
			img, err := png.Decode(bytes.NewReader(p.data))
			if err != nil || img.Bounds().Dx() != 256 || img.Bounds().Dy() != 256 {
				t.Errorf("the 256 px picture is no PNG of that size: %v", err)
			}
			continue
		}
		n := p.size
		mask := n * ((n + 31) / 32 * 4)
		if len(p.data) != 40+n*n*4+mask {
			t.Fatalf("%d px: %d bytes, want %d", n, len(p.data), 40+n*n*4+mask)
		}
		le := binary.LittleEndian
		// The header: its own length, the width, twice the height (the picture and its mask), one plane, 32 bits.
		if le.Uint32(p.data) != 40 || le.Uint32(p.data[4:]) != uint32(n) || le.Uint32(p.data[8:]) != uint32(2*n) ||
			le.Uint16(p.data[12:]) != 1 || le.Uint16(p.data[14:]) != 32 || le.Uint32(p.data[16:]) != 0 {
			t.Errorf("%d px: the header is %v", n, p.data[:20])
		}
		// Rows go from the bottom up: the first pixel is the bottom left corner, which is rounded off and masked out.
		if p.data[40+3] != 0 || p.data[40+n*n*4]&0x80 == 0 {
			t.Errorf("%d px: the bottom left corner: alpha %d, mask %08b", n, p.data[40+3], p.data[40+n*n*4])
		}
		// The middle of the bottom row is the tile: black, opaque, not masked.
		mid := 40 + (n/2)*4
		if !bytes.Equal(p.data[mid:mid+4], []byte{0, 0, 0, 255}) || p.data[40+n*n*4+(n/2)/8]&(0x80>>((n/2)%8)) != 0 {
			t.Errorf("%d px: the middle of the bottom row is %v", n, p.data[mid:mid+4])
		}
	}
}

// What this shows: Go's own reader takes the object, and the pictures are found again by the tree's own rules, also
// once every address is moved as a linker moves it. What the linker really does is read back at every build
// (go run ./icon -check); what Windows makes of it has not been seen.
func TestTheObjectIsOneGoReadsAndItsPicturesAreFoundAgain(t *testing.T) {
	pics := pictures(theMark(t))
	sec, places := section(pics)
	f, err := pe.NewFile(bytes.NewReader(object(sec, places)))
	if err != nil {
		t.Fatal(err)
	}
	if f.Machine != pe.IMAGE_FILE_MACHINE_AMD64 || len(f.Sections) != 1 || len(f.COFFSymbols) != 1 {
		t.Fatalf("machine %#x, %d sections, %d symbols", f.Machine, len(f.Sections), len(f.COFFSymbols))
	}
	s := f.Sections[0]
	// Read-only data that is there from the start: the only kind the Go linker takes for resources.
	if s.Name != ".rsrc" || s.Characteristics != 0x40000040 || int(s.Size) != len(sec) {
		t.Errorf("the section: %q, %#x, %d bytes of %d", s.Name, s.Characteristics, s.Size, len(sec))
	}
	sym := f.COFFSymbols[0]
	if name, _ := sym.FullName(f.StringTable); name != ".rsrc" || sym.SectionNumber != 1 || sym.StorageClass != 3 || sym.Type != 0 || sym.Value != 0 {
		t.Errorf("the section's symbol: %+v", sym)
	}
	data, err := s.Data()
	if err != nil || !bytes.Equal(data, sec) {
		t.Fatalf("the section's bytes are not the ones written: %v", err)
	}
	// One address for each picture and one for their list, each to be made of the section's own start (type 3).
	if len(s.Relocs) != len(pics)+1 {
		t.Fatalf("%d addresses to set, want %d", len(s.Relocs), len(pics)+1)
	}
	for i, r := range s.Relocs {
		if r.Type != 3 || r.SymbolTableIndex != 0 || r.VirtualAddress != places[i] {
			t.Errorf("address %d: %+v, want place %d", i, r, places[i])
		}
	}
	for name, base := range map[string]uint32{"as written": 0, "as the linker leaves it": 0x5000} {
		moved := append([]byte(nil), sec...)
		for _, at := range places {
			binary.LittleEndian.PutUint32(moved[at:], binary.LittleEndian.Uint32(moved[at:])+base)
		}
		got, err := icons(moved, base)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if len(got) != len(pics) {
			t.Fatalf("%s: %d pictures read back, want %d", name, len(got), len(pics))
		}
		for i := range pics {
			if got[i].size != pics[i].size || !bytes.Equal(got[i].data, pics[i].data) {
				t.Errorf("%s: picture %d read back as %d px, %d bytes", name, i, got[i].size, len(got[i].data))
			}
		}
	}
	if _, err := icons(sec[:40], 0); err == nil {
		t.Error("a section cut short was read as an icon")
	}
}
