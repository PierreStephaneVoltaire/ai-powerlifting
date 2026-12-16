package customexport

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"time"
)

type DesignerClient struct {
	BaseURL    string
	APIKey     string
	Model      string
	HTTPClient *http.Client
}

func (c *DesignerClient) model() string {
	if c.Model == "" {
		return "pl-export-designer"
	}
	return c.Model
}

func (c *DesignerClient) client() *http.Client {
	if c.HTTPClient != nil {
		return c.HTTPClient
	}
	return &http.Client{Timeout: 60 * time.Second}
}

type DesignerRequest struct {
	Inspection      *TemplateInspection `json:"inspection,omitempty"`
	Instructions    string              `json:"instructions,omitempty"`
	Datasets        CustomExportDatasets `json:"datasets,omitempty"`
	ExistingSpec    *CustomExportSpec   `json:"existing_spec,omitempty"`
	RemoteHeaders   []string            `json:"remote_headers,omitempty"`
	RemoteFormulas  []string            `json:"remote_formulas,omitempty"`
}

type DecisionVerdict struct {
	Valid      bool               `json:"valid"`
	Confidence string             `json:"confidence"`
	Blockers   []string           `json:"blockers"`
	Warnings   []string           `json:"warnings"`
	Spec       *CustomExportSpec  `json:"spec,omitempty"`
}

type reportExportDecisionParams struct {
	Valid      bool              `json:"valid"`
	Confidence string            `json:"confidence"`
	Blockers   []string          `json:"blockers"`
	Warnings   []string          `json:"warnings"`
	Spec       *CustomExportSpec `json:"spec,omitempty"`
}
func (c *DesignerClient) ValidateAndCompile(ctx context.Context, req DesignerRequest) (*DecisionVerdict, error) {
	verdict, err := c.callDesigner(ctx, req, false)
	if err != nil {
		return nil, err
	}
	if verdict.Valid && verdict.Spec != nil {
		if err := ValidateSpec(*verdict.Spec); err != nil {
			verdict.Valid = false
			verdict.Blockers = append(verdict.Blockers, err.Error())
		}
		if req.Inspection != nil {
			overlaps := checkFormulaOverlap(*verdict.Spec, *req.Inspection)
			if len(overlaps) > 0 {
				verdict.Valid = false
				verdict.Blockers = append(verdict.Blockers, overlaps...)
			}
		}
	}
	return verdict, nil
}

func (c *DesignerClient) ReconcileDrift(ctx context.Context, spec *CustomExportSpec, remoteHeaders, remoteFormulas []string) (*DecisionVerdict, error) {
	req := DesignerRequest{
		ExistingSpec:   spec,
		RemoteHeaders:  remoteHeaders,
		RemoteFormulas: remoteFormulas,
	}
	return c.callDesigner(ctx, req, true)
}

func (c *DesignerClient) callDesigner(ctx context.Context, req DesignerRequest, isDrift bool) (*DecisionVerdict, error) {
	messages := []map[string]any{
		map[string]any{"role": "system", "content": designerSystemPrompt(isDrift)},
		map[string]any{"role": "user", "content": designerUserPrompt(req, isDrift)},
	}

	tool := map[string]any{
		"type": "function",
		"function": map[string]any{
			"name":        "report_export_decision",
			"description": "Report the validation decision and compiled spec for a custom export template",
			"parameters": map[string]any{
				"type": "object",
				"properties": map[string]any{
					"valid":      map[string]any{"type": "boolean"},
					"confidence": map[string]any{"type": "string", "enum": []string{"high", "medium", "low"}},
					"blockers":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"warnings":   map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
					"spec":       map[string]any{"type": []string{"object", "null"}},
				},
				"required": []string{"valid", "confidence", "blockers", "warnings"},
			},
		},
	}

	payload := map[string]any{
		"model":       c.model(),
		"messages":    messages,
		"tools":       []any{tool},
		"tool_choice": map[string]any{"type": "function", "function": map[string]any{"name": "report_export_decision"}},
		"cache":       map[string]bool{"no-cache": true, "no-store": true},
	}

	body, err := json.Marshal(payload)
	if err != nil {
		return nil, fmt.Errorf("marshal request: %w", err)
	}

	httpReq, err := http.NewRequestWithContext(ctx, "POST", c.BaseURL+"/v1/chat/completions", bytes.NewReader(body))
	if err != nil {
		return nil, fmt.Errorf("create request: %w", err)
	}
	httpReq.Header.Set("Content-Type", "application/json")
	httpReq.Header.Set("Authorization", "Bearer "+c.APIKey)

	resp, err := c.client().Do(httpReq)
	if err != nil {
		return nil, fmt.Errorf("http request: %w", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		var errResp map[string]any
		json.NewDecoder(resp.Body).Decode(&errResp)
		return nil, fmt.Errorf("designer API error: %d %v", resp.StatusCode, errResp)
	}

	var result map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&result); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}

	choices, ok := result["choices"].([]any)
	if !ok || len(choices) == 0 {
		return nil, fmt.Errorf("no choices in response")
	}
	choice := choices[0].(map[string]any)
	msg := choice["message"].(map[string]any)
	toolCalls, ok := msg["tool_calls"].([]any)
	if !ok || len(toolCalls) == 0 {
		return nil, fmt.Errorf("no tool calls in response")
	}
	funcArgs := toolCalls[0].(map[string]any)["function"].(map[string]any)["arguments"].(string)

	var params reportExportDecisionParams
	if err := json.Unmarshal([]byte(funcArgs), &params); err != nil {
		return nil, fmt.Errorf("unmarshal tool args: %w", err)
	}

	return &DecisionVerdict{
		Valid:      params.Valid,
		Confidence: params.Confidence,
		Blockers:   params.Blockers,
		Warnings:   params.Warnings,
		Spec:       params.Spec,
	}, nil
	}

func designerSystemPrompt(isDrift bool) string {
	if isDrift {
		return `You are a custom export drift reconciliation assistant. Given an existing CustomExportSpec and the current remote Google Sheet headers and formulas, determine if the spec can still be applied or if modifications are needed. Return a verdict with valid=true if the spec is compatible, or valid=false with blockers if layout drift prevents safe application.`
	}
	return `You are a custom export template designer. Given a template inspection (sheets, headers, formulas, merged cells) and natural language instructions, determine if the template can safely receive NoLift training data and compile a valid CustomExportSpec. The spec must use only enabled datasets and fields from the field catalog. Protected ranges (formula cells) must never be overwritten. Return a verdict via the report_export_decision tool.`
}

func designerUserPrompt(req DesignerRequest, isDrift bool) string {
	var buf bytes.Buffer
	if isDrift {
		buf.WriteString("Existing CustomExportSpec:\n")
		specJSON, _ := json.MarshalIndent(req.ExistingSpec, "", "  ")
		buf.WriteString(string(specJSON))
		buf.WriteString("\n\nRemote sheet headers:\n")
		for _, h := range req.RemoteHeaders {
			buf.WriteString("- " + h + "\n")
		}
		buf.WriteString("\nRemote formula cells:\n")
		for _, f := range req.RemoteFormulas {
			buf.WriteString("- " + f + "\n")
		}
		buf.WriteString("\nDetermine if the spec is still compatible. If headers drifted, suggest adjusted column mappings. If formula cells changed, update protected ranges.")
	} else {
		buf.WriteString("Template inspection:\n")
		inspectJSON, _ := json.MarshalIndent(req.Inspection, "", "  ")
		buf.WriteString(string(inspectJSON))
		buf.WriteString("\n\nInstructions:\n")
		buf.WriteString(req.Instructions)
		buf.WriteString("\n\nEnabled datasets:\n")
		datasetsJSON, _ := json.Marshal(req.Datasets)
		buf.WriteString(string(datasetsJSON))
		buf.WriteString("\n\nAvailable fields per dataset:\n")
		catalog := FieldCatalog()
		catalogJSON, _ := json.MarshalIndent(catalog, "", "  ")
		buf.WriteString(string(catalogJSON))
		buf.WriteString("\n\nValid layout modes: one_sheet_per_week, single_sheet\nValid granularities: exercise, set, session\nValid group_by: day_of_week, session_date, flat\nValid overflow_policy: truncate_with_warning, append_below, error")
	}
	return buf.String()
}

func checkFormulaOverlap(spec CustomExportSpec, inspection TemplateInspection) []string {
	formulaCells := make(map[string]map[string]bool)
	for _, sheet := range inspection.Sheets {
		cells := make(map[string]bool)
		for _, fc := range sheet.FormulaCells {
			cells[fc] = true
		}
		formulaCells[sheet.Name] = cells
	}

	var blockers []string
	for _, mapping := range spec.Mappings {
		sheetTarget := mapping.SheetTarget
		if mapping.Granularity == "exercise" || mapping.Granularity == "set" {
			if mapping.GroupBy == "flat" {
				start := mapping.StartRow
				end := start + mapping.MaxRows - 1
				for _, col := range mapping.Columns {
					for r := start; r <= end; r++ {
						cell := col.Col + fmt.Sprint(r)
						if formulaCells[sheetTarget][cell] {
							blockers = append(blockers, fmt.Sprintf("mapping targets formula cell %s!%s", sheetTarget, cell))
						}
					}
				}
			} else {
				for _, block := range mapping.Blocks {
					start := block.StartRow
					end := start + block.MaxRows - 1
					for _, col := range mapping.Columns {
						for r := start; r <= end; r++ {
							cell := col.Col + fmt.Sprint(r)
							if formulaCells[sheetTarget][cell] {
								blockers = append(blockers, fmt.Sprintf("mapping targets formula cell %s!%s", sheetTarget, cell))
							}
						}
					}
				}
			}
		}
	}
	return blockers
}
