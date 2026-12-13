package session

import (
	"crypto/rand"
	"encoding/hex"
)

func newID() string {
	raw := make([]byte, 16)
	if _, err := rand.Read(raw); err != nil {
		return hex.EncodeToString([]byte("adk-fallback-id"))
	}
	return hex.EncodeToString(raw)
}
