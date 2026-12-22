package main

import (
	"bytes"
	"encoding/binary"
	"errors"
	"image"
	"image/png"
)

// A picture of the icon at one size, as Windows keeps it.
type picture struct {
	size int
	data []byte
}

func put(b *bytes.Buffer, values ...any) {
	for _, v := range values {
		binary.Write(b, binary.LittleEndian, v)
	}
}

func pictures(m mark) []picture {
	var out []picture
	for _, size := range sizes {
		img := draw(m, size)
		if size < 256 {
			out = append(out, picture{size, bitmap(img)})
			continue
		}
		var b bytes.Buffer
		png.Encode(&b, img)
		out = append(out, picture{size, b.Bytes()})
	}
	return out
}

// bitmap is a small picture the way an icon holds one: a header, the rows from the bottom up as blue, green, red
// and alpha, and after them a mask of one bit a pixel, set where nothing is drawn.
func bitmap(img *image.NRGBA) []byte {
	n := img.Bounds().Dx()
	row := (n + 31) / 32 * 4
	var b bytes.Buffer
	put(&b, uint32(40), int32(n), int32(2*n), uint16(1), uint16(32), uint32(0), uint32(n*n*4+n*row), int32(0), int32(0), uint32(0), uint32(0))
	mask := make([]byte, n*row)
	for y := n - 1; y >= 0; y-- {
		for x := 0; x < n; x++ {
			c := img.NRGBAAt(x, y)
			b.Write([]byte{c.B, c.G, c.R, c.A})
			if c.A == 0 {
				mask[(n-1-y)*row+x/8] |= 0x80 >> (x % 8)
			}
		}
	}
	b.Write(mask)
	return b.Bytes()
}

// group is the list the pictures are found by: for each, its size (256 is written as 0), its length,
// and the number it is kept under.
func group(pics []picture) []byte {
	var b bytes.Buffer
	put(&b, uint16(0), uint16(1), uint16(len(pics)))
	for i, p := range pics {
		put(&b, uint8(p.size), uint8(p.size), uint8(0), uint8(0), uint16(1), uint16(32), uint32(len(p.data)), uint16(i+1))
	}
	return b.Bytes()
}

// file is the pictures as an icon file of their own (.ico): the same list, with each picture's place in the file.
func file(pics []picture) []byte {
	var b, data bytes.Buffer
	put(&b, uint16(0), uint16(1), uint16(len(pics)))
	for _, p := range pics {
		put(&b, uint8(p.size), uint8(p.size), uint8(0), uint8(0), uint16(1), uint16(32), uint32(len(p.data)), uint32(6+16*len(pics)+data.Len()))
		data.Write(p.data)
	}
	b.Write(data.Bytes())
	return b.Bytes()
}

const (
	kindPicture = 3  // RT_ICON
	kindGroup   = 14 // RT_GROUP_ICON
	language    = 1033
	folder      = 0x80000000 // on a place: it is one more list, not data
)

// section lays the icon out as a program's resources: a tree of kind, number and language, and at each end the
// place and the length of the data. It also says where those places are written: the linker turns each into an address.
func section(pics []picture) (sec []byte, places []uint32) {
	blobs := make([][]byte, 0, len(pics)+1)
	for _, p := range pics {
		blobs = append(blobs, p.data)
	}
	blobs = append(blobs, group(pics))
	n := uint32(len(pics))
	// The lists, one after another: the kinds, the pictures' numbers, the group's number, a language for each, the ends.
	numbers := uint32(16 + 2*8)
	groups := numbers + 16 + n*8
	langs := groups + 16 + 8
	ends := langs + (n+1)*24
	at := ends + (n+1)*16

	var b bytes.Buffer
	list := func(count int) { put(&b, uint32(0), uint32(0), uint16(0), uint16(0), uint16(0), uint16(count)) }
	list(2)
	put(&b, uint32(kindPicture), folder|numbers, uint32(kindGroup), folder|groups)
	list(len(pics))
	for i := uint32(0); i < n; i++ {
		put(&b, i+1, folder|(langs+i*24))
	}
	list(1)
	put(&b, uint32(1), folder|(langs+n*24))
	for i := uint32(0); i <= n; i++ {
		list(1)
		put(&b, uint32(language), ends+i*16)
	}
	for _, blob := range blobs {
		places = append(places, uint32(b.Len()))
		put(&b, at, uint32(len(blob)), uint32(0), uint32(0))
		at += (uint32(len(blob)) + 7) &^ 7
	}
	for _, blob := range blobs {
		b.Write(blob)
		b.Write(make([]byte, (8-len(blob)%8)%8))
	}
	return b.Bytes(), places
}

// object wraps the section in the kind of file the Go linker takes in beside the program's own code (a .syso):
// one section named .rsrc, the places to make addresses of, and the section's own name as the one symbol.
func object(sec []byte, places []uint32) []byte {
	const head, sect = 20, 40
	name := [8]byte{'.', 'r', 's', 'r', 'c'}
	data := uint32(head + sect)
	moves := data + uint32(len(sec))
	symbols := moves + 10*uint32(len(places))
	var b bytes.Buffer
	// The file: for 64-bit Intel (0x8664), one section, one symbol.
	put(&b, uint16(0x8664), uint16(1), uint32(0), symbols, uint32(1), uint16(0), uint16(0))
	// The section: read-only data that is there from the start (0x40000040).
	put(&b, name, uint32(0), uint32(0), uint32(len(sec)), data, moves, uint32(0), uint16(len(places)), uint16(0), uint32(0x40000040))
	b.Write(sec)
	for _, at := range places {
		// Type 3: the address counted from the program's start, made of this section's own.
		put(&b, at, uint32(0), uint16(3))
	}
	put(&b, name, uint32(0), int16(1), uint16(0), uint8(3), uint8(0))
	// The table of long names, empty: its own four bytes.
	put(&b, uint32(4))
	return b.Bytes()
}

// icons reads the pictures back out of a resource section, the way Windows finds a program's icon: the first group,
// then each picture it lists. base is the section's address in the program, 0 in a file not yet linked.
func icons(sec []byte, base uint32) ([]picture, error) {
	le := binary.LittleEndian
	short := errors.New("the resources end before what they point to")
	// first gives the place the first (or the named) entry of a list points to.
	first := func(list, want uint32) (uint32, error) {
		if uint64(list)+16 > uint64(len(sec)) {
			return 0, short
		}
		count := uint32(le.Uint16(sec[list+12:])) + uint32(le.Uint16(sec[list+14:]))
		for i := uint32(0); i < count; i++ {
			e := list + 16 + i*8
			if uint64(e)+8 > uint64(len(sec)) {
				return 0, short
			}
			if want == 0 || le.Uint32(sec[e:]) == want {
				return le.Uint32(sec[e+4:]) &^ folder, nil
			}
		}
		return 0, errors.New("the resources lack an entry")
	}
	// data follows kind, number and language to the bytes at their end.
	data := func(kind, number uint32) ([]byte, error) {
		at, err := first(0, kind)
		for _, want := range []uint32{number, 0} {
			if err == nil {
				at, err = first(at, want)
			}
		}
		if err != nil {
			return nil, err
		}
		if uint64(at)+16 > uint64(len(sec)) {
			return nil, short
		}
		from, size := le.Uint32(sec[at:])-base, le.Uint32(sec[at+4:])
		if uint64(from)+uint64(size) > uint64(len(sec)) {
			return nil, short
		}
		return sec[from : from+size], nil
	}
	list, err := data(kindGroup, 0)
	if err != nil {
		return nil, err
	}
	if len(list) < 6 || len(list) < 6+14*int(le.Uint16(list[4:])) {
		return nil, short
	}
	var out []picture
	for i := 0; i < int(le.Uint16(list[4:])); i++ {
		e := list[6+14*i:]
		pic, err := data(kindPicture, uint32(le.Uint16(e[12:])))
		if err != nil {
			return nil, err
		}
		size := int(e[0])
		if size == 0 {
			size = 256
		}
		out = append(out, picture{size, pic})
	}
	return out, nil
}
