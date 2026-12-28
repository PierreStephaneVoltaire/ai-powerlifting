package customexport

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"mime/multipart"
	"net/http"
	"net/textproto"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/xuri/excelize/v2"
)

type GoogleOAuthConfig struct {
	ClientID          string
	ClientSecret      string
	RedirectURI       string
	PickerAPIKey      string
	CloudAppID        string
	TokenEncKeyBase64 string
	KeyID             string
	TokenURL          string
	RevokeURL         string
	DriveBaseURL      string
	SheetsBaseURL     string
}

type DriveVideoRef struct {
	DriveFileID string `json:"drive_file_id"`
	WebViewLink string `json:"web_view_link"`
	FolderID    string `json:"folder_id,omitempty"`
	FolderURL   string `json:"folder_url,omitempty"`
	Filename    string `json:"filename,omitempty"`
}

type DestinationConfig struct {
	Provider            string                   `json:"provider"`
	SpreadsheetID       string                   `json:"spreadsheet_id"`
	SpreadsheetTitle    string                   `json:"spreadsheet_title"`
	SpreadsheetURL      string                   `json:"spreadsheet_url"`
	WriteMode           string                   `json:"write_mode"`
	TemplateSourceSheet string                   `json:"template_source_sheet,omitempty"`
	WeekHashes          map[string]string        `json:"week_hashes"`
	LastSyncedAt        string                   `json:"last_synced_at,omitempty"`
	DriveBaseFolderID   string                   `json:"drive_base_folder_id,omitempty"`
	DriveBaseFolderName string                   `json:"drive_base_folder_name,omitempty"`
	DriveBaseFolderURL  string                   `json:"drive_base_folder_url,omitempty"`
	DriveBasePath       string                   `json:"drive_base_path,omitempty"`
	SyncVideos          bool                     `json:"sync_videos,omitempty"`
	VideoLinkMode       string                   `json:"video_link_mode,omitempty"`
	VideoFolderIDs      map[string]string        `json:"video_folder_ids,omitempty"`
	VideoLinks          map[string]DriveVideoRef `json:"video_links,omitempty"`
}

type OAuthTokenResult struct {
	AccessToken  string `json:"access_token"`
	RefreshToken string `json:"refresh_token"`
	ExpiresIn    int    `json:"expires_in"`
	Email        string `json:"email"`
	Sub          string `json:"sub"`
}

type SpreadsheetRef struct {
	ID    string `json:"spreadsheet_id"`
	Title string `json:"title"`
	URL   string `json:"spreadsheet_url"`
}

type RemoteSheet struct {
	SheetID         int64    `json:"sheet_id"`
	Title           string   `json:"title"`
	MergedRanges    []string `json:"merged_ranges,omitempty"`
	ProtectedRanges []string `json:"protected_ranges,omitempty"`
}

type RemoteSpreadsheet struct {
	ID           string                     `json:"spreadsheet_id"`
	Title        string                     `json:"title"`
	Sheets       []RemoteSheet              `json:"sheets"`
	FormulaCells map[string]map[string]bool `json:"formula_cells"`
}

type SyncResult struct {
	Spreadsheet  SpreadsheetRef `json:"spreadsheet"`
	SheetsAdded  []string       `json:"sheets_added,omitempty"`
	WeeksSynced  []string       `json:"weeks_synced,omitempty"`
	WeeksSkipped []string       `json:"weeks_skipped,omitempty"`
	RequestsSent int            `json:"requests_sent,omitempty"`
}

var ErrGoogleInvalidGrant = errors.New("google oauth: invalid_grant")

const (
	googleAuthHost = "https://accounts.google.com/o/oauth2/v2/auth"
	googleScope    = "https://www.googleapis.com/auth/drive.file openid email"
	integrationAAD = "|integration#google_drive|"
)

func (cfg GoogleOAuthConfig) withDefaults() GoogleOAuthConfig {
	if cfg.TokenURL == "" {
		cfg.TokenURL = "https://oauth2.googleapis.com/token"
	}
	if cfg.RevokeURL == "" {
		cfg.RevokeURL = "https://oauth2.googleapis.com/revoke"
	}
	if cfg.DriveBaseURL == "" {
		cfg.DriveBaseURL = "https://www.googleapis.com"
	}
	if cfg.SheetsBaseURL == "" {
		cfg.SheetsBaseURL = "https://sheets.googleapis.com"
	}
	return cfg
}

func GeneratePKCE() (verifier, challenge string) {
	buf := make([]byte, 32)
	if _, err := io.ReadFull(rand.Reader, buf); err != nil {
		panic(err)
	}
	verifier = base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(buf)
	sum := sha256.Sum256([]byte(verifier))
	challenge = base64.URLEncoding.WithPadding(base64.NoPadding).EncodeToString(sum[:])
	return verifier, challenge
}

func BuildAuthURL(cfg GoogleOAuthConfig, state, challenge string) string {
	cfg = cfg.withDefaults()
	u, _ := url.Parse(googleAuthHost)
	q := u.Query()
	q.Set("client_id", cfg.ClientID)
	q.Set("redirect_uri", cfg.RedirectURI)
	q.Set("scope", googleScope)
	q.Set("access_type", "offline")
	q.Set("prompt", "consent")
	q.Set("response_type", "code")
	q.Set("state", state)
	q.Set("code_challenge", challenge)
	q.Set("code_challenge_method", "S256")
	u.RawQuery = q.Encode()
	return u.String()
}

func EncryptRefreshToken(key []byte, kid, personPK, token string) (ciphertextB64, nonceB64 string, err error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", "", err
	}
	nonce := make([]byte, gcm.NonceSize())
	if _, err := io.ReadFull(rand.Reader, nonce); err != nil {
		return "", "", err
	}
	aad := []byte(personPK + integrationAAD + kid)
	sealed := gcm.Seal(nonce, nonce, []byte(token), aad)
	return base64.StdEncoding.EncodeToString(sealed[len(nonce):]), base64.StdEncoding.EncodeToString(nonce), nil
}

func DecryptRefreshToken(key []byte, kid, personPK, ciphertextB64, nonceB64 string) (string, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return "", err
	}
	gcm, err := cipher.NewGCM(block)
	if err != nil {
		return "", err
	}
	nonce, err := base64.StdEncoding.DecodeString(nonceB64)
	if err != nil {
		return "", err
	}
	ciphertext, err := base64.StdEncoding.DecodeString(ciphertextB64)
	if err != nil {
		return "", err
	}
	aad := []byte(personPK + integrationAAD + kid)
	plaintext, err := gcm.Open(nil, nonce, ciphertext, aad)
	if err != nil {
		return "", err
	}
	return string(plaintext), nil
}

type tokenResponse struct {
	AccessToken      string `json:"access_token"`
	RefreshToken     string `json:"refresh_token"`
	ExpiresIn        int    `json:"expires_in"`
	IDToken          string `json:"id_token"`
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description"`
}

func ExchangeCode(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, code, verifier string) (OAuthTokenResult, error) {
	cfg = cfg.withDefaults()
	form := url.Values{}
	form.Set("grant_type", "authorization_code")
	form.Set("code", code)
	form.Set("redirect_uri", cfg.RedirectURI)
	form.Set("client_id", cfg.ClientID)
	form.Set("client_secret", cfg.ClientSecret)
	form.Set("code_verifier", verifier)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return OAuthTokenResult{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := httpClient.Do(req)
	if err != nil {
		return OAuthTokenResult{}, err
	}
	defer resp.Body.Close()
	var tr tokenResponse
	if err := json.NewDecoder(resp.Body).Decode(&tr); err != nil {
		return OAuthTokenResult{}, fmt.Errorf("decode token response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return OAuthTokenResult{}, fmt.Errorf("token exchange failed: %s: %s", tr.Error, tr.ErrorDescription)
	}
	result := OAuthTokenResult{AccessToken: tr.AccessToken, RefreshToken: tr.RefreshToken, ExpiresIn: tr.ExpiresIn}
	if tr.IDToken != "" {
		parts := strings.Split(tr.IDToken, ".")
		if len(parts) == 3 {
			payload, err := base64.URLEncoding.WithPadding(base64.NoPadding).DecodeString(parts[1])
			if err == nil {
				var claims map[string]any
				if err := json.Unmarshal(payload, &claims); err == nil {
					if v, ok := claims["email"].(string); ok {
						result.Email = v
					}
					if v, ok := claims["sub"].(string); ok {
						result.Sub = v
					}
				}
			}
		}
	}
	return result, nil
}

func RefreshAccessToken(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, refreshToken string) (OAuthTokenResult, error) {
	cfg = cfg.withDefaults()
	form := url.Values{}
	form.Set("grant_type", "refresh_token")
	form.Set("refresh_token", refreshToken)
	form.Set("client_id", cfg.ClientID)
	form.Set("client_secret", cfg.ClientSecret)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.TokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return OAuthTokenResult{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := httpClient.Do(req)
	if err != nil {
		return OAuthTokenResult{}, err
	}
	defer resp.Body.Close()
	var tr tokenResponse
	if err := json.NewDecoder(resp.Body).Decode(&tr); err != nil {
		return OAuthTokenResult{}, fmt.Errorf("decode token response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		if tr.Error == "invalid_grant" {
			return OAuthTokenResult{}, ErrGoogleInvalidGrant
		}
		return OAuthTokenResult{}, fmt.Errorf("token refresh failed: %s: %s", tr.Error, tr.ErrorDescription)
	}
	return OAuthTokenResult{AccessToken: tr.AccessToken, ExpiresIn: tr.ExpiresIn}, nil
}

func RevokeToken(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, token string) error {
	cfg = cfg.withDefaults()
	form := url.Values{}
	form.Set("token", token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.RevokeURL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("token revoke failed: status %d", resp.StatusCode)
	}
	return nil
}

func CreateSpreadsheet(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, accessToken, title string, initialSheets []string) (SpreadsheetRef, error) {
	cfg = cfg.withDefaults()
	sheets := make([]map[string]any, 0, len(initialSheets))
	for _, s := range initialSheets {
		sheets = append(sheets, map[string]any{"properties": map[string]any{"title": s}})
	}
	body := map[string]any{"properties": map[string]any{"title": title}, "sheets": sheets}
	raw, err := json.Marshal(body)
	if err != nil {
		return SpreadsheetRef{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, cfg.SheetsBaseURL+"/v4/spreadsheets", bytes.NewReader(raw))
	if err != nil {
		return SpreadsheetRef{}, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := httpClient.Do(req)
	if err != nil {
		return SpreadsheetRef{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return SpreadsheetRef{}, fmt.Errorf("create spreadsheet failed: status %d", resp.StatusCode)
	}
	var parsed map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return SpreadsheetRef{}, fmt.Errorf("decode create response: %w", err)
	}
	id, _ := parsed["spreadsheetId"].(string)
	titleOut := title
	if props, ok := parsed["properties"].(map[string]any); ok {
		if v, ok := props["title"].(string); ok {
			titleOut = v
		}
	}
	urlOut := "https://docs.google.com/spreadsheets/d/" + id + "/edit"
	if v, ok := parsed["spreadsheetUrl"].(string); ok && v != "" {
		urlOut = v
	}
	return SpreadsheetRef{ID: id, Title: titleOut, URL: urlOut}, nil
}

func InspectSpreadsheet(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, accessToken, spreadsheetID string) (RemoteSpreadsheet, error) {
	cfg = cfg.withDefaults()
	fields := "sheets.properties(sheetId,title,index,gridProperties(rowCount,columnCount)),sheets.merges,protectedRanges(sheetId,range(sheetId,startRowIndex,endRowIndex,startColumnIndex,endColumnIndex))"
	u := cfg.SheetsBaseURL + "/v4/spreadsheets/" + spreadsheetID + "?" + url.Values{"fields": []string{fields}}.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return RemoteSpreadsheet{}, err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := httpClient.Do(req)
	if err != nil {
		return RemoteSpreadsheet{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return RemoteSpreadsheet{}, fmt.Errorf("inspect spreadsheet failed: status %d", resp.StatusCode)
	}
	var raw struct {
		Sheets []struct {
			Properties struct {
				SheetID        int64 `json:"sheetId"`
				Title          string
				Index          int64
				GridProperties struct {
					RowCount    int64 `json:"rowCount"`
					ColumnCount int64 `json:"columnCount"`
				} `json:"gridProperties"`
			} `json:"properties"`
			Merges []map[string]any `json:"merges"`
		} `json:"sheets"`
		ProtectedRanges []struct {
			SheetID int64          `json:"sheetId"`
			Range   map[string]any `json:"range"`
		} `json:"protectedRanges"`
		Properties struct {
			Title string `json:"title"`
		} `json:"properties"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&raw); err != nil {
		return RemoteSpreadsheet{}, fmt.Errorf("decode inspect response: %w", err)
	}
	out := RemoteSpreadsheet{ID: spreadsheetID, Title: raw.Properties.Title, Sheets: nil, FormulaCells: map[string]map[string]bool{}}
	sheetIDToTitle := map[int64]string{}
	protectedBySheet := map[int64][]string{}
	for _, pr := range raw.ProtectedRanges {
		protectedBySheet[pr.SheetID] = append(protectedBySheet[pr.SheetID], gridRangeToA1(pr.Range))
	}
	sheets := make([]RemoteSheet, 0, len(raw.Sheets))
	for _, s := range raw.Sheets {
		merged := make([]string, 0, len(s.Merges))
		for _, m := range s.Merges {
			merged = append(merged, gridRangeToA1(m))
		}
		sheetIDToTitle[s.Properties.SheetID] = s.Properties.Title
		sheets = append(sheets, RemoteSheet{
			SheetID:         s.Properties.SheetID,
			Title:           s.Properties.Title,
			MergedRanges:    merged,
			ProtectedRanges: protectedBySheet[s.Properties.SheetID],
		})
	}
	out.Sheets = sheets

	ranges := make([]string, 0, len(sheets))
	for _, s := range sheets {
		rowCount, columnCount := int64(0), int64(0)
		for _, src := range raw.Sheets {
			if src.Properties.SheetID == s.SheetID {
				rowCount = src.Properties.GridProperties.RowCount
				columnCount = src.Properties.GridProperties.ColumnCount
				break
			}
		}
		if rowCount <= 0 || columnCount <= 0 {
			continue
		}
		ranges = append(ranges, s.Title+"!A1:"+colLetter(int(columnCount))+strconv.FormatInt(rowCount, 10))
	}
	if len(ranges) > 0 {
		q := url.Values{}
		for _, r := range ranges {
			q.Add("ranges", r)
		}
		q.Set("valueRenderOption", "FORMULA")
		u2 := cfg.SheetsBaseURL + "/v4/spreadsheets/" + spreadsheetID + "/values:batchGet?" + q.Encode()
		req2, err := http.NewRequestWithContext(ctx, http.MethodGet, u2, nil)
		if err != nil {
			return out, err
		}
		req2.Header.Set("Authorization", "Bearer "+accessToken)
		resp2, err := httpClient.Do(req2)
		if err != nil {
			return out, err
		}
		defer resp2.Body.Close()
		if resp2.StatusCode < 200 || resp2.StatusCode >= 300 {
			return out, fmt.Errorf("batch get values failed: status %d", resp2.StatusCode)
		}
		var br struct {
			ValueRanges []struct {
				Range  string  `json:"range"`
				Values [][]any `json:"values"`
			} `json:"valueRanges"`
		}
		if err := json.NewDecoder(resp2.Body).Decode(&br); err != nil {
			return out, fmt.Errorf("decode batch get response: %w", err)
		}
		for _, vr := range br.ValueRanges {
			sheetName := rangeSheetName(vr.Range)
			for i, row := range vr.Values {
				for j, cell := range row {
					if str, ok := cell.(string); ok && strings.HasPrefix(str, "=") {
						if out.FormulaCells[sheetName] == nil {
							out.FormulaCells[sheetName] = map[string]bool{}
						}
						out.FormulaCells[sheetName][colLetter(j+1)+strconv.Itoa(i+1)] = true
					}
				}
			}
		}
	}
	return out, nil
}

func doWithBackoff(ctx context.Context, httpClient *http.Client, method, u string, body any) (*http.Response, error) {
	backoff := 1 * time.Second
	var lastResp *http.Response
	for attempt := 0; attempt < 5; attempt++ {
		var reader io.Reader
		if body != nil {
			raw, err := json.Marshal(body)
			if err != nil {
				return nil, err
			}
			reader = bytes.NewReader(raw)
		}
		req, err := http.NewRequestWithContext(ctx, method, u, reader)
		if err != nil {
			return nil, err
		}
		if body != nil {
			req.Header.Set("Content-Type", "application/json")
		}
		resp, err := httpClient.Do(req)
		if err != nil {
			return nil, err
		}
		if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
			lastResp = resp
			select {
			case <-ctx.Done():
				return resp, ctx.Err()
			case <-time.After(backoff):
			}
			backoff *= 2
			if backoff > 30*time.Second {
				backoff = 30 * time.Second
			}
			continue
		}
		return resp, nil
	}
	if lastResp != nil {
		return lastResp, fmt.Errorf("google api failed after retries: status %d", lastResp.StatusCode)
	}
	return nil, fmt.Errorf("google api failed after retries")
}

func checkGoogleResponse(resp *http.Response) error {
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		return nil
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	var parsed struct {
		Error struct {
			Code    int    `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(raw, &parsed); err == nil && parsed.Error.Message != "" {
		return fmt.Errorf("google api error: %s", parsed.Error.Message)
	}
	return fmt.Errorf("google api error: status %d", resp.StatusCode)
}

func SyncSpreadsheet(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, accessToken string, dest DestinationConfig, spec CustomExportSpec, rowsByWeek map[string][][]any, weekHashes map[string]string) (*SyncResult, error) {
	cfg = cfg.withDefaults()
	remote, err := InspectSpreadsheet(ctx, cfg, httpClient, accessToken, dest.SpreadsheetID)
	if err != nil {
		return nil, err
	}
	switch dest.WriteMode {
	case "replace_sheet", "add_sheet", "sync_missing_weeks":
	default:
		return nil, fmt.Errorf("unsupported write mode: %s", dest.WriteMode)
	}

	result := &SyncResult{Spreadsheet: SpreadsheetRef{ID: dest.SpreadsheetID, Title: remote.Title, URL: "https://docs.google.com/spreadsheets/d/" + dest.SpreadsheetID + "/edit"}}

	existing := map[string]RemoteSheet{}
	for _, s := range remote.Sheets {
		existing[s.Title] = s
	}

	weeks := make([]string, 0, len(rowsByWeek))
	for w := range rowsByWeek {
		weeks = append(weeks, w)
	}
	sort.Strings(weeks)

	sheetRows := map[string][][]any{}
	var sheetOrder []string
	sheetsAdded := []string{}
	weeksSynced := []string{}
	weeksSkipped := []string{}
	taken := map[string]bool{}

	for _, w := range weeks {
		name := sheetNameForWeek(spec, w)
		switch dest.WriteMode {
		case "add_sheet":
			final := disambiguateSheetName(name, existing, taken)
			sheetsAdded = append(sheetsAdded, final)
			taken[final] = true
			existing[final] = RemoteSheet{Title: final}
			if _, ok := sheetRows[final]; !ok {
				sheetOrder = append(sheetOrder, final)
			}
			sheetRows[final] = append(sheetRows[final], rowsByWeek[w]...)
			weeksSynced = append(weeksSynced, w)
		case "replace_sheet":
			if _, ok := existing[name]; !ok {
				sheetsAdded = append(sheetsAdded, name)
				existing[name] = RemoteSheet{Title: name}
			}
			if _, ok := sheetRows[name]; !ok {
				sheetOrder = append(sheetOrder, name)
			}
			sheetRows[name] = append(sheetRows[name], rowsByWeek[w]...)
			weeksSynced = append(weeksSynced, w)
		case "sync_missing_weeks":
			hash := contentHash(rowsByWeek[w])
			existingHash := weekHashes[w]
			if _, ok := existing[name]; !ok || existingHash == "" || existingHash != hash {
				if _, ok := existing[name]; !ok {
					sheetsAdded = append(sheetsAdded, name)
					existing[name] = RemoteSheet{Title: name}
				}
				if _, ok := sheetRows[name]; !ok {
					sheetOrder = append(sheetOrder, name)
				}
				sheetRows[name] = append(sheetRows[name], rowsByWeek[w]...)
				weeksSynced = append(weeksSynced, w)
			} else {
				weeksSkipped = append(weeksSkipped, w)
			}
		}
	}

	sheetIDByName := map[string]int64{}
	for _, s := range remote.Sheets {
		sheetIDByName[s.Title] = s.SheetID
	}
	var requests []map[string]any
	for _, name := range sheetsAdded {
		id := newSheetID(name, sheetIDByName)
		sheetIDByName[name] = id
		requests = append(requests, map[string]any{
			"addSheet": map[string]any{
				"properties": map[string]any{"sheetId": id, "title": name},
			},
		})
	}
	for _, name := range sheetOrder {
		rows := sheetRows[name]
		if len(rows) == 0 {
			continue
		}
		sheetID := sheetIDByName[name]
		var protectedRanges []string
		for _, remoteSheet := range remote.Sheets {
			if remoteSheet.Title == name {
				protectedRanges = append(protectedRanges, remoteSheet.ProtectedRanges...)
				protectedRanges = append(protectedRanges, remoteSheet.MergedRanges...)
				break
			}
		}
		cellRequests := []map[string]any{}
		for rIdx, row := range rows {
			for cIdx, cell := range row {
				ref := colLetter(cIdx+1) + strconv.Itoa(rIdx+1)
				if remote.FormulaCells[name] != nil && remote.FormulaCells[name][ref] || cellInAnyA1Range(ref, protectedRanges) {
					continue
				}
				ev := extendedValue(cell)
				if ev == nil {
					continue
				}
				cellRequests = append(cellRequests, map[string]any{
					"updateCells": map[string]any{
						"range": map[string]any{
							"sheetId": sheetID, "startRowIndex": rIdx, "endRowIndex": rIdx + 1,
							"startColumnIndex": cIdx, "endColumnIndex": cIdx + 1,
						},
						"rows":   []map[string]any{{"values": []map[string]any{{"userEnteredValue": ev}}}},
						"fields": "userEnteredValue",
					},
				})
			}
		}
		requests = append(requests, cellRequests...)
	}

	if len(requests) > 0 {
		body := map[string]any{"requests": requests}
		u := cfg.SheetsBaseURL + "/v4/spreadsheets/" + dest.SpreadsheetID + ":batchUpdate"
		resp, err := doWithBackoff(ctx, httpClient, http.MethodPost, u, body)
		if err != nil {
			return result, err
		}
		defer resp.Body.Close()
		if err := checkGoogleResponse(resp); err != nil {
			return result, err
		}
		var parsed struct {
			Replies []map[string]any `json:"replies"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&parsed)
		result.RequestsSent = len(requests)
	}

	result.WeeksSynced = weeksSynced
	result.WeeksSkipped = weeksSkipped
	result.SheetsAdded = sheetsAdded
	return result, nil
}

func cellInAnyA1Range(cell string, ranges []string) bool {
	col, row, err := excelize.CellNameToCoordinates(cell)
	if err != nil {
		return false
	}
	for _, raw := range ranges {
		parts := strings.Split(strings.ReplaceAll(strings.TrimSpace(raw), "$", ""), ":")
		if len(parts) == 1 {
			parts = append(parts, parts[0])
		}
		if len(parts) != 2 {
			continue
		}
		startCol, startRow, startErr := excelize.CellNameToCoordinates(parts[0])
		endCol, endRow, endErr := excelize.CellNameToCoordinates(parts[1])
		if startErr == nil && endErr == nil && col >= startCol && col <= endCol && row >= startRow && row <= endRow {
			return true
		}
	}
	return false
}

func sheetNameForWeek(spec CustomExportSpec, week string) string {
	if spec.Layout.Mode == "one_sheet_per_week" {
		if name := spec.Layout.WeekSheets[week]; name != "" {
			return name
		}
		for _, mapping := range spec.Mappings {
			if mapping.Week == week && mapping.SheetTarget != "" {
				return mapping.SheetTarget
			}
		}
		if spec.Layout.WeekSheetPattern != "" {
			return strings.ReplaceAll(spec.Layout.WeekSheetPattern, "{week}", week)
		}
	}
	return "Export"
}

func disambiguateSheetName(name string, existing map[string]RemoteSheet, taken map[string]bool) string {
	if _, ok := existing[name]; !ok && !taken[name] {
		return name
	}
	for i := 2; ; i++ {
		cand := fmt.Sprintf("%s (%d)", name, i)
		if _, ok := existing[cand]; !ok && !taken[cand] {
			return cand
		}
	}
}

func newSheetID(name string, takenIDs map[string]int64) int64 {
	h := fnv.New64a()
	io.WriteString(h, name)
	id := int64(h.Sum64() & 0x7FFFFFFFFFFFFFFF)
	if id == 0 {
		id = 1
	}
	for {
		conflict := false
		for _, v := range takenIDs {
			if v == id {
				conflict = true
				break
			}
		}
		if !conflict {
			break
		}
		id++
	}
	return id
}

func contentHash(rows [][]any) string {
	raw, _ := json.Marshal(rows)
	sum := sha256.Sum256(raw)
	return "sha256:" + hex.EncodeToString(sum[:])
}

func WeekContentHashes(rowsByWeek map[string][][]any) map[string]string {
	hashes := make(map[string]string, len(rowsByWeek))
	for week, rows := range rowsByWeek {
		hashes[week] = contentHash(rows)
	}
	return hashes
}

func colLetter(n int) string {
	var b strings.Builder
	for n > 0 {
		n--
		b.WriteByte(byte('A' + n%26))
		n /= 26
	}
	runes := []rune(b.String())
	for i, j := 0, len(runes)-1; i < j; i, j = i+1, j-1 {
		runes[i], runes[j] = runes[j], runes[i]
	}
	return string(runes)
}

func gridRangeToA1(g map[string]any) string {
	startCol := colLetter(int(toFloat(g["startColumnIndex"])) + 1)
	startRow := int(toFloat(g["startRowIndex"])) + 1
	endCol := colLetter(int(toFloat(g["endColumnIndex"])))
	endRow := int(toFloat(g["endRowIndex"]))
	return startCol + strconv.Itoa(startRow) + ":" + endCol + strconv.Itoa(endRow)
}

func toFloat(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case int:
		return float64(x)
	case int64:
		return float64(x)
	}
	return 0
}

func rangeSheetName(rg string) string {
	i := strings.LastIndex(rg, "!")
	if i < 0 {
		return rg
	}
	name := rg[:i]
	name = strings.Trim(name, "'")
	return name
}

func extendedValue(cell any) map[string]any {
	if cell == nil {
		return nil
	}
	switch v := cell.(type) {
	case bool:
		return map[string]any{"boolValue": v}
	case float64:
		return map[string]any{"numberValue": v}
	case float32:
		return map[string]any{"numberValue": float64(v)}
	case int:
		return map[string]any{"numberValue": float64(v)}
	case int64:
		return map[string]any{"numberValue": float64(v)}
	case string:
		return map[string]any{"stringValue": v}
	case json.Number:
		if f, err := v.Float64(); err == nil {
			return map[string]any{"numberValue": f}
		}
		return map[string]any{"stringValue": v.String()}
	default:
		return map[string]any{"stringValue": fmt.Sprintf("%v", cell)}
	}
}

func EnsureDriveFolder(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, accessToken, parentID, name string) (folderID, webViewLink string, err error) {
	cfg = cfg.withDefaults()
	escapedName := strings.ReplaceAll(name, "'", "\\'")
	q := fmt.Sprintf("mimeType='application/vnd.google-apps.folder' and name='%s' and trashed=false", escapedName)
	if parentID != "" {
		q += fmt.Sprintf(" and '%s' in parents", parentID)
	}
	u := cfg.DriveBaseURL + "/drive/v3/files?" + url.Values{"q": []string{q}, "fields": []string{"files(id,webViewLink)"}}.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u, nil)
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 200 && resp.StatusCode < 300 {
		var result struct {
			Files []struct {
				ID          string `json:"id"`
				WebViewLink string `json:"webViewLink"`
			} `json:"files"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&result); err == nil && len(result.Files) > 0 {
			return result.Files[0].ID, result.Files[0].WebViewLink, nil
		}
	}
	body := map[string]any{
		"name":     name,
		"mimeType": "application/vnd.google-apps.folder",
	}
	if parentID != "" {
		body["parents"] = []string{parentID}
	}
	raw, err := json.Marshal(body)
	if err != nil {
		return "", "", err
	}
	req, err = http.NewRequestWithContext(ctx, http.MethodPost, cfg.DriveBaseURL+"/drive/v3/files?fields=id,webViewLink", bytes.NewReader(raw))
	if err != nil {
		return "", "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err = httpClient.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return "", "", fmt.Errorf("create folder failed: status %d", resp.StatusCode)
	}
	var created struct {
		ID          string `json:"id"`
		WebViewLink string `json:"webViewLink"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&created); err != nil {
		return "", "", err
	}
	return created.ID, created.WebViewLink, nil
}

func EnsureVideoFolderHierarchy(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, accessToken, baseFolderID, programName string, week int, day string, cache map[string]string) (dayFolderID, dayFolderURL string, err error) {
	if programName == "" {
		programName = "Program"
	}
	if week <= 0 {
		week = 0
	}
	if day == "" {
		day = "Day"
	}
	programPath := fmt.Sprintf("%s/%s", baseFolderID, programName)
	weekPath := fmt.Sprintf("%s/Week %d", programPath, week)
	dayPath := fmt.Sprintf("%s/%s", weekPath, day)
	if id, ok := cache[dayPath]; ok {
		return id, "https://drive.google.com/drive/folders/" + id, nil
	}
	programID, _, err := EnsureDriveFolder(ctx, cfg, httpClient, accessToken, baseFolderID, programName)
	if err != nil {
		return "", "", err
	}
	cache[fmt.Sprintf("%s/%s", baseFolderID, programName)] = programID
	weekID, _, err := EnsureDriveFolder(ctx, cfg, httpClient, accessToken, programID, fmt.Sprintf("Week %d", week))
	if err != nil {
		return "", "", err
	}
	cache[weekPath] = weekID
	dayID, dayURL, err := EnsureDriveFolder(ctx, cfg, httpClient, accessToken, weekID, day)
	if err != nil {
		return "", "", err
	}
	cache[dayPath] = dayID
	return dayID, dayURL, nil
}

func UploadDriveVideo(ctx context.Context, cfg GoogleOAuthConfig, httpClient *http.Client, accessToken, parentFolderID, filename, contentType string, data []byte) (DriveVideoRef, error) {
	cfg = cfg.withDefaults()
	var buf bytes.Buffer
	writer := multipart.NewWriter(&buf)
	metadata := map[string]any{
		"name":    filename,
		"parents": []string{parentFolderID},
	}
	metadataBytes, err := json.Marshal(metadata)
	if err != nil {
		return DriveVideoRef{}, err
	}
	metadataPart, err := writer.CreatePart(textproto.MIMEHeader{"Content-Type": {"application/json; charset=UTF-8"}})
	if err != nil {
		return DriveVideoRef{}, err
	}
	if _, err := metadataPart.Write(metadataBytes); err != nil {
		return DriveVideoRef{}, err
	}
	filePart, err := writer.CreatePart(textproto.MIMEHeader{"Content-Type": {contentType}})
	if err != nil {
		return DriveVideoRef{}, err
	}
	if _, err := filePart.Write(data); err != nil {
		return DriveVideoRef{}, err
	}
	if err := writer.Close(); err != nil {
		return DriveVideoRef{}, err
	}
	u := cfg.DriveBaseURL + "/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, u, &buf)
	if err != nil {
		return DriveVideoRef{}, err
	}
	req.Header.Set("Content-Type", "multipart/related; boundary="+writer.Boundary())
	req.Header.Set("Authorization", "Bearer "+accessToken)
	resp, err := httpClient.Do(req)
	if err != nil {
		return DriveVideoRef{}, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return DriveVideoRef{}, fmt.Errorf("upload video failed: status %d", resp.StatusCode)
	}
	var result struct {
		ID          string `json:"id"`
		WebViewLink string `json:"webViewLink"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return DriveVideoRef{}, err
	}
	return DriveVideoRef{
		DriveFileID: result.ID,
		WebViewLink: result.WebViewLink,
		FolderID:    parentFolderID,
		FolderURL:   "https://drive.google.com/drive/folders/" + parentFolderID,
		Filename:    filename,
	}, nil
}
