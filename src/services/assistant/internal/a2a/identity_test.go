package a2a

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"testing"
	"time"

	"github.com/a2aproject/a2a-go/v2/a2a"
	"github.com/a2aproject/a2a-go/v2/a2asrv"

	"powerlifting/assistant/internal/token"
)

func callerKeys(t *testing.T) (*ecdsa.PrivateKey, *ecdsa.PublicKey) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	return key, &key.PublicKey
}

func signedAssertion(t *testing.T, key *ecdsa.PrivateKey, domain, person, athlete string) string {
	t.Helper()
	signer := &token.CallerSigner{Key: key, TTL: time.Minute, Now: time.Now}
	raw, err := signer.Mint(domain, nil, person, athlete)
	if err != nil {
		t.Fatal(err)
	}
	return raw
}

func contextWith(messageMetadata map[string]any) *a2asrv.ExecutorContext {
	return &a2asrv.ExecutorContext{
		ContextID: "chat_42",
		Message:   &a2a.Message{ID: "m1", Role: a2a.MessageRoleUser, Metadata: messageMetadata},
	}
}

func TestVerifiedAssertionSuppliesIdentity(t *testing.T) {
	key, publicKey := callerKeys(t)
	verifier := NewVerifier(publicKey)
	raw := signedAssertion(t, key, "analytics", "person_1", "athlete_1")

	identity, ok := identityFrom(contextWith(map[string]any{metaAssert: raw}), "analytics", verifier)
	if !ok {
		t.Fatal("verified assertion was rejected")
	}
	if identity.Person != "person_1" || identity.Athlete != "athlete_1" {
		t.Fatalf("identity = %+v", identity)
	}
	if identity.Source != "analytics" {
		t.Fatalf("source = %q, want the routed domain", identity.Source)
	}
}

func TestVerifiedIdentityIgnoresSpoofedIdentityMetadata(t *testing.T) {
	key, publicKey := callerKeys(t)
	verifier := NewVerifier(publicKey)
	raw := signedAssertion(t, key, "analytics", "person_verified", "athlete_verified")

	identity, ok := identityFrom(contextWith(map[string]any{
		metaAssert:        raw,
		metaPerson:        "person_spoofed",
		metaAthlete:       "athlete_spoofed",
		metaSource:        "other-domain",
		"conversation_id": "untrusted-conversation",
	}), "analytics", verifier)
	if !ok {
		t.Fatal("verified assertion was rejected")
	}
	if identity.Person != "person_verified" || identity.Athlete != "athlete_verified" || identity.Source != "analytics" {
		t.Fatalf("verified identity was overwritten: %+v", identity)
	}
	if identity.ChatID != "chat_42" {
		t.Fatalf("chat id = %q, want the A2A context id", identity.ChatID)
	}
}

func TestSpoofedMetadataCannotForgeIdentity(t *testing.T) {
	_, publicKey := callerKeys(t)
	verifier := NewVerifier(publicKey)

	spoofed := map[string]any{metaPerson: "person_victim", metaAthlete: "athlete_victim"}
	if _, ok := identityFrom(contextWith(spoofed), "analytics", verifier); ok {
		t.Fatal("unsigned metadata was accepted as identity")
	}
}

func TestAssertionForAnotherDomainIsRejected(t *testing.T) {
	key, publicKey := callerKeys(t)
	verifier := NewVerifier(publicKey)
	raw := signedAssertion(t, key, "imports", "person_1", "athlete_1")

	if _, ok := identityFrom(contextWith(map[string]any{metaAssert: raw}), "analytics", verifier); ok {
		t.Fatal("an assertion minted for another domain was accepted")
	}
}

func TestAssertionSignedByForeignKeyIsRejected(t *testing.T) {
	_, publicKey := callerKeys(t)
	foreign, _ := callerKeys(t)
	verifier := NewVerifier(publicKey)
	raw := signedAssertion(t, foreign, "analytics", "person_1", "athlete_1")

	if _, ok := identityFrom(contextWith(map[string]any{metaAssert: raw}), "analytics", verifier); ok {
		t.Fatal("an assertion signed by another key was accepted")
	}
}

func TestNilVerifierFallsBackToMetadataForLocalUse(t *testing.T) {
	identity, ok := identityFrom(contextWith(map[string]any{metaPerson: "person_1", metaAthlete: "athlete_1"}), "analytics", nil)
	if !ok {
		t.Fatal("metadata identity should be accepted when no verifier is configured")
	}
	if identity.Person != "person_1" {
		t.Fatalf("identity = %+v", identity)
	}
}

func TestNilVerifierRejectsAnonymousCaller(t *testing.T) {
	if _, ok := identityFrom(contextWith(map[string]any{}), "analytics", nil); ok {
		t.Fatal("an anonymous caller must be rejected")
	}
}

func TestNilExecutorContextIsRejected(t *testing.T) {
	if _, ok := identityFrom(nil, "analytics", nil); ok {
		t.Fatal("a nil executor context must be rejected")
	}
}
