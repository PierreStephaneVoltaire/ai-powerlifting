package service

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/service/dynamodb/types"

	"powerlifting/export/internal/apperr"
	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/customexport"
	"powerlifting/export/internal/values"
)

const (
	customExportPrefix  = "custom_export#"
	customExportCatalog = "fields"
)

var customExportMIME = map[string]string{
	"xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"csv":  "text/csv",
	"md":   "text/markdown",
	"txt":  "text/plain",
}

func hasExplicitPermission(access map[string]any, permission string) bool {
	switch list := access["permissions"].(type) {
	case []any:
		for _, value := range list {
			if value == permission {
				return true
			}
		}
	case []string:
		for _, value := range list {
			if value == permission {
				return true
			}
		}
	}
	return false
}

func unavailable(message string) *apperr.Error {
	return &apperr.Error{Status: http.StatusServiceUnavailable, Code: "unavailable", Message: message}
}

func randomToken(size int) (string, error) {
	buf := make([]byte, size)
	if _, err := rand.Read(buf); err != nil {
		return "", err
	}
	return hex.EncodeToString(buf), nil
}

func firstSet(options ...any) any {
	for _, option := range options {
		if option == nil {
			continue
		}
		if text, ok := option.(string); ok && text == "" {
			continue
		}
		return option
	}
	return nil
}

func stringList(items []string) []any {
	out := make([]any, len(items))
	for index, item := range items {
		out[index] = item
	}
	return out
}

func (s *Service) customExport(ctx context.Context, name string, access, args map[string]any, caller auth.Caller) (any, error) {
	switch name {
	case "custom_export_gdrive_status", "custom_export_gdrive_disconnect":
	default:
		if !hasExplicitPermission(access, "ai:use") {
			return nil, apperr.Forbidden("ai:use required")
		}
	}
	switch name {
	case "custom_export_fields":
		return s.customExportFields()
	case "custom_export_list":
		return s.customExportList(ctx, caller)
	case "custom_export_get":
		return s.customExportGet(ctx, args, caller)
	case "custom_export_validate":
		return s.customExportValidate(ctx, args)
	case "custom_export_save":
		return s.customExportSave(ctx, args, caller)
	case "custom_export_delete":
		return s.customExportDelete(ctx, args, caller)
	case "custom_export_preview":
		return s.customExportPreview(ctx, args, access, caller)
	case "custom_export_run":
		return s.customExportRun(ctx, args, access, caller)
	case "custom_export_gdrive_status":
		return s.customExportGDriveStatus(ctx, caller)
	case "custom_export_gdrive_auth_url":
		return s.customExportGDriveAuthURL(ctx, args, caller)
	case "custom_export_gdrive_callback":
		return s.customExportGDriveCallback(ctx, args, caller)
	case "custom_export_gdrive_picker_token":
		return s.customExportGDrivePickerToken(ctx, caller)
	case "custom_export_gdrive_create_sheet":
		return s.customExportGDriveCreateSheet(ctx, args, caller)
	case "custom_export_gdrive_disconnect":
		return s.customExportGDriveDisconnect(ctx, caller)
	}
	return nil, apperr.UnknownOperation()
}

func (s *Service) customExportFields() (any, error) {
	catalog := customexport.FieldCatalog()
	datasets := make([]string, 0, len(catalog))
	fields := make(map[string]any, len(catalog))
	for dataset, entries := range catalog {
		datasets = append(datasets, dataset)
		fields[dataset] = stringList(entries)
	}
	sort.Strings(datasets)
	return map[string]any{"catalog": customExportCatalog, "datasets": stringList(datasets), "fields": fields}, nil
}

func (s *Service) customExportList(ctx context.Context, caller auth.Caller) (any, error) {
	if s.Store == nil {
		return nil, unavailable("Definition storage unavailable")
	}
	items, err := s.Store.QueryPrefix(ctx, caller.Person, customExportPrefix)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	out := make([]any, 0, len(items))
	for _, item := range items {
		if values.Str2(item["deleted_at"]) != "" {
			continue
		}
		out = append(out, customExportSummary(item))
	}
	sort.SliceStable(out, func(i, j int) bool {
		left, _ := out[i].(map[string]any)
		right, _ := out[j].(map[string]any)
		return values.Str2(left["export_id"]) < values.Str2(right["export_id"])
	})
	return map[string]any{"items": out}, nil
}

func (s *Service) customExportGet(ctx context.Context, args map[string]any, caller auth.Caller) (any, error) {
	item, err := s.loadDefinition(ctx, caller.Person, values.Str2(args["export_id"]))
	if err != nil {
		return nil, err
	}
	return map[string]any{"definition": customExportSummary(item)}, nil
}

func customExportSummary(item map[string]any) map[string]any {
	out := values.CopyMap(item)
	delete(out, "pk")
	delete(out, "sk")
	return out
}

func (s *Service) customExportValidate(ctx context.Context, args map[string]any) (any, error) {
	datasets := decodeDatasets(args["datasets"])
	inspection, err := inspectUpload(args)
	if err != nil {
		return nil, err
	}
	if s.Designer == nil {
		return nil, unavailable("Designer unavailable")
	}
	request := customexport.DesignerRequest{
		Inspection:   inspection,
		Instructions: values.Str2(args["instructions"]),
		Datasets:     datasets,
	}
	if raw, present := args["spec"]; present && raw != nil {
		spec, specErr := decodeSpec(raw)
		if specErr != nil {
			return nil, apperr.Validation("spec must be a valid custom export spec")
		}
		request.ExistingSpec = &spec
	}
	verdict, err := s.Designer.ValidateAndCompile(ctx, request)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	return map[string]any{"verdict": verdict, "inspection": inspection}, nil
}

func (s *Service) customExportSave(ctx context.Context, args map[string]any, caller auth.Caller) (any, error) {
	exportID := values.Str2(args["export_id"])
	var existing map[string]any
	if exportID != "" {
		item, err := s.loadDefinition(ctx, caller.Person, exportID)
		if err != nil {
			return nil, err
		}
		existing = item
	} else {
		generated, err := randomToken(12)
		if err != nil {
			return nil, apperr.Internal(err.Error())
		}
		exportID = generated
	}
	raw, present := args["spec"]
	if !present || raw == nil {
		return nil, apperr.Validation("spec is required")
	}
	spec, err := decodeSpec(raw)
	if err != nil {
		return nil, apperr.Validation("spec must be a valid custom export spec")
	}
	if format := values.Str2(args["format"]); format != "" {
		spec.Format = format
	}
	if rawDatasets, ok := args["datasets"]; ok && rawDatasets != nil {
		spec.Datasets = decodeDatasets(rawDatasets)
	}
	if err := customexport.ValidateSpec(spec); err != nil {
		return nil, apperr.Validation(err.Error())
	}
	storedSpec, err := encodeSpec(spec)
	if err != nil {
		return nil, apperr.Internal(err.Error())
	}
	now := s.Now().UTC().Format(time.RFC3339Nano)
	item := map[string]any{
		"pk":           caller.Person,
		"sk":           customExportPrefix + exportID,
		"export_id":    exportID,
		"name":         values.Str2(args["name"]),
		"format":       spec.Format,
		"instructions": values.Str2(args["instructions"]),
		"datasets":     datasetMap(spec.Datasets),
		"spec":         storedSpec,
		"created_at":   now,
		"updated_at":   now,
		"deleted_at":   "",
	}
	if destRaw, ok := args["destination"]; ok {
		if destRaw != nil {
			dest, err := decodeDestination(destRaw)
			if err != nil {
				return nil, apperr.Validation("destination must be a valid destination config")
			}
			destMap, err := encodeDestination(dest)
			if err != nil {
				return nil, apperr.Internal(err.Error())
			}
			item["destination"] = destMap
		} else {
			delete(item, "destination")
		}
	} else if existing != nil {
		item["destination"] = existing["destination"]
	}
	if existing != nil {
		item["created_at"] = firstSet(existing["created_at"], now)
		if item["name"] == "" {
			item["name"] = values.Str2(existing["name"])
		}
		if item["instructions"] == "" {
			item["instructions"] = values.Str2(existing["instructions"])
		}
		for _, key := range []string{"template"} {
			if value, ok := existing[key]; ok && value != nil {
				item[key] = value
			}
		}
	}
	version := "1"
	if previous, ok := item["template"].(map[string]any); ok {
		if current := values.Str2(previous["version"]); current != "" {
			version = current
		}
	}
	if content := values.Str2(args["base64_content"]); content != "" {
		data, err := base64.StdEncoding.DecodeString(content)
		if err != nil {
			return nil, apperr.Validation("base64_content must be valid base64")
		}
		filename := values.Str2(args["filename"])
		if filename == "" {
			filename = exportID + "." + spec.Format
		}
		if _, err := customexport.InspectTemplate(filename, data); err != nil {
			return nil, apperr.Validation(err.Error())
		}
		if s.Templates == nil {
			return nil, unavailable("Template storage unavailable")
		}
		if previous, ok := item["template"].(map[string]any); ok && values.Str2(previous["version"]) != "" {
			version = bumpVersion(values.Str2(previous["version"]))
		}
		if err := s.Templates.PutTemplate(ctx, caller.Person, exportID, version, filename, data); err != nil {
			return nil, apperr.Upstream(err.Error())
		}
		item["template"] = map[string]any{"filename": filename, "version": version}
	}
	if s.Store == nil {
		return nil, unavailable("Definition storage unavailable")
	}
	if err := s.Store.Put(ctx, item); err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	return customExportSummary(item), nil
}

func (s *Service) customExportDelete(ctx context.Context, args map[string]any, caller auth.Caller) (any, error) {
	item, err := s.loadDefinition(ctx, caller.Person, values.Str2(args["export_id"]))
	if err != nil {
		return nil, err
	}
	now := s.Now().UTC().Format(time.RFC3339Nano)
	item["deleted_at"] = now
	item["updated_at"] = now
	if err := s.Store.Put(ctx, item); err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	return map[string]any{"export_id": values.Str2(item["export_id"]), "deleted": true, "deleted_at": now}, nil
}

func (s *Service) loadDefinition(ctx context.Context, person, exportID string) (map[string]any, error) {
	if exportID == "" {
		return nil, apperr.Validation("export_id is required")
	}
	if s.Store == nil {
		return nil, unavailable("Definition storage unavailable")
	}
	item, err := s.Store.Get(ctx, person, customExportPrefix+exportID)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	if item == nil || values.Str2(item["deleted_at"]) != "" {
		return nil, apperr.NotFound("Custom export %s not found", exportID)
	}
	return item, nil
}
func (s *Service) customExportPreview(ctx context.Context, args, access map[string]any, caller auth.Caller) (any, error) {
	request, err := s.resolveCustomExport(ctx, args, caller.Person)
	if err != nil {
		return nil, err
	}
	if err := customexport.ValidateSpec(request.Spec); err != nil {
		return nil, apperr.Validation(err.Error())
	}
	athlete := values.Str2(args["pk"])
	if athlete == "" {
		athlete = caller.Athlete
	}
	bundle, err := s.customExportBundle(ctx, athlete, request.Datasets, access, caller)
	if err != nil {
		return nil, err
	}
	destination := request.destination(args)
	ApplyVideoLinks(&bundle, destination)
	templateBytes := request.TemplateBytes
	if len(templateBytes) == 0 {
		templateBytes, err = s.templateBytes(ctx, caller.Person, request.Definition)
		if err != nil {
			return nil, err
		}
	}
	preview, err := customexport.Preview(request.Spec, bundle, templateBytes)
	if err != nil {
		return nil, apperr.Internal(err.Error())
	}
	sheets := preview.Sheets
	if sheets == nil {
		sheets = map[string][][]string{}
	}
	hashes := preview.WeekHashes
	if hashes == nil {
		hashes = map[string]string{}
	}
	return map[string]any{"sheets": sheets, "week_hashes": hashes, "truncated": preview.Truncated, "warnings": stringList(preview.Warnings), "conflicts": stringList(preview.Conflicts), "would_overwrite": preview.WouldOverwrite}, nil
}

func (s *Service) customExportRun(ctx context.Context, args, access map[string]any, caller auth.Caller) (any, error) {
	request, err := s.resolveCustomExport(ctx, args, caller.Person)
	if err != nil {
		return nil, err
	}
	if err := customexport.ValidateSpec(request.Spec); err != nil {
		return nil, apperr.Validation(err.Error())
	}
	athlete := values.Str2(args["pk"])
	if athlete == "" {
		athlete = caller.Athlete
	}
	bundle, err := s.customExportBundle(ctx, athlete, request.Datasets, access, caller)
	if err != nil {
		return nil, err
	}
	destination := request.destination(args)
	mode := values.Str2(args["mode"])
	if mode == "google_sheets" || (mode == "" && destination.Provider == "google_sheets") {
		return s.customExportSync(ctx, caller, request, bundle, destination)
	}
	ApplyVideoLinks(&bundle, destination)
	templateBytes := request.TemplateBytes
	if len(templateBytes) == 0 {
		templateBytes, err = s.templateBytes(ctx, caller.Person, request.Definition)
		if err != nil {
			return nil, err
		}
	}
	rendered, err := customexport.Render(request.Spec, bundle, templateBytes)
	if err != nil {
		return nil, apperr.Internal(err.Error())
	}
	hashes := rendered.WeekHashes
	if hashes == nil {
		hashes = map[string]string{}
	}
	return map[string]any{
		"filename":        rendered.Filename,
		"format":          rendered.Format,
		"mime_type":       customExportMIME[rendered.Format],
		"content_base64":  base64.StdEncoding.EncodeToString(rendered.Content),
		"week_hashes":     hashes,
		"warnings":        stringList(rendered.Warnings),
		"conflicts":       stringList(rendered.Conflicts),
		"would_overwrite": len(rendered.Conflicts),
	}, nil
}

type customExportRequest struct {
	ExportID      string
	Spec          customexport.CustomExportSpec
	Datasets      customexport.CustomExportDatasets
	Definition    map[string]any
	TemplateBytes []byte
}

func (r customExportRequest) destination(args map[string]any) customexport.DestinationConfig {
	if raw, ok := args["destination"]; ok && raw != nil {
		if destination, err := decodeDestination(raw); err == nil {
			return destination
		}
	}
	if r.Definition != nil {
		if raw, ok := r.Definition["destination"]; ok && raw != nil {
			if destination, err := decodeDestination(raw); err == nil {
				return destination
			}
		}
	}
	return customexport.DestinationConfig{}
}

func (s *Service) resolveCustomExport(ctx context.Context, args map[string]any, person string) (customExportRequest, error) {
	request := customExportRequest{ExportID: values.Str2(args["export_id"])}
	if request.ExportID != "" {
		item, err := s.loadDefinition(ctx, person, request.ExportID)
		if err != nil {
			return request, err
		}
		request.Definition = item
		if raw, ok := item["spec"]; ok && raw != nil {
			spec, err := decodeSpec(raw)
			if err != nil {
				return request, apperr.Internal("stored spec is invalid")
			}
			request.Spec = spec
		}
		request.Datasets = decodeDatasets(item["datasets"])
	}
	if raw, present := args["spec"]; present && raw != nil {
		spec, err := decodeSpec(raw)
		if err != nil {
			return request, apperr.Validation("spec must be a valid custom export spec")
		}
		request.Spec = spec
	}
	if raw, present := args["datasets"]; present && raw != nil {
		request.Datasets = decodeDatasets(raw)
	}
	if encoded := values.Str2(args["base64_content"]); encoded != "" {
		data, err := base64.StdEncoding.DecodeString(encoded)
		if err != nil || len(data) == 0 {
			return request, apperr.Validation("base64_content must contain valid, non-empty template bytes")
		}
		if _, err := customexport.InspectTemplate(values.Str2(args["filename"]), data); err != nil {
			return request, apperr.Validation(err.Error())
		}
		request.TemplateBytes = data
	} else if values.Str2(args["filename"]) != "" {
		return request, apperr.Validation("template file bytes are required when filename is provided")
	}
	if format := values.Str2(args["format"]); format != "" {
		request.Spec.Format = format
	}
	if raw, ok := args["replace_existing"]; ok {
		request.Spec.ReplaceExisting = values.Truthy(raw)
	}
	if request.Spec.Version == 0 {
		return request, apperr.Validation("spec or export_id is required")
	}
	if request.Datasets == (customexport.CustomExportDatasets{}) {
		request.Datasets = request.Spec.Datasets
	}
	return request, nil
}

func (s *Service) templateBytes(ctx context.Context, person string, item map[string]any) ([]byte, error) {
	if item == nil {
		return nil, nil
	}
	template, _ := item["template"].(map[string]any)
	if template == nil {
		return nil, nil
	}
	if s.Templates == nil {
		return nil, unavailable("Saved export template storage unavailable")
	}
	filename := values.Str2(template["filename"])
	version := values.Str2(template["version"])
	exportID := values.Str2(item["export_id"])
	if filename == "" || version == "" || exportID == "" {
		return nil, nil
	}
	data, err := s.Templates.GetTemplate(ctx, person, exportID, version, filename)
	if err != nil {
		return nil, apperr.Upstream("saved export template could not be loaded: " + err.Error())
	}
	if len(data) == 0 {
		return nil, apperr.Validation("saved export template is empty")
	}
	return data, nil
}

func (s *Service) customExportSync(ctx context.Context, caller auth.Caller, request customExportRequest, bundle customexport.DatasetBundle, destination customexport.DestinationConfig) (any, error) {
	if destination.SpreadsheetID == "" {
		return nil, apperr.Validation("destination.spreadsheet_id is required for Google Sheets sync")
	}
	if destination.WriteMode == "" {
		destination.WriteMode = "sync_missing_weeks"
	}
	accessToken, err := s.googleAccessToken(ctx, caller.Person)
	if err != nil {
		return nil, err
	}
	spec := request.Spec
	spec.Format = "xlsx"
	videosUploaded := 0
	if destination.SyncVideos || specUsesVideoFields(spec) {
		cfg, err := s.googleOAuth()
		if err != nil {
			return nil, err
		}
		if destination.VideoLinks == nil {
			destination.VideoLinks = make(map[string]customexport.DriveVideoRef)
		}
		if destination.VideoFolderIDs == nil {
			destination.VideoFolderIDs = make(map[string]string)
		}
		folderCache := make(map[string]string)
		for key, value := range destination.VideoFolderIDs {
			folderCache[key] = value
		}
		for _, v := range bundle.Videos {
			if v.S3Key == "" {
				continue
			}
			if _, ok := destination.VideoLinks[v.VideoID]; ok {
				continue
			}
			programName := v.ProgramName
			if programName == "" {
				programName = "Program"
			}
			day := v.Day
			if day == "" {
				day = "Day"
			}
			dayFolderID, dayFolderURL, err := customexport.EnsureVideoFolderHierarchy(ctx, cfg, s.googleHTTP(), accessToken, destination.DriveBaseFolderID, programName, v.Week, day, folderCache)
			if err != nil {
				return nil, apperr.Upstream(fmt.Sprintf("ensure video folder hierarchy: %v", err))
			}
			key := fmt.Sprintf("%s/%s/Week %d/%s", destination.DriveBaseFolderID, programName, v.Week, day)
			destination.VideoFolderIDs[key] = dayFolderID
			folderCache[key] = dayFolderID
			if s.Videos != nil {
				data, contentType, err := s.Videos.GetVideo(ctx, v.S3Key)
				if err != nil {
					return nil, apperr.Upstream(fmt.Sprintf("get video %s: %v", v.VideoID, err))
				}
				if contentType == "" {
					contentType = "video/mp4"
				}
				ref, err := customexport.UploadDriveVideo(ctx, cfg, s.googleHTTP(), accessToken, dayFolderID, v.Filename, contentType, data)
				if err != nil {
					return nil, apperr.Upstream(fmt.Sprintf("upload video %s: %v", v.VideoID, err))
				}
				ref.FolderID = dayFolderID
				ref.FolderURL = dayFolderURL
				destination.VideoLinks[v.VideoID] = ref
				videosUploaded++
			}
		}
		ApplyVideoLinks(&bundle, destination)
	}
	templateBytes, err := s.templateBytes(ctx, caller.Person, request.Definition)
	if err != nil {
		return nil, err
	}
	if len(request.TemplateBytes) > 0 {
		templateBytes = request.TemplateBytes
	}
	rendered, err := customexport.Render(spec, bundle, templateBytes)
	if err != nil {
		return nil, apperr.Internal(err.Error())
	}
	rowsByWeek := customExportWeekRows(spec, rendered)
	cfg, err := s.googleOAuth()
	if err != nil {
		return nil, err
	}
	result, err := customexport.SyncSpreadsheet(ctx, cfg, s.googleHTTP(), accessToken, destination, spec, rowsByWeek, destination.WeekHashes)
	if err != nil {
		return nil, apperr.Upstream(err.Error())
	}
	hashes := destination.WeekHashes
	if hashes == nil {
		hashes = map[string]string{}
	}
	for week, hash := range customexport.WeekContentHashes(rowsByWeek) {
		hashes[week] = hash
	}
	now := s.Now().UTC().Format(time.RFC3339Nano)
	destination.WeekHashes = hashes
	destination.LastSyncedAt = now
	if request.Definition != nil {
		item := values.CopyMap(request.Definition)
		destinationMap, encodeErr := encodeDestination(destination)
		if encodeErr != nil {
			return nil, apperr.Internal(encodeErr.Error())
		}
		item["destination"] = destinationMap
		item["updated_at"] = now
		if s.Store == nil {
			return nil, unavailable("Definition storage unavailable")
		}
		if previous := values.Str2(request.Definition["updated_at"]); previous == "" {
			err = s.Store.Put(ctx, item)
		} else {
			err = s.Store.PutConditional(ctx, item, "updated_at = :previous", map[string]types.AttributeValue{":previous": &types.AttributeValueMemberS{Value: previous}})
		}
		if err != nil {
			return nil, &apperr.Error{Status: http.StatusConflict, Code: "conflict", Message: "Custom export changed during sync"}
		}
	}
	resultMap := map[string]any{
		"mode":            "google_sheets",
		"spreadsheet":     result.Spreadsheet,
		"sheets_added":    stringList(result.SheetsAdded),
		"weeks_synced":    stringList(result.WeeksSynced),
		"weeks_skipped":   stringList(result.WeeksSkipped),
		"requests_sent":   result.RequestsSent,
		"week_hashes":     hashes,
		"last_synced_at":  now,
		"videos_uploaded": videosUploaded,
	}
	return resultMap, nil
}

func bumpVersion(current string) string {
	var number int
	if _, err := fmt.Sscanf(current, "%d", &number); err != nil {
		return "1"
	}
	return fmt.Sprintf("%d", number+1)
}

func inspectUpload(args map[string]any) (*customexport.TemplateInspection, error) {
	content := values.Str2(args["base64_content"])
	if content == "" {
		if values.Str2(args["filename"]) != "" || values.Truthy(args["template_expected"]) {
			return nil, apperr.Validation("template file bytes are required when filename is provided")
		}
		return nil, nil
	}
	data, err := base64.StdEncoding.DecodeString(content)
	if err != nil {
		return nil, apperr.Validation("base64_content must be valid base64")
	}
	if len(data) == 0 {
		return nil, apperr.Validation("uploaded template is empty")
	}
	inspection, err := customexport.InspectTemplate(values.Str2(args["filename"]), data)
	if err != nil {
		return nil, apperr.Validation(err.Error())
	}
	return inspection, nil
}

func shareJSON(value any) ([]byte, error) {
	if text, ok := value.(string); ok {
		trimmed := strings.TrimSpace(text)
		if trimmed == "" {
			return []byte("null"), nil
		}
		if !json.Valid([]byte(trimmed)) {
			return nil, errors.New("invalid json")
		}
		return []byte(trimmed), nil
	}
	return json.Marshal(value)
}

func decodeSpec(value any) (customexport.CustomExportSpec, error) {
	var spec customexport.CustomExportSpec
	raw, err := shareJSON(value)
	if err != nil {
		return spec, err
	}
	if err := json.Unmarshal(raw, &spec); err != nil {
		return spec, err
	}
	return spec, nil
}

func encodeSpec(spec customexport.CustomExportSpec) (map[string]any, error) {
	raw, err := json.Marshal(spec)
	if err != nil {
		return nil, err
	}
	out := map[string]any{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func decodeDatasets(value any) customexport.CustomExportDatasets {
	var datasets customexport.CustomExportDatasets
	raw, err := shareJSON(value)
	if err != nil {
		return datasets
	}
	_ = json.Unmarshal(raw, &datasets)
	return datasets
}

func datasetMap(datasets customexport.CustomExportDatasets) map[string]any {
	return map[string]any{
		"sessions":    datasets.Sessions,
		"biometrics":  datasets.Biometrics,
		"supplements": datasets.Supplements,
		"logs":        datasets.Logs,
		"block_notes": datasets.BlockNotes,
		"diet_notes":  datasets.DietNotes,
		"weight_log":  datasets.WeightLog,
	}
}

func decodeDestination(value any) (customexport.DestinationConfig, error) {
	var destination customexport.DestinationConfig
	raw, err := shareJSON(value)
	if err != nil {
		return destination, err
	}
	if err := json.Unmarshal(raw, &destination); err != nil {
		return destination, err
	}
	return destination, nil
}

func encodeDestination(destination customexport.DestinationConfig) (map[string]any, error) {
	raw, err := json.Marshal(destination)
	if err != nil {
		return nil, err
	}
	out := map[string]any{}
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	return out, nil
}

func customExportWeekRows(spec customexport.CustomExportSpec, rendered *customexport.RenderedExport) map[string][][]any {
	rows := map[string][][]any{}
	for week := range rendered.WeekHashes {
		sheet := rendered.Sheets[customExportSheetName(spec, week)]
		converted := make([][]any, len(sheet))
		for index, row := range sheet {
			cells := make([]any, len(row))
			for position, cell := range row {
				cells[position] = cell
			}
			converted[index] = cells
		}
		rows[week] = converted
	}
	return rows
}

func customExportSheetName(spec customexport.CustomExportSpec, week string) string {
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
	if len(spec.Mappings) > 0 {
		return spec.Mappings[0].SheetTarget
	}
	return "Export"
}
