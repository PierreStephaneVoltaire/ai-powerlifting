package store

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFileCredentialsRotatesOnFileChange(t *testing.T) {
	dir := t.TempDir()
	write := func(name, value string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(value+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("username", "v-abc-1")
	write("password", "secret-1")

	credentials := NewFileCredentials(dir)
	user, err := credentials.User()
	if err != nil {
		t.Fatal(err)
	}
	password, err := credentials.Password()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-1" || password != "secret-1" {
		t.Fatalf("initial credentials: %q %q", user, password)
	}

	write("username", "v-abc-2")
	write("password", "secret-2")

	fresh := NewFileCredentials(dir)
	user, err = fresh.User()
	if err != nil {
		t.Fatal(err)
	}
	password, err = fresh.Password()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-2" || password != "secret-2" {
		t.Fatalf("rotated credentials: %q %q", user, password)
	}
}

func TestFileCredentialsMissingFile(t *testing.T) {
	credentials := NewFileCredentials(t.TempDir())
	if _, err := credentials.User(); err == nil {
		t.Fatal("expected error for missing credential files")
	}
}