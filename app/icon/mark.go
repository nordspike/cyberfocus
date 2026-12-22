package main

import (
	"errors"
	"image"
	"image/color"
	"math"
	"regexp"
	"strconv"
	"strings"
)

// The N, read from the file the panel draws it from, so there is one drawing of it.
// A shape is a closed outline of straight lines; the mark is everything inside any of them.
type shape [][2]float64

type mark struct {
	left, top, side float64 // the square around the N's middle
	shapes          []shape
}

var uiMark = regexp.MustCompile(`ui:\s*\{\s*box:\s*\[([^\]]*)\],\s*d:\s*"([^"]*)"`)

func numbers(text, between string, want int) ([]float64, error) {
	var out []float64
	for _, f := range strings.FieldsFunc(text, func(r rune) bool { return strings.ContainsRune(between, r) }) {
		v, err := strconv.ParseFloat(f, 64)
		if err != nil {
			return nil, errors.New("not a number in the mark: " + f)
		}
		out = append(out, v)
	}
	if len(out) != want {
		return nil, errors.New("the mark has other numbers than expected: " + text)
	}
	return out, nil
}

// readMark takes the small-size N out of the panel's n.ts: its square, and its outline of M (a shape begins),
// L (a line to) and Z (the shape closes). Anything else in the outline is an error, not a guess.
func readMark(src string) (mark, error) {
	found := uiMark.FindStringSubmatch(src)
	if found == nil {
		return mark{}, errors.New("no ui mark in the panel's n.ts")
	}
	box, err := numbers(found[1], ", ", 3)
	if err != nil {
		return mark{}, err
	}
	m := mark{left: box[0], top: box[1], side: box[2]}
	if m.side <= 0 {
		return mark{}, errors.New("the mark's square has no size")
	}
	for _, part := range strings.Split(found[2], "Z") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		if !strings.HasPrefix(part, "M") {
			return mark{}, errors.New("a shape of the mark does not begin with M: " + part)
		}
		var s shape
		for _, corner := range strings.Split(part[1:], "L") {
			xy, err := numbers(corner, " ", 2)
			if err != nil {
				return mark{}, err
			}
			s = append(s, [2]float64{xy[0], xy[1]})
		}
		if len(s) < 3 {
			return mark{}, errors.New("a shape of the mark has fewer than three corners: " + part)
		}
		m.shapes = append(m.shapes, s)
	}
	if len(m.shapes) == 0 {
		return mark{}, errors.New("the mark has no shapes")
	}
	return m, nil
}

// holds says whether a place is inside the mark.
func (m mark) holds(x, y float64) bool {
	for _, s := range m.shapes {
		in := false
		for i, j := 0, len(s)-1; i < len(s); j, i = i, i+1 {
			a, b := s[i], s[j]
			if (a[1] > y) != (b[1] > y) && x < (b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0] {
				in = !in
			}
		}
		if in {
			return true
		}
	}
	return false
}

// The sizes Windows asks for, from a row in a list to a large tile.
var sizes = []int{16, 20, 24, 32, 40, 48, 64, 256}

// fill is how much of the tile's side the N's square takes: more where there are few pixels to draw it with.
func fill(size int) float64 {
	switch {
	case size <= 24:
		return 0.78
	case size <= 48:
		return 0.68
	}
	return 0.6
}

// draw gives the icon at one size: a black tile with rounded corners, the N in white in its middle.
// Each pixel is looked at in 8 x 8 places, so edges come out smooth.
func draw(m mark, size int) *image.NRGBA {
	const sub = 8
	img := image.NewNRGBA(image.Rect(0, 0, size, size))
	n := float64(size)
	corner := 0.22 * n
	inner := fill(size) * n
	pad := (n - inner) / 2
	// Below 32 px a stroke of the N is thinner than a pixel and would come out grey: there it is drawn
	// a third of a pixel heavier on every side.
	heavier := 0.0
	if size < 32 {
		heavier = 0.34 / inner * m.side
	}
	white := func(x, y float64) bool {
		x, y = m.left+(x-pad)/inner*m.side, m.top+(y-pad)/inner*m.side
		if m.holds(x, y) {
			return true
		}
		return heavier > 0 && (m.holds(x-heavier, y) || m.holds(x+heavier, y) || m.holds(x, y-heavier) || m.holds(x, y+heavier))
	}
	for py := 0; py < size; py++ {
		for px := 0; px < size; px++ {
			tile, lit := 0, 0
			for i := 0; i < sub*sub; i++ {
				x := float64(px) + (float64(i%sub)+0.5)/sub
				y := float64(py) + (float64(i/sub)+0.5)/sub
				// Outside the rounded corner there is no tile.
				dx := math.Max(math.Max(corner-x, x-(n-corner)), 0)
				dy := math.Max(math.Max(corner-y, y-(n-corner)), 0)
				if dx*dx+dy*dy > corner*corner {
					continue
				}
				tile++
				if white(x, y) {
					lit++
				}
			}
			if tile == 0 {
				continue
			}
			v := uint8(math.Round(255 * float64(lit) / float64(tile)))
			img.SetNRGBA(px, py, color.NRGBA{v, v, v, uint8(math.Round(255 * float64(tile) / (sub * sub)))})
		}
	}
	return img
}
