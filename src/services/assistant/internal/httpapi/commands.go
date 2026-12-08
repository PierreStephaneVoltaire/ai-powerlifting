package httpapi

import (
	"errors"
	"net/http"

	"powerlifting/assistant/internal/store"
)

func (s *Server) clearHistory(w http.ResponseWriter, r *http.Request) {
	caller, ok := s.authorize(w, r)
	if !ok {
		return
	}
	ref, err := store.ParseConversationID(r.PathValue("conversation_id"))
	if err != nil || ref.Shared || ref.Owner != caller.Person || ref.Athlete != caller.Athlete {
		writeError(w, http.StatusForbidden, "only the owner can clear this private web conversation")
		return
	}
	identity, err := s.Access.Resolve(r.Context(), caller.Person, ref.Athlete)
	if err != nil {
		writeError(w, accessStatus(err), "no active access to this Athlete")
		return
	}
	if !identity.Has("ai:use") {
		writeError(w, http.StatusForbidden, "AI access required")
		return
	}
	err = s.Store.ClearHistory(r.Context(), ref)
	if errors.Is(err, store.ErrConversationBusy) {
		writeError(w, http.StatusConflict, err.Error())
		return
	}
	if err != nil {
		writeError(w, http.StatusServiceUnavailable, "conversation store unavailable")
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"status": "cleared"})
}
