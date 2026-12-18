package codex

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	relayconstant "github.com/QuantumNous/new-api/relay/constant"
	"github.com/QuantumNous/new-api/relaykit/dto"
	relaytypes "github.com/QuantumNous/new-api/relaykit/types"
	"github.com/gin-gonic/gin"
	"github.com/samber/lo"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestGetRequestURLAlphaSearch(t *testing.T) {
	adaptor := &Adaptor{}
	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelType:    constant.ChannelTypeCodex,
			ChannelBaseUrl: "https://chatgpt.com",
		},
		RelayMode: relayconstant.RelayModeAlphaSearch,
	}

	url, err := adaptor.GetRequestURL(info)
	require.NoError(t, err)
	assert.Equal(t, "https://chatgpt.com/backend-api/codex/alpha/search", url)
}

// The Codex backend rejects these fields, so the adaptor clears them rather
// than forwarding what the client sent. Claude Code clients always attach
// metadata.user_id on /v1/messages, which the Claude → Responses conversion
// forwards verbatim.
func TestConvertOpenAIResponsesRequestDropsUnsupportedFields(t *testing.T) {
	adaptor := &Adaptor{}
	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeCodex},
		RelayMode:   relayconstant.RelayModeResponses,
	}

	converted, err := adaptor.ConvertOpenAIResponsesRequest(nil, info, dto.OpenAIResponsesRequest{
		Model:            "gpt-5-codex",
		Input:            json.RawMessage(`"hello"`),
		MaxOutputTokens:  lo.ToPtr(uint(128)),
		Temperature:      lo.ToPtr(1.0),
		FrequencyPenalty: json.RawMessage(`1.5`),
		PresencePenalty:  json.RawMessage(`1.5`),
		Metadata:         json.RawMessage(`{"user_id":"user_x"}`),
	})
	require.NoError(t, err)

	request, ok := converted.(dto.OpenAIResponsesRequest)
	require.True(t, ok)
	assert.Nil(t, request.MaxOutputTokens)
	assert.Nil(t, request.Temperature)
	assert.Nil(t, request.FrequencyPenalty)
	assert.Nil(t, request.PresencePenalty)
	assert.Nil(t, request.Metadata)
	assert.JSONEq(t, "false", string(request.Store))
	assert.Equal(t, json.RawMessage(`""`), request.Instructions)
	require.NotNil(t, request.Stream)
	assert.True(t, *request.Stream)
}

// The ChatGPT subscription backend rejects non-streaming /responses calls with
// 400 "Stream must be set to true", so the conversion must flip an explicit
// client stream=false to true on the wire.
func TestConvertOpenAIResponsesRequestForcesStreamOnExplicitFalse(t *testing.T) {
	adaptor := &Adaptor{}
	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeCodex},
		RelayMode:   relayconstant.RelayModeResponses,
	}

	converted, err := adaptor.ConvertOpenAIResponsesRequest(nil, info, dto.OpenAIResponsesRequest{
		Model:  "gpt-6.2-sol",
		Input:  json.RawMessage(`"hello"`),
		Stream: lo.ToPtr(false),
	})
	require.NoError(t, err)

	request, ok := converted.(dto.OpenAIResponsesRequest)
	require.True(t, ok)
	require.NotNil(t, request.Stream)
	assert.True(t, *request.Stream)

	wire, err := common.Marshal(request)
	require.NoError(t, err)
	assert.Contains(t, string(wire), `"stream":true`)
}

// Compact requests hit /backend-api/codex/responses/compact, which accepts
// non-streaming bodies; the conversion must leave the client's stream
// setting (and the rest of the request) untouched.
func TestConvertOpenAIResponsesRequestCompactKeepsStream(t *testing.T) {
	adaptor := &Adaptor{}
	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{ChannelType: constant.ChannelTypeCodex},
		RelayMode:   relayconstant.RelayModeResponsesCompact,
	}

	converted, err := adaptor.ConvertOpenAIResponsesRequest(nil, info, dto.OpenAIResponsesRequest{
		Model:            "gpt-6.2-sol",
		Input:            json.RawMessage(`"summarize"`),
		Stream:           lo.ToPtr(false),
		MaxOutputTokens:  lo.ToPtr(uint(128)),
		FrequencyPenalty: json.RawMessage(`1.5`),
		Metadata:         json.RawMessage(`{"user_id":"user_x"}`),
	})
	require.NoError(t, err)

	request, ok := converted.(dto.OpenAIResponsesRequest)
	require.True(t, ok)
	require.NotNil(t, request.Stream)
	assert.False(t, *request.Stream)
	assert.NotNil(t, request.MaxOutputTokens)
	assert.NotNil(t, request.FrequencyPenalty)
	assert.NotNil(t, request.Metadata)
}

// Non-compact /responses calls always stream upstream, so Accept must ask for
// SSE even when the client is non-streaming (the relay buffers the stream
// back); compact keeps the client-driven behavior.
func TestSetupRequestHeaderAcceptHeader(t *testing.T) {
	adaptor := &Adaptor{}
	tests := []struct {
		name      string
		relayMode int
		isStream  bool
		want      string
	}{
		{name: "responses non-stream client asks SSE", relayMode: relayconstant.RelayModeResponses, isStream: false, want: "text/event-stream"},
		{name: "responses stream client asks SSE", relayMode: relayconstant.RelayModeResponses, isStream: true, want: "text/event-stream"},
		{name: "compact non-stream client keeps json", relayMode: relayconstant.RelayModeResponsesCompact, isStream: false, want: "application/json"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			gin.SetMode(gin.TestMode)
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			c.Request = httptest.NewRequest(http.MethodPost, "/v1/messages", nil)
			info := &relaycommon.RelayInfo{
				ChannelMeta: &relaycommon.ChannelMeta{
					ChannelType: constant.ChannelTypeCodex,
					ApiKey:      `{"access_token":"at","account_id":"acct"}`,
				},
				RelayMode: tt.relayMode,
				IsStream:  tt.isStream,
			}
			header := &http.Header{}

			require.NoError(t, adaptor.SetupRequestHeader(c, header, info))
			assert.Equal(t, tt.want, header.Get("Accept"))
			assert.Equal(t, "application/json", header.Get("Content-Type"))
		})
	}
}

// A 200 from the Codex backend is always SSE (stream is forced on in the
// conversion), so DoResponse must aggregate the stream into a single
// Responses JSON object for non-streaming native /v1/responses clients
// instead of parsing the body as JSON.
func TestDoResponseBuffersSSEForNonStreamClient(t *testing.T) {
	gin.SetMode(gin.TestMode)
	recorder := httptest.NewRecorder()
	c, _ := gin.CreateTestContext(recorder)
	c.Request = httptest.NewRequest(http.MethodPost, "/v1/responses", nil)

	sseBody := "event: response.created\n" +
		`data: {"type":"response.created","response":{"id":"resp_1","object":"response","status":"in_progress","model":"gpt-6.2-sol"}}` + "\n\n" +
		"event: response.completed\n" +
		`data: {"type":"response.completed","response":{"id":"resp_1","object":"response","status":"completed","model":"gpt-6.2-sol","output":[{"type":"message","id":"msg_1","role":"assistant","content":[{"type":"output_text","text":"ok"}]}],"usage":{"input_tokens":3,"output_tokens":2,"total_tokens":5}}}` + "\n\n"
	resp := &http.Response{
		StatusCode: http.StatusOK,
		Header:     http.Header{"Content-Type": {"text/plain; charset=utf-8"}},
		Body:       io.NopCloser(strings.NewReader(sseBody)),
	}
	info := &relaycommon.RelayInfo{
		ChannelMeta: &relaycommon.ChannelMeta{
			ChannelType:       constant.ChannelTypeCodex,
			UpstreamModelName: "gpt-6.2-sol",
		},
		RelayMode:   relayconstant.RelayModeResponses,
		RelayFormat: relaytypes.RelayFormatOpenAIResponses,
	}

	usage, apiErr := (&Adaptor{}).DoResponse(c, resp, info)
	require.Nil(t, apiErr)
	require.NotNil(t, usage)
	assert.Equal(t, 5, usage.(*dto.Usage).TotalTokens)

	body := recorder.Body.String()
	assert.NotContains(t, body, "data:", "non-streaming client must receive aggregated JSON, not SSE")
	assert.Equal(t, "application/json", recorder.Header().Get("Content-Type"), "the aggregated JSON must not inherit the upstream SSE Content-Type")
	var response dto.OpenAIResponsesResponse
	require.NoError(t, common.Unmarshal([]byte(body), &response))
	assert.True(t, strings.HasPrefix(response.ID, "chatcmpl-"), "the buffered path hands out the gateway's response ID scheme, like every other via-responses path")
	require.Len(t, response.Output, 1)
	require.NotEmpty(t, response.Output[0].Content)
	assert.Equal(t, "ok", response.Output[0].Content[0].Text)
}
