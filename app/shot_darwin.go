package main

// Shot keeps a picture of the screen in a file with the Mac's own screencapture. Until Deep Focus is allowed under
// Screen Recording in System Settings, the Mac leaves other apps' windows out of it.
func (*mac) Shot(path string) error {
	_, err := output("/usr/sbin/screencapture", "-x", "-t", "jpg", path)
	return err
}

// popUp says on the Mac that a question waits, as a notification; the question itself is in the panel.
func popUp(_, _ string, sound bool) {
	say := `display notification "What were you doing? The question waits in CyberFocus." with title "CyberFocus"`
	if sound {
		say += ` sound name "Glass"`
	}
	output("/usr/bin/osascript", "-e", say)
}
