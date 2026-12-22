// Package rel is the form a release takes: one line that names the file, and one line that signs the first.
// The program reads it (update.go); the release tool writes it (release/).
package rel

import (
	"crypto/ed25519"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
)

type Manifest struct {
	Made   int64  `json:"made"` // Unix seconds: a release older than what runs is never taken
	File   string `json:"file"`
	Size   int64  `json:"size"`
	Sha256 string `json:"sha256"`
}

// What is signed opens with these words, so the key's signature on anything else is never a release.
const opening = "deep-focus-release\n"

// Text is a release as it is published: the manifest's line, then the signature's.
func Text(m Manifest, priv ed25519.PrivateKey) string {
	line, _ := json.Marshal(m)
	return string(line) + "\n" + base64.StdEncoding.EncodeToString(ed25519.Sign(priv, append([]byte(opening), line...))) + "\n"
}

// Read takes a release's text only when its first line is signed with the key.
func Read(text string, pub ed25519.PublicKey) (Manifest, error) {
	var lines []string
	for _, l := range strings.Split(text, "\n") {
		if l = strings.TrimSpace(l); l != "" {
			lines = append(lines, l)
		}
	}
	if len(lines) != 2 {
		return Manifest{}, errors.New("not a signed release")
	}
	sig, err := base64.StdEncoding.DecodeString(lines[1])
	if err != nil || len(pub) != ed25519.PublicKeySize || !ed25519.Verify(pub, append([]byte(opening), lines[0]...), sig) {
		return Manifest{}, errors.New("not signed with this key")
	}
	var m Manifest
	if err := json.Unmarshal([]byte(lines[0]), &m); err != nil || m.Made <= 0 || m.Size <= 0 || len(m.Sha256) != 64 || m.File == "" {
		return Manifest{}, errors.New("an incomplete release")
	}
	return m, nil
}

// KeyText and Key carry the public half of the key as text.
func KeyText(pub ed25519.PublicKey) string { return hex.EncodeToString(pub) }

func Key(text string) (ed25519.PublicKey, error) {
	b, err := hex.DecodeString(strings.TrimSpace(text))
	if err != nil || len(b) != ed25519.PublicKeySize {
		return nil, errors.New("not a key")
	}
	return ed25519.PublicKey(b), nil
}

// Keys reads update.pub: one public half a line. The first signs releases; a second, kept offline, takes its place if
// the first is lost, so no computer needs a hand-made reinstall.
func Keys(text string) ([]ed25519.PublicKey, error) {
	var out []ed25519.PublicKey
	for _, l := range strings.Split(text, "\n") {
		if strings.TrimSpace(l) == "" {
			continue
		}
		k, err := Key(l)
		if err != nil {
			return nil, err
		}
		out = append(out, k)
	}
	if len(out) == 0 {
		return nil, errors.New("no key")
	}
	return out, nil
}

// ReadAny takes a release signed with any of the keys.
func ReadAny(text string, keys []ed25519.PublicKey) (Manifest, error) {
	err := errors.New("no key")
	for _, k := range keys {
		var m Manifest
		if m, err = Read(text, k); err == nil {
			return m, nil
		}
	}
	return Manifest{}, err
}
