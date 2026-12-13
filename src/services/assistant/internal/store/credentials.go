package store

import (
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
)

type FileCredentials struct {
	dir      string
	mu       sync.Mutex
	user     string
	password string
	loaded   bool
	key      string
}

func NewFileCredentials(dir string) *FileCredentials {
	return &FileCredentials{dir: dir}
}

func (c *FileCredentials) Get() (string, string, error) {
	c.mu.Lock()
	defer c.mu.Unlock()

	key, err := c.fileKey()
	if err != nil {
		return "", "", err
	}

	if c.loaded && c.key == key {
		return c.user, c.password, nil
	}

	user, err := readCredentialFile(filepath.Join(c.dir, "username"))
	if err != nil {
		return "", "", err
	}
	password, err := readCredentialFile(filepath.Join(c.dir, "password"))
	if err != nil {
		return "", "", err
	}

	c.user, c.password, c.loaded, c.key = user, password, true, key
	return user, password, nil
}

func (c *FileCredentials) fileKey() (string, error) {
	userPath, userModNano, userSize, err := statCredential(filepath.Join(c.dir, "username"))
	if err != nil {
		return "", err
	}
	passwordPath, passwordModNano, passwordSize, err := statCredential(filepath.Join(c.dir, "password"))
	if err != nil {
		return "", err
	}

	return strings.Join([]string{
		userPath, strconv.FormatInt(userModNano, 10), strconv.FormatInt(userSize, 10),
		passwordPath, strconv.FormatInt(passwordModNano, 10), strconv.FormatInt(passwordSize, 10),
	}, "|"), nil
}

func statCredential(path string) (string, int64, int64, error) {
	resolved, err := filepath.EvalSymlinks(path)
	if err != nil {
		return "", 0, 0, fmt.Errorf("resolve credential %s: %w", path, err)
	}
	info, err := os.Stat(resolved)
	if err != nil {
		return "", 0, 0, fmt.Errorf("stat credential %s: %w", resolved, err)
	}
	return resolved, info.ModTime().UnixNano(), info.Size(), nil
}

func readCredentialFile(path string) (string, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", fmt.Errorf("read credential %s: %w", path, err)
	}
	value := strings.TrimSpace(string(data))
	if value == "" {
		return "", fmt.Errorf("credential %s is empty", path)
	}
	return value, nil
}
