package jobtoken

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/golang-jwt/jwt/v5"
)

func testKey(t *testing.T) (*ecdsa.PrivateKey, string) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	der, err := x509.MarshalPKCS8PrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	return key, string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: der}))
}

func verifyToken(raw string, key *ecdsa.PublicKey, now time.Time) (*Claims, error) {
	claims := &Claims{}
	_, err := jwt.ParseWithClaims(raw, claims, func(*jwt.Token) (any, error) { return key, nil },
		jwt.WithValidMethods([]string{jwt.SigningMethodES256.Alg()}),
		jwt.WithIssuer(Issuer),
		jwt.WithAudience(Audience),
		jwt.WithExpirationRequired(),
		jwt.WithLeeway(30*time.Second),
		jwt.WithTimeFunc(func() time.Time { return now }),
	)
	return claims, err
}

func readSubject() Subject {
	return Subject{
		PersonPK:       "person_operator",
		AthletePK:      "person_operator",
		ConversationID: "powerlifting:person_operator:lobechat:conv",
		WorkflowID:     "workflow-1",
		Scope:          []string{"weight_log_get", "session_get", "goals_list", "session_get"},
	}
}

func TestMintReadOnlyTokenVerifies(t *testing.T) {
	key, pemText := testKey(t)
	minter, err := NewMinter(pemText, 0)
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	minter.now = func() time.Time { return now }
	issued, err := minter.Mint(readSubject())
	if err != nil {
		t.Fatal(err)
	}
	claims, err := verifyToken(issued.Token, &key.PublicKey, now)
	if err != nil {
		t.Fatal(err)
	}
	if claims.PersonPK != "person_operator" || claims.AthletePK != "person_operator" {
		t.Fatalf("identity mismatch: %+v", claims)
	}
	if claims.ConversationID != "powerlifting:person_operator:lobechat:conv" || claims.WorkflowID != "workflow-1" {
		t.Fatalf("context mismatch: %+v", claims)
	}
	if claims.Issuer != Issuer || !slices.Equal(claims.Audience, jwt.ClaimStrings{Audience}) {
		t.Fatalf("registered claims mismatch: %+v", claims.RegisteredClaims)
	}
	if claims.ID == "" || claims.ID != issued.JTI {
		t.Fatalf("jti mismatch: claim=%q issued=%q", claims.ID, issued.JTI)
	}
	if !slices.Equal(claims.Scope, []string{"goals_list", "session_get", "weight_log_get"}) {
		t.Fatalf("scope mismatch: %v", claims.Scope)
	}
	wantExpiry := now.Add(DefaultTTL)
	if !claims.ExpiresAt.Time.Equal(wantExpiry) || !issued.ExpiresAt.Equal(wantExpiry) {
		t.Fatalf("expiry mismatch: claim=%v issued=%v want=%v", claims.ExpiresAt.Time, issued.ExpiresAt, wantExpiry)
	}
	if _, err := verifyToken(issued.Token, minter.PublicKey(), now); err != nil {
		t.Fatalf("public key mismatch: %v", err)
	}
}

func TestMintRejectsNonReadOperations(t *testing.T) {
	_, pemText := testKey(t)
	minter, err := NewMinter(pemText, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	denied := []string{
		"session_patch",
		"session_create",
		"session_delete",
		"goals_replace",
		"template_apply",
		"template_apply_confirm",
		"analytics.sections_queue",
		"custom_export_gdrive_disconnect",
		"shell_exec",
		"",
	}
	for _, operation := range denied {
		subject := readSubject()
		subject.Scope = []string{"session_get", operation}
		if _, err := minter.Mint(subject); !errors.Is(err, ErrOperationNotReadOnly) {
			t.Errorf("operation %q error = %v, want ErrOperationNotReadOnly", operation, err)
		}
	}
	subject := readSubject()
	subject.Scope = []string{"session_get", "session_patch"}
	if _, err := ReadOnlyScope(subject.Scope); !errors.Is(err, ErrOperationNotReadOnly) {
		t.Fatalf("mixed scope error = %v", err)
	}
}

func TestMintRequiresIdentityAndScope(t *testing.T) {
	_, pemText := testKey(t)
	minter, _ := NewMinter(pemText, time.Minute)
	for _, subject := range []Subject{
		{AthletePK: "a1", Scope: []string{"session_get"}},
		{PersonPK: "p1", Scope: []string{"session_get"}},
		{PersonPK: "p1", AthletePK: "a1"},
	} {
		if _, err := minter.Mint(subject); err == nil {
			t.Fatalf("incomplete subject accepted: %+v", subject)
		}
	}
}

func TestMintUniqueJTIAndExpiry(t *testing.T) {
	key, pemText := testKey(t)
	minter, _ := NewMinter(pemText, 5*time.Minute)
	now := time.Date(2026, 12, 17, 12, 0, 0, 0, time.UTC)
	minter.now = func() time.Time { return now }
	first, err := minter.Mint(readSubject())
	if err != nil {
		t.Fatal(err)
	}
	second, err := minter.Mint(readSubject())
	if err != nil {
		t.Fatal(err)
	}
	if first.JTI == "" || first.JTI == second.JTI {
		t.Fatalf("jti not unique: %q %q", first.JTI, second.JTI)
	}
	if _, err := verifyToken(first.Token, &key.PublicKey, now.Add(6*time.Minute)); err == nil {
		t.Fatal("expired token accepted")
	}
	other, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if _, err := verifyToken(first.Token, &other.PublicKey, now); err == nil {
		t.Fatal("token verified under a different key")
	}
}

func TestReadOnlyAllowlist(t *testing.T) {
	scope := AllReadOnlyScope()
	if !slices.Contains(scope, "session_get") || !slices.Contains(scope, "goals_list") || !slices.Contains(scope, "weight_log_get") || !slices.Contains(scope, "analytics.lifetime") {
		t.Fatalf("expected read operations missing from allowlist: %v", scope)
	}
	for _, denied := range []string{"session_patch", "session_delete", "template_apply", "template_apply_confirm", "analytics.sections_queue", "custom_export_gdrive_disconnect", "goals_replace"} {
		if slices.Contains(scope, denied) || IsReadOnly(denied) {
			t.Errorf("%q must not be read-only", denied)
		}
	}
	for _, operation := range scope {
		if !IsReadOnly(operation) {
			t.Errorf("%q reported not read-only", operation)
		}
	}
	normalized, err := ReadOnlyScope([]string{"weight_log_get", "session_get", "weight_log_get"})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(normalized, []string{"session_get", "weight_log_get"}) {
		t.Fatalf("scope not deduplicated and sorted: %v", normalized)
	}
	if _, err := ReadOnlyScope(nil); err == nil {
		t.Fatal("empty scope accepted")
	}
}

func TestParsePrivateKeyRejectsInvalidInput(t *testing.T) {
	if _, err := ParsePrivateKey("not pem"); err == nil {
		t.Fatal("invalid PEM accepted")
	}
	rsaLike, err := x509.MarshalPKCS8PrivateKey(struct{}{})
	if err == nil {
		if _, err := ParsePrivateKey(string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: rsaLike}))); err == nil {
			t.Fatal("non-ECDSA key accepted")
		}
	}
	key, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	der, err := x509.MarshalECPrivateKey(key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := ParsePrivateKey(string(pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: der}))); err != nil {
		t.Fatalf("EC private key rejected: %v", err)
	}
}
