package httpapi

import (
	"context"
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"powerlifting/prompt-cache/internal/lookup"
)

type failingStore struct{}

func (failingStore) Lookup(context.Context, lookup.Query) lookup.Result { return lookup.Result{} }

func (failingStore) Store(context.Context, lookup.Save) (string, error) {
	return "", errors.New("private storage details")
}

func TestStoreHidesInternalError(t *testing.T) {
	request := httptest.NewRequest("POST", "/store", strings.NewReader(`{"athlete":"a","operation":"b","request":{},"response":{}}`))
	response := httptest.NewRecorder()
	API{Service: failingStore{}}.Handler().ServeHTTP(response, request)
	if response.Code != 500 || strings.Contains(response.Body.String(), "private storage details") || !strings.Contains(response.Body.String(), "internal server error") {
		t.Fatalf("unexpected response: status=%d body=%s", response.Code, response.Body.String())
	}
}
