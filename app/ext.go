package main

import (
	"embed"
	"os"
	"path/filepath"
)

// The program carries its browser extension, so one file per computer is all there is to hand over.
// At every start it is written into the data folder, where the browser's "Load unpacked" picks it up.
//
//go:embed extension
var extension embed.FS

func writeExtension(dir string) error {
	out := filepath.Join(dir, "extension")
	if err := os.MkdirAll(out, 0o700); err != nil {
		return err
	}
	files, err := extension.ReadDir("extension")
	if err != nil {
		return err
	}
	for _, f := range files {
		b, err := extension.ReadFile("extension/" + f.Name())
		if err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(out, f.Name()), b, 0o600); err != nil {
			return err
		}
	}
	return nil
}
