package rel

import (
	"crypto/ed25519"
	"strings"
	"testing"
)

func keys(t *testing.T) (ed25519.PublicKey, ed25519.PrivateKey) {
	t.Helper()
	pub, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	return pub, priv
}

var one = Manifest{Made: 1797000000, File: "DeepFocus.exe", Size: 10, Sha256: strings.Repeat("ab", 32)}

func TestASignedReleaseIsReadBack(t *testing.T) {
	pub, priv := keys(t)
	text := Text(one, priv)
	got, err := Read(text, pub)
	if err != nil || got != one {
		t.Fatalf("Read = %+v, %v", got, err)
	}
	// GitHub may hand the text back with other line ends and an empty line after it.
	if got, err := Read(strings.ReplaceAll(text, "\n", "\r\n")+"\r\n\r\n", pub); err != nil || got != one {
		t.Errorf("with other line ends = %+v, %v", got, err)
	}
}

func TestAChangedReleaseIsRefused(t *testing.T) {
	pub, priv := keys(t)
	text := Text(one, priv)
	for name, bad := range map[string]string{
		"another file":   strings.Replace(text, strings.Repeat("ab", 32), strings.Repeat("cd", 32), 1),
		"a later date":   strings.Replace(text, "1797000000", "1797000001", 1),
		"no signature":   strings.SplitN(text, "\n", 2)[0],
		"nothing at all": "",
		"not a release":  "Fixes and small things.\nThanks.",
	} {
		if _, err := Read(bad, pub); err == nil {
			t.Errorf("%s was taken", name)
		}
	}
	other, _ := keys(t)
	if _, err := Read(text, other); err == nil {
		t.Error("a release signed with another key was taken")
	}
}

func TestAKeyIsWrittenAndReadAsText(t *testing.T) {
	pub, _ := keys(t)
	if got, err := Key(KeyText(pub) + "\n"); err != nil || !got.Equal(pub) {
		t.Errorf("Key = %v, %v", got, err)
	}
	for _, bad := range []string{"", "\n", "abc", strings.Repeat("zz", 32)} {
		if _, err := Key(bad); err == nil {
			t.Errorf("%q was read as a key", bad)
		}
	}
}

func TestUpdatePubMayHoldASpareKeyAndEitherSigns(t *testing.T) {
	pub, priv := keys(t)
	spare, sparePriv := keys(t)
	got, err := Keys(KeyText(pub) + "\n\n" + KeyText(spare) + "\n")
	if err != nil || len(got) != 2 || !got[0].Equal(pub) || !got[1].Equal(spare) {
		t.Fatalf("Keys = %v, %v", got, err)
	}
	for _, by := range []ed25519.PrivateKey{priv, sparePriv} {
		if m, err := ReadAny(Text(one, by), got); err != nil || m != one {
			t.Errorf("signed by one of the keys: %+v %v", m, err)
		}
	}
	_, other := keys(t)
	if _, err := ReadAny(Text(one, other), got); err == nil {
		t.Error("a third key was taken")
	}
	for _, bad := range []string{"", KeyText(pub) + "\nabc"} {
		if _, err := Keys(bad); err == nil {
			t.Errorf("%q was read as keys", bad)
		}
	}
}
