package serve

import (
	"context"
	"encoding/json"
	"testing"

	"powerlifting/export/internal/auth"
	"powerlifting/export/internal/contract"
	"powerlifting/export/internal/service"
)

func TestMCPToolsExcludeCustomExportDriveOperations(t *testing.T) {
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]bool{}
	for _, raw := range tools(registry) {
		tool, ok := raw.(map[string]any)
		if !ok {
			t.Fatalf("unexpected tool entry %#v", raw)
		}
		names[tool["name"].(string)] = true
	}
	for _, name := range []string{
		"custom_export_run",
		"custom_export_gdrive_status",
		"custom_export_gdrive_auth_url",
		"custom_export_gdrive_callback",
		"custom_export_gdrive_picker_token",
		"custom_export_gdrive_create_sheet",
		"custom_export_gdrive_disconnect",
	} {
		if names[name] {
			t.Errorf("expected %s to be excluded from MCP tools", name)
		}
	}
	for _, name := range []string{
		"custom_export_fields",
		"custom_export_list",
		"custom_export_get",
		"custom_export_validate",
		"custom_export_save",
		"custom_export_delete",
		"custom_export_preview",
	} {
		if !names[name] {
			t.Errorf("expected %s to be listed as an MCP tool", name)
		}
	}
}

func TestMCPDispatchRejectsCustomExportDriveOperations(t *testing.T) {
	registry, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	svc := service.New(registry, nil, nil, nil, nil)
	for _, name := range []string{"custom_export_run", "custom_export_gdrive_status", "custom_export_gdrive_disconnect"} {
		params, err := json.Marshal(map[string]any{"name": name, "arguments": map[string]any{}})
		if err != nil {
			t.Fatal(err)
		}
		reply := callTool(context.Background(), svc, params, auth.Caller{Person: "person", Athlete: "athlete"})
		if reply["isError"] != true {
			t.Errorf("expected %s dispatch to be rejected, got %#v", name, reply)
		}
	}
}
