package a2a

import (
	"crypto/ecdsa"
	"strings"

	"github.com/a2aproject/a2a-go/v2/a2asrv"

	"powerlifting/assistant/internal/adk"
	"powerlifting/assistant/internal/token"
)

const (
	metaPerson  = "person"
	metaAthlete = "athlete"
	metaSource  = "source"
	metaAssert  = "caller_assertion"
)

type Verifier struct {
	key  *ecdsa.PublicKey
	keys map[string]*ecdsa.PublicKey
}

func NewVerifier(publicKey *ecdsa.PublicKey) *Verifier {
	return &Verifier{key: publicKey}
}

func NewDomainVerifier(keys map[string]*ecdsa.PublicKey) *Verifier {
	copied := make(map[string]*ecdsa.PublicKey, len(keys))
	for domain, key := range keys {
		copied[domain] = key
	}
	return &Verifier{keys: copied}
}

func (v *Verifier) keyFor(domain string) *ecdsa.PublicKey {
	if v == nil {
		return nil
	}
	if len(v.keys) > 0 {
		return v.keys[domain]
	}
	return v.key
}

func (v *Verifier) identity(execCtx *a2asrv.ExecutorContext, metadata map[string]any, domain string) (adk.Identity, bool) {
	key := v.keyFor(domain)
	if key == nil {
		return adk.Identity{}, false
	}
	raw, ok := metadata[metaAssert].(string)
	if !ok || strings.TrimSpace(raw) == "" {
		return adk.Identity{}, false
	}
	verified, err := token.VerifyCaller(strings.TrimSpace(raw), key)
	if err != nil || !verified.Matches(domain) {
		return adk.Identity{}, false
	}
	identity := adk.Identity{
		Person:  verified.Person,
		Athlete: verified.Athlete,
		Source:  domain,
		ChatID:  strings.TrimSpace(execCtx.ContextID),
	}
	return identity, true
}

func identityFrom(execCtx *a2asrv.ExecutorContext, domain string, verifier *Verifier) (adk.Identity, bool) {
	if execCtx == nil {
		return adk.Identity{}, false
	}
	metadata := map[string]any{}
	for key, value := range execCtx.Metadata {
		metadata[key] = value
	}
	if execCtx.Message != nil {
		for key, value := range execCtx.Message.Metadata {
			metadata[key] = value
		}
	}
	if identity, ok := verifier.identity(execCtx, metadata, domain); ok {
		return identity, true
	}
	if verifier != nil {
		return adk.Identity{}, false
	}
	identity := adk.Identity{Source: domain, ChatID: strings.TrimSpace(execCtx.ContextID)}
	applyMetadata(&identity, metadata)
	return identity, identity.Person != ""
}

func applyMetadata(identity *adk.Identity, metadata map[string]any) {
	for key, target := range map[string]*string{
		metaPerson:  &identity.Person,
		metaAthlete: &identity.Athlete,
		metaSource:  &identity.Source,
	} {
		value, ok := metadata[key].(string)
		if !ok {
			continue
		}
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			*target = trimmed
		}
	}
}
