package acp

import "encoding/json"

// ProtocolVersion is the ACP version this client speaks.
const ProtocolVersion = 1

type Implementation struct {
	Name    string `json:"name"`
	Title   string `json:"title,omitempty"`
	Version string `json:"version,omitempty"`
}

type FSCapabilities struct {
	ReadTextFile  bool `json:"readTextFile"`
	WriteTextFile bool `json:"writeTextFile"`
}

type ClientCapabilities struct {
	FS       FSCapabilities `json:"fs"`
	Terminal bool           `json:"terminal"`
}

type InitializeRequest struct {
	ProtocolVersion    int                `json:"protocolVersion"`
	ClientCapabilities ClientCapabilities `json:"clientCapabilities"`
	ClientInfo         *Implementation    `json:"clientInfo,omitempty"`
}

type AuthMethod struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
}

type InitializeResponse struct {
	ProtocolVersion   int             `json:"protocolVersion"`
	AgentCapabilities json.RawMessage `json:"agentCapabilities,omitempty"`
	AgentInfo         *Implementation `json:"agentInfo,omitempty"`
	AuthMethods       []AuthMethod    `json:"authMethods,omitempty"`
}

// SupportsSystemPrompt reports sessionCapabilities.systemPrompt.
func (r InitializeResponse) SupportsSystemPrompt() bool {
	var caps struct {
		SessionCapabilities map[string]json.RawMessage `json:"sessionCapabilities"`
		PromptCapabilities  struct {
			Image bool `json:"image"`
		} `json:"promptCapabilities"`
	}
	if json.Unmarshal(r.AgentCapabilities, &caps) != nil {
		return false
	}
	v, ok := caps.SessionCapabilities["systemPrompt"]
	return ok && string(v) != "null" && string(v) != "false"
}

// SupportsHTTPMCP reports mcpCapabilities.http.
func (r InitializeResponse) SupportsHTTPMCP() bool {
	var caps struct {
		McpCapabilities struct {
			HTTP bool `json:"http"`
		} `json:"mcpCapabilities"`
	}
	_ = json.Unmarshal(r.AgentCapabilities, &caps)
	return caps.McpCapabilities.HTTP
}

// SupportsImages reports promptCapabilities.image.
func (r InitializeResponse) SupportsImages() bool {
	var caps struct {
		PromptCapabilities struct {
			Image bool `json:"image"`
		} `json:"promptCapabilities"`
	}
	_ = json.Unmarshal(r.AgentCapabilities, &caps)
	return caps.PromptCapabilities.Image
}

type NewSessionRequest struct {
	Cwd          string `json:"cwd"`
	McpServers   []any  `json:"mcpServers"`
	SystemPrompt any    `json:"systemPrompt,omitempty"`
}

type NewSessionResponse struct {
	SessionID     string          `json:"sessionId"`
	Modes         json.RawMessage `json:"modes,omitempty"`
	Models        json.RawMessage `json:"models,omitempty"`
	ConfigOptions json.RawMessage `json:"configOptions,omitempty"`
}

// ModelInfo is a model an agent offers.
type ModelInfo struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
}

// ContentBlock is a prompt content block (text or image).
type ContentBlock struct {
	Type     string `json:"type"`
	Text     string `json:"text,omitempty"`
	Data     string `json:"data,omitempty"`
	MimeType string `json:"mimeType,omitempty"`
}

type PromptRequest struct {
	SessionID string         `json:"sessionId"`
	Prompt    []ContentBlock `json:"prompt"`
}

type PromptResponse struct {
	StopReason string `json:"stopReason"`
}

type SessionNotification struct {
	SessionID string          `json:"sessionId"`
	Update    json.RawMessage `json:"update"`
}

type PermissionOption struct {
	OptionID string `json:"optionId"`
	Name     string `json:"name"`
	Kind     string `json:"kind"`
}

type RequestPermissionRequest struct {
	SessionID string             `json:"sessionId"`
	ToolCall  json.RawMessage    `json:"toolCall"`
	Options   []PermissionOption `json:"options"`
}

type PermissionOutcome struct {
	Outcome  string `json:"outcome"` // "selected" | "cancelled"
	OptionID string `json:"optionId,omitempty"`
}

type RequestPermissionResponse struct {
	Outcome PermissionOutcome `json:"outcome"`
}

type ReadTextFileRequest struct {
	SessionID string `json:"sessionId"`
	Path      string `json:"path"`
	Line      *int   `json:"line,omitempty"`
	Limit     *int   `json:"limit,omitempty"`
}

type ReadTextFileResponse struct {
	Content string `json:"content"`
}

type WriteTextFileRequest struct {
	SessionID string `json:"sessionId"`
	Path      string `json:"path"`
	Content   string `json:"content"`
}
