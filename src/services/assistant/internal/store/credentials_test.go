package store

import (
	"os"
	"path/filepath"
	"sync"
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
	user, password, err := credentials.Get()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-1" || password != "secret-1" {
		t.Fatalf("initial credentials: %q %q", user, password)
	}

	user, password, err = credentials.Get()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-1" || password != "secret-1" {
		t.Fatalf("unchanged credentials re-read wrong: %q %q", user, password)
	}

	write("username", "v-abc-2")
	write("password", "secret-2")

	user, password, err = credentials.Get()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-2" || password != "secret-2" {
		t.Fatalf("rotated credentials: %q %q", user, password)
	}
}

func TestFileCredentialsRotatesAtomicPair(t *testing.T) {
	dir := t.TempDir()
	write := func(name, value string) {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(value+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("username", "v-abc-1")
	write("password", "secret-1")

	credentials := NewFileCredentials(dir)
	const readers = 8
	var wg sync.WaitGroup
	wg.Add(readers)
	for range readers {
		go func() {
			defer wg.Done()
			for range 50 {
				user, password, err := credentials.Get()
				if err != nil {
					t.Error(err)
					return
				}
				if (user == "v-abc-1" && password != "secret-1") || (user == "v-abc-2" && password != "secret-2") {
					t.Errorf("paired mismatch: %q %q", user, password)
					return
				}
			}
		}()
	}

	write("username", "v-abc-2")
	write("password", "secret-2")
	wg.Wait()
}

func TestFileCredentialsFollowsSecretSymlink(t *testing.T) {
	dir := t.TempDir()
	data := t.TempDir()
	write := func(name, value string) {
		if err := os.WriteFile(filepath.Join(data, name), []byte(value+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	link := func(name string) {
		if err := os.Symlink(filepath.Join(data, name), filepath.Join(dir, name)); err != nil {
			t.Fatal(err)
		}
	}
	write("username", "v-abc-1")
	write("password", "secret-1")
	link("username")
	link("password")

	credentials := NewFileCredentials(dir)
	user, password, err := credentials.Get()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-1" || password != "secret-1" {
		t.Fatalf("initial credentials: %q %q", user, password)
	}

	if err := os.Remove(filepath.Join(data, "password")); err != nil {
		t.Fatal(err)
	}
	write("password", "secret-2")

	user, password, err = credentials.Get()
	if err != nil {
		t.Fatal(err)
	}
	if user != "v-abc-1" || password != "secret-2" {
		t.Fatalf("rotated credentials: %q %q", user, password)
	}
}

func TestFileCredentialsMissingFile(t *testing.T) {
	credentials := NewFileCredentials(t.TempDir())
	if _, _, err := credentials.Get(); err == nil {
		t.Fatal("expected error for missing credential files")
	}
}

func TestFileCredentialsEmptyFile(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "username"), []byte("v-abc-1\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "password"), []byte("  \n"), 0o600); err != nil {
		t.Fatal(err)
	}
	credentials := NewFileCredentials(dir)
	if _, _, err := credentials.Get(); err == nil {
		t.Fatal("expected error for empty credential file")
	}
}
