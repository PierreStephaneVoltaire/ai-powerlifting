package prompts

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"
)

const (
	DefaultBaseURL = "http://litellm.powerlifting.svc.cluster.local:4000"
	APIKeyEnv      = "LITELLM_API_KEY"
	baseURLEnv     = "LITELLM_BASE_URL"
	requestPath    = "/v1/chat/completions"
	maxBodyBytes   = 8 << 20
	defaultTimeout = 120 * time.Second
)

type ToolFunction struct {
	Name        string          `json:"name"`
	Description string          `json:"description,omitempty"`
	Parameters  json.RawMessage `json:"parameters,omitempty"`
}

type ToolDef struct {
	Type     string       `json:"type"`
	Function ToolFunction `json:"function"`
}

type Request struct {
	PromptID  string         `json:"prompt_id"`
	Variables map[string]any `json:"prompt_variables,omitempty"`
	Tools     []ToolDef      `json:"tools,omitempty"`
	Model     string         `json:"model,omitempty"`
	MaxTokens int            `json:"max_tokens,omitempty"`
	User      string         `json:"user,omitempty"`
	Cache     map[string]any `json:"cache,omitempty"`
}

type ToolCall struct {
	ID       string `json:"id"`
	Function struct {
		Name      string `json:"name"`
		Arguments string `json:"arguments"`
	} `json:"function"`
}

type Response struct {
	Content      string     `json:"content"`
	ToolCalls    []ToolCall `json:"tool_calls"`
	FinishReason string     `json:"finish_reason"`
}

type Config struct {
	BaseURL string
	APIKey  string
	Model   string
	HTTP    *http.Client
}

type Client struct {
	baseURL string
	apiKey  string
	model   string
	http    *http.Client
}

func FromEnv(model string) Client {
	return New(Config{BaseURL: os.Getenv(baseURLEnv), APIKey: os.Getenv(APIKeyEnv), Model: model})
}

func New(config Config) Client {
	baseURL := strings.TrimRight(config.BaseURL, "/")
	if baseURL == "" {
		baseURL = DefaultBaseURL
	}
	if config.APIKey == "" {
		config.APIKey = os.Getenv(APIKeyEnv)
	}
	httpClient := config.HTTP
	if httpClient == nil {
		httpClient = &http.Client{Timeout: defaultTimeout}
	}
	return Client{baseURL: baseURL, apiKey: config.APIKey, model: config.Model, http: httpClient}
}

func (c Client) Model() string {
	return c.model
}

func (c Client) Complete(ctx context.Context, request Request) (Response, error) {
	if strings.TrimSpace(request.PromptID) == "" {
		return Response{}, fmt.Errorf("prompt_id is required")
	}
	if request.Model == "" {
		request.Model = c.model
	}
	if request.Model == "" {
		return Response{}, fmt.Errorf("model is required")
	}

	body, err := json.Marshal(request)
	if err != nil {
		return Response{}, err
	}
	httpRequest, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+requestPath, bytes.NewReader(body))
	if err != nil {
		return Response{}, err
	}
	httpRequest.Header.Set("Content-Type", "application/json")
	httpRequest.Header.Set("Authorization", "Bearer "+c.apiKey)

	httpResponse, err := c.http.Do(httpRequest)
	if err != nil {
		return Response{}, err
	}
	defer httpResponse.Body.Close()

	decoded, err := io.ReadAll(io.LimitReader(httpResponse.Body, maxBodyBytes))
	if err != nil {
		return Response{}, err
	}
	if httpResponse.StatusCode < 200 || httpResponse.StatusCode > 299 {
		return Response{}, fmt.Errorf("litellm %d: %s", httpResponse.StatusCode, strings.TrimSpace(string(decoded)))
	}

	var payload struct {
		Choices []struct {
			Message struct {
				Content   string     `json:"content"`
				ToolCalls []ToolCall `json:"tool_calls"`
			} `json:"message"`
			FinishReason string `json:"finish_reason"`
		} `json:"choices"`
	}
	if err := json.Unmarshal(decoded, &payload); err != nil {
		return Response{}, err
	}
	if len(payload.Choices) == 0 {
		return Response{}, fmt.Errorf("litellm returned no choices")
	}

	choice := payload.Choices[0]
	return Response{Content: choice.Message.Content, ToolCalls: choice.Message.ToolCalls, FinishReason: choice.FinishReason}, nil
}
