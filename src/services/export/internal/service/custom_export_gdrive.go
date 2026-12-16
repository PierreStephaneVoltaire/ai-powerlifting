package service

import (
	"context"
	"crypto/subtle"
	"encoding/base64"
	"errors"
	"net/http"
	"time"

	"powerlifting/export/internal/apperr"
	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/customexport"
	"powerlifting/export/internal/values"
)

const (
	gdriveStatePrefix   = "oauth:gdrive:state:"
	gdriveStateTTL      = 10 * time.Minute
	gdriveIntegrationSK = "integration#google_drive"
	gdriveReturnTo      = "/custom-exports"
	gdriveKeyID         = "v1"
)

func (s *Service) googleOAuth() (customexport.GoogleOAuthConfig, error) {
	cfg := s.Google
	if cfg.ClientID == "" || cfg.ClientSecret == "" || cfg.RedirectURI == "" {
		return cfg, unavailable("Google Drive integration is not configured")
	}
	return cfg, nil
}

func (s *Service) googleHTTP() *http.Client {
	if s.GoogleHTTP != nil {
		return s.GoogleHTTP
	}
	return &http.Client{Timeout: 30 * time.Second}
}

func (s *Service) tokenKey() ([]byte, string, error) {
	raw, err := base64.StdEncoding.DecodeString(s.Google.TokenEncKeyBase64)
	if err != nil || len(raw) != 32 {
		return nil, "", unavailable("Google token encryption key is not configured")
	}
	kid := s.Google.KeyID
	if kid == "" {
		kid = gdriveKeyID
	}
	return raw, kid, nil
}

func (s *Service) integration(ctx context.Context, person string) (map[string]any, error) {
	if s.Store == nil {
		return map[string]any{}, nil
	}
	item, err := s.Store.Get(ctx, person, gdriveIntegrationSK)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	if item == nil {
		return map[string]any{}, nil
	}
	return item, nil
}

func (s *Service) putIntegration(ctx context.Context, person string, item map[string]any) error {
	if s.Store == nil {
		return unavailable("Definition storage unavailable")
	}
	item["pk"] = person
	item["sk"] = gdriveIntegrationSK
	if err := s.Store.Put(ctx, item); err != nil {
		return apperr.Upstream(err.Error())
	}
	return nil
}

func (s *Service) googleAccessToken(ctx context.Context, person string) (string, error) {
	cfg, err := s.googleOAuth()
	if err != nil {
		return "", err
	}
	item, err := s.integration(ctx, person)
	if err != nil {
		return "", err
	}
	ciphertext := values.Str2(item["refresh_token_ciphertext"])
	if ciphertext == "" {
		return "", apperr.Forbidden("Google Drive is not connected")
	}
	key, kid, err := s.tokenKey()
	if err != nil {
		return "", err
	}
	refreshToken, err := customexport.DecryptRefreshToken(key, values.Str2(firstSet(item["token_kid"], kid)), person, ciphertext, values.Str2(item["refresh_token_nonce"]))
	if err != nil {
		return "", apperr.Forbidden("Google Drive connection needs to be reconnected")
	}
	token, err := customexport.RefreshAccessToken(ctx, cfg, s.googleHTTP(), refreshToken)
	if errors.Is(err, customexport.ErrGoogleInvalidGrant) {
		if storeErr := s.putIntegration(ctx, person, map[string]any{"status": "needs_reconnect", "email": values.Str2(item["email"]), "refresh_token_ciphertext": "", "refresh_token_nonce": "", "updated_at": s.Now().UTC().Format(time.RFC3339Nano)}); storeErr != nil && s.Log != nil {
			s.Log.Warn("gdrive reconnect marker failed", "error", storeErr)
		}
		return "", apperr.Forbidden("Google Drive connection needs to be reconnected")
	}
	if err != nil {
		return "", apperr.Upstream(err.Error())
	}
	return token.AccessToken, nil
}

func (s *Service) customExportGDriveStatus(ctx context.Context, caller auth.Caller) (any, error) {
	item, err := s.integration(ctx, caller.Person)
	if err != nil {
		return nil, err
	}
	status := values.Str2(item["status"])
	if status == "" {
		status = "disconnected"
	}
	connected := status == "connected" && values.Str2(item["refresh_token_ciphertext"]) != ""
	if status == "connected" && !connected {
		status = "needs_reconnect"
	}
	return map[string]any{
		"connected":       connected,
		"status":          status,
		"email":           values.Str2(item["email"]),
		"needs_reconnect": status == "needs_reconnect",
		"connected_at":    values.Str2(item["connected_at"]),
	}, nil
}
func (s *Service) customExportGDriveAuthURL(ctx context.Context, args map[string]any, caller auth.Caller) (any, error) {
	personPK := values.Str2(args["person_pk"])
	nonce := values.Str2(args["cookie_nonce"])
	returnTo := values.Str2(args["return_to"])
	if returnTo == "" {
		returnTo = gdriveReturnTo
	}
	if personPK != caller.Person {
		return nil, apperr.Forbidden("person_pk must match the authenticated identity")
	}
	if nonce == "" {
		return nil, apperr.Validation("cookie_nonce is required")
	}
	if returnTo != gdriveReturnTo {
		return nil, apperr.Forbidden("return_to is not allowed")
	}
	cfg, err := s.googleOAuth()
	if err != nil {
		return nil, err
	}
	if s.States == nil {
		return nil, unavailable("OAuth state store unavailable")
	}
	if _, _, err := s.tokenKey(); err != nil {
		return nil, err
	}
	verifier, challenge := customexport.GeneratePKCE()
	state, err := randomToken(32)
	if err != nil {
		return nil, apperr.Internal(err.Error())
	}
	record := map[string]any{"code_verifier": verifier, "person_pk": personPK, "cookie_nonce": nonce, "return_to": returnTo}
	if err := s.States.PutState(ctx, gdriveStatePrefix+state, record, gdriveStateTTL); err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	return map[string]any{"auth_url": customexport.BuildAuthURL(cfg, state, challenge), "state": state}, nil
}

func (s *Service) customExportGDriveCallback(ctx context.Context, args map[string]any, caller auth.Caller) (any, error) {
	state := values.Str2(args["state"])
	nonce := values.Str2(args["cookie_nonce"])
	if state == "" || nonce == "" {
		return nil, apperr.Validation("code, state, and cookie_nonce are required")
	}
	if values.Str2(args["person_pk"]) != caller.Person {
		return nil, apperr.Forbidden("person_pk must match the authenticated identity")
	}
	if s.States == nil {
		return nil, unavailable("OAuth state store unavailable")
	}
	record, err := s.States.TakeState(ctx, gdriveStatePrefix+state)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	if record == nil {
		return nil, apperr.Validation("OAuth state is invalid or expired")
	}
	if values.Str2(record["person_pk"]) != caller.Person {
		return nil, apperr.Forbidden("OAuth state does not belong to the authenticated identity")
	}
	if subtle.ConstantTimeCompare([]byte(values.Str2(record["cookie_nonce"])), []byte(nonce)) != 1 {
		return nil, apperr.Forbidden("OAuth cookie nonce mismatch")
	}
	cfg, err := s.googleOAuth()
	if err != nil {
		return nil, err
	}
	token, err := customexport.ExchangeCode(ctx, cfg, s.googleHTTP(), values.Str2(args["code"]), values.Str2(record["code_verifier"]))
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	now := s.Now().UTC().Format(time.RFC3339Nano)
	if token.RefreshToken == "" {
		if storeErr := s.putIntegration(ctx, caller.Person, map[string]any{"status": "needs_reconnect", "email": token.Email, "sub": token.Sub, "refresh_token_ciphertext": "", "refresh_token_nonce": "", "updated_at": now}); storeErr != nil && s.Log != nil {
			s.Log.Warn("gdrive reconnect marker failed", "error", storeErr)
		}
		return nil, apperr.Validation("Google did not return a refresh token; reconnect required")
	}
	key, kid, err := s.tokenKey()
	if err != nil {
		return nil, err
	}
	ciphertext, nonceB64, err := customexport.EncryptRefreshToken(key, kid, caller.Person, token.RefreshToken)
	if err != nil {
		return nil, apperr.Internal(err.Error())
	}
	item := map[string]any{
		"status":                   "connected",
		"email":                    token.Email,
		"sub":                      token.Sub,
		"refresh_token_ciphertext": ciphertext,
		"refresh_token_nonce":      nonceB64,
		"token_kid":                kid,
		"scopes":                   []any{"drive.file", "openid", "email"},
		"connected_at":             now,
		"updated_at":               now,
	}
	if err := s.putIntegration(ctx, caller.Person, item); err != nil {
		return nil, err
	}
	return map[string]any{"connected": true, "status": "connected", "email": token.Email, "return_to": values.Str2(record["return_to"])}, nil
}

func (s *Service) customExportGDrivePickerToken(ctx context.Context, caller auth.Caller) (any, error) {
	cfg, err := s.googleOAuth()
	if err != nil {
		return nil, err
	}
	accessToken, err := s.googleAccessToken(ctx, caller.Person)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"access_token":  accessToken,
		"developer_key": cfg.PickerAPIKey,
		"app_id":        cfg.CloudAppID,
		"scope":         "https://www.googleapis.com/auth/drive.file",
	}, nil
}

func (s *Service) customExportGDriveCreateSheet(ctx context.Context, args map[string]any, caller auth.Caller) (any, error) {
	cfg, err := s.googleOAuth()
	if err != nil {
		return nil, err
	}
	accessToken, err := s.googleAccessToken(ctx, caller.Person)
	if err != nil {
		return nil, err
	}
	exportID := values.Str2(args["export_id"])
	writeMode := values.Str2(args["write_mode"])
	if writeMode == "" {
		writeMode = "sync_missing_weeks"
	}
	title := values.Str2(args["title"])
	if title == "" {
		title = "NoLift Custom Export"
	}
	initialSheets := []string{"Sheet1"}
	var definition map[string]any
	if exportID != "" {
		item, err := s.loadDefinition(ctx, caller.Person, exportID)
		if err != nil {
			return nil, err
		}
		definition = item
		if raw, ok := item["spec"]; ok && raw != nil {
			if spec, specErr := decodeSpec(raw); specErr == nil && spec.Layout.TemplateWeekSheet != "" {
				initialSheets = []string{spec.Layout.TemplateWeekSheet}
			}
		}
	}
	ref, err := customexport.CreateSpreadsheet(ctx, cfg, s.googleHTTP(), accessToken, title, initialSheets)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	now := s.Now().UTC().Format(time.RFC3339Nano)
	if definition != nil {
		item := values.CopyMap(definition)
		destination := map[string]any{
			"provider":          "google_sheets",
			"spreadsheet_id":    ref.ID,
			"spreadsheet_title": ref.Title,
			"spreadsheet_url":   ref.URL,
			"write_mode":        writeMode,
			"week_hashes":       map[string]any{},
		}
		if existing, ok := definition["destination"].(map[string]any); ok {
			destination["week_hashes"] = existing["week_hashes"]
			if source := values.Str2(existing["template_source_sheet"]); source != "" {
				destination["template_source_sheet"] = source
			}
		}
		item["destination"] = destination
		item["updated_at"] = now
		if s.Store == nil {
			return nil, unavailable("Definition storage unavailable")
		}
		if err := s.Store.Put(ctx, item); err != nil {
			return nil, apperr.Upstream(err.Error())
		}
	}
	return map[string]any{"spreadsheet": ref, "export_id": exportID, "write_mode": writeMode}, nil
}

func (s *Service) customExportGDriveDisconnect(ctx context.Context, caller auth.Caller) (any, error) {
	item, err := s.integration(ctx, caller.Person)
	if err != nil {
		return nil, err
	}
	if ciphertext := values.Str2(item["refresh_token_ciphertext"]); ciphertext != "" {
		s.revokeGoogleToken(ctx, caller.Person, item, ciphertext)
	}
	now := s.Now().UTC().Format(time.RFC3339Nano)
	tombstone := map[string]any{
		"status":                   "disconnected",
		"email":                    values.Str2(item["email"]),
		"refresh_token_ciphertext": "",
		"refresh_token_nonce":      "",
		"token_kid":                "",
		"disconnected_at":          now,
		"updated_at":               now,
	}
	if err := s.putIntegration(ctx, caller.Person, tombstone); err != nil {
		return nil, err
	}
	return map[string]any{"connected": false, "status": "disconnected"}, nil
}

func (s *Service) revokeGoogleToken(ctx context.Context, person string, item map[string]any, ciphertext string) {
	key, kid, err := s.tokenKey()
	if err != nil {
		return
	}
	token, err := customexport.DecryptRefreshToken(key, values.Str2(firstSet(item["token_kid"], kid)), person, ciphertext, values.Str2(item["refresh_token_nonce"]))
	if err != nil {
		return
	}
	cfg, err := s.googleOAuth()
	if err != nil {
		return
	}
	if err := customexport.RevokeToken(ctx, cfg, s.googleHTTP(), token); err != nil && s.Log != nil {
		s.Log.Warn("gdrive revoke failed", "error", err)
	}
}
