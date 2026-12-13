package a2a

import (
	"strings"

	"github.com/a2aproject/a2a-go/v2/a2asrv"

	"powerlifting/assistant/internal/adk"
)

const (
	metaPerson  = "person"
	metaAthlete = "athlete"
	metaSource  = "source"
)

func identityFrom(execCtx *a2asrv.ExecutorContext, domain string) adk.Identity {
	if execCtx == nil {
		return adk.Identity{}
	}
	identity := adk.Identity{Source: domain}
	applyMetadata(&identity, execCtx.Metadata)
	if execCtx.Message != nil {
		applyMetadata(&identity, execCtx.Message.Metadata)
	}
	return identity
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
