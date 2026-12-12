package store

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

type FileCredentials struct {
	dir      string
	mu       sync.RWMutex
	user     string
	password string
	loaded   bool
}

func NewFileCredentials(dir string) *FileCredentials {
	return &FileCredentials{dir: dir}
}

func (c *FileCredentials) load() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	user, err := readCredentialFile(filepath.Join(c.dir, "username"))
	if err != nil {
		return err
	}
	password, err := readCredentialFile(filepath.Join(c.dir, "password"))
	if err != nil {
		return err
	}
	c.user, c.password, c.loaded = user, password, true
	return nil
}

func (c *FileCredentials) User() (string, error) {
	c.mu.RLock()
	loaded, user := c.loaded, c.user
	c.mu.RUnlock()
	if loaded {
		return user, nil
	}
	if err := c.load(); err != nil {
		return "", err
	}
	c.mu.RLock()
	user = c.user
	c.mu.RUnlock()
	return user, nil
}

func (c *FileCredentials) Password() (string, error) {
	c.mu.RLock()
	loaded, password := c.loaded, c.password
	c.mu.RUnlock()
	if loaded {
		return password, nil
	}
	if err := c.load(); err != nil {
		return "", err
	}
	c.mu.RLock()
	password = c.password
	c.mu.RUnlock()
	return password, nil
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