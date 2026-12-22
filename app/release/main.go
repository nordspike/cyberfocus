// The release tool, for the one who signs. It never prints the private half of the key.
//
//	go run ./release key            makes the key once, in ~/.deep-focus/update.key, and prints the public half
//	DEEP_FOCUS_KEY=<file> ...       uses another key file: the offline spare (its public half is update.pub's second line)
//	go run ./release sign <file>    prints the release's text for a built file
//	go run ./release check <text> <file>   says whether a published text is signed by the key in update.pub and names that file
//
// It is run from the app folder, where update.pub lies: the public half that is built into the program.
package main

import (
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"deepfocus/rel"
)

func fail(format string, a ...any) {
	fmt.Fprintf(os.Stderr, format+"\n", a...)
	os.Exit(1)
}

func keyFile() string {
	if f := os.Getenv("DEEP_FOCUS_KEY"); f != "" {
		return f
	}
	home, err := os.UserHomeDir()
	if err != nil {
		fail("no home folder: %v", err)
	}
	return filepath.Join(home, ".deep-focus", "update.key")
}

func key() ed25519.PrivateKey {
	b, err := os.ReadFile(keyFile())
	if err != nil {
		fail("there is no signing key yet (%v). Make it once: go run ./release key", err)
	}
	seed, err := hex.DecodeString(strings.TrimSpace(string(b)))
	if err != nil || len(seed) != ed25519.SeedSize {
		fail("%s does not hold a key", keyFile())
	}
	return ed25519.NewKeyFromSeed(seed)
}

// builtIn is the public halves the program is built with. A release signed by any other key is refused by every copy.
func builtIn() []ed25519.PublicKey {
	b, err := os.ReadFile("update.pub")
	if err != nil {
		fail("update.pub cannot be read here (%v). Run this from the app folder.", err)
	}
	keys, err := rel.Keys(string(b))
	if err != nil {
		fail("update.pub holds no key. Write one into it: go run ./release key > update.pub")
	}
	return keys
}

func sumOf(path string) (string, int64) {
	b, err := os.ReadFile(path)
	if err != nil {
		fail("%v", err)
	}
	sum := sha256.Sum256(b)
	return hex.EncodeToString(sum[:]), int64(len(b))
}

func main() {
	if len(os.Args) < 2 {
		fail("usage: release key | release sign <file> | release check <text> <file>")
	}
	switch os.Args[1] {
	case "key":
		file := keyFile()
		if _, err := os.Stat(file); err != nil {
			_, priv, err := ed25519.GenerateKey(nil)
			if err != nil {
				fail("%v", err)
			}
			if err := os.MkdirAll(filepath.Dir(file), 0o700); err != nil {
				fail("%v", err)
			}
			if err := os.WriteFile(file, []byte(hex.EncodeToString(priv.Seed())+"\n"), 0o600); err != nil {
				fail("%v", err)
			}
		}
		fmt.Println(rel.KeyText(key().Public().(ed25519.PublicKey)))
	case "sign":
		if len(os.Args) != 3 {
			fail("usage: release sign <file>")
		}
		priv := key()
		mine := priv.Public().(ed25519.PublicKey)
		if !slices.ContainsFunc(builtIn(), func(k ed25519.PublicKey) bool { return k.Equal(mine) }) {
			fail("the key in %s is not one in update.pub, so no copy would take this release", keyFile())
		}
		sum, size := sumOf(os.Args[2])
		fmt.Print(rel.Text(rel.Manifest{Made: time.Now().Unix(), File: "DeepFocus.exe", Size: size, Sha256: sum}, priv))
	case "check":
		if len(os.Args) != 4 {
			fail("usage: release check <text> <file>")
		}
		text, err := os.ReadFile(os.Args[2])
		if err != nil {
			fail("%v", err)
		}
		m, err := rel.ReadAny(string(text), builtIn())
		if err != nil {
			fail("the published text does not read as signed: %v", err)
		}
		if sum, size := sumOf(os.Args[3]); m.Sha256 != sum || m.Size != size {
			fail("the published text names another file than %s", os.Args[3])
		}
		fmt.Printf("signed, and it names this file: %s, %d bytes, made %s\n", m.File, m.Size, time.Unix(m.Made, 0).Format("2 Jan 2006 15:04"))
	default:
		fail("usage: release key | release sign <file> | release check <text> <file>")
	}
}
