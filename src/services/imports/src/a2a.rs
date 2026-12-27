use chrono::Utc;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::time::{Duration, Instant};
use uuid::Uuid;

const DEFAULT_TIMEOUT_SECS: u64 = 30;
const DEFAULT_POLL_MS: u64 = 250;
const DEFAULT_BUDGET_SECS: u64 = 60;
const HMAC_BLOCK_SIZE: usize = 64;

pub struct A2A {
    client: reqwest::Client,
    url: String,
    bot_id: String,
    webhook_secret: String,
    api_key: String,
    agent_id: String,
    poll: Duration,
    budget: Duration,
}

pub struct Caller<'a> {
    pub domain: &'a str,
    pub operation: &'a str,
    pub person: &'a str,
    pub athlete: &'a str,
}

pub struct Outcome {
    pub state: String,
    pub text: String,
    pub task_id: String,
}

fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut padded = [0u8; HMAC_BLOCK_SIZE];
    if key.len() > HMAC_BLOCK_SIZE {
        let hashed = Sha256::digest(key);
        padded[..32].copy_from_slice(&hashed);
    } else {
        padded[..key.len()].copy_from_slice(key);
    }
    let mut inner_pad = [0x36u8; HMAC_BLOCK_SIZE];
    let mut outer_pad = [0x5cu8; HMAC_BLOCK_SIZE];
    for i in 0..HMAC_BLOCK_SIZE {
        inner_pad[i] ^= padded[i];
        outer_pad[i] ^= padded[i];
    }
    let mut inner = Sha256::new();
    inner.update(inner_pad);
    inner.update(message);
    let inner_hash = inner.finalize();

    let mut outer = Sha256::new();
    outer.update(outer_pad);
    outer.update(inner_hash);
    outer.finalize().into()
}

fn hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

pub fn sign_webhook(raw_body: &str, secret: &str, timestamp_secs: i64) -> (String, String) {
    let timestamp = timestamp_secs.to_string();
    let signed_payload = format!("{timestamp}.{raw_body}");
    let digest = hmac_sha256(secret.as_bytes(), signed_payload.as_bytes());
    (format!("v1={}", hex_lower(&digest)), timestamp)
}

fn encode_path_segment(value: &str) -> String {
    let mut encoded = String::with_capacity(value.len());
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            encoded.push(byte as char);
        } else {
            encoded.push('%');
            const HEX: &[u8; 16] = b"0123456789ABCDEF";
            encoded.push(HEX[(byte >> 4) as usize] as char);
            encoded.push(HEX[(byte & 0x0f) as usize] as char);
        }
    }
    encoded
}

fn non_empty_str(value: Option<&Value>) -> Option<String> {
    value
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_owned)
}

fn text_from_value(value: Option<&Value>) -> String {
    let Some(value) = value else {
        return String::new();
    };
    if let Some(s) = value.as_str() {
        return s.to_owned();
    }
    if let Some(parts) = value.as_array() {
        let mut out = Vec::new();
        for part in parts {
            if let Some(s) = part.as_str() {
                if !s.is_empty() {
                    out.push(s.to_owned());
                }
            } else if let Some(s) = part.get("text").and_then(Value::as_str) {
                if !s.is_empty() {
                    out.push(s.to_owned());
                }
            }
        }
        return out.join("\n");
    }
    String::new()
}

fn extract_topic_id(body: &Value) -> Option<String> {
    let nested = body.get("data").filter(|v| v.is_object());
    let topic = body.get("topic").filter(|v| v.is_object());
    non_empty_str(body.get("topicId"))
        .or_else(|| non_empty_str(body.get("topic_id")))
        .or_else(|| non_empty_str(body.get("id")))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("topicId"))))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("topic_id"))))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("id"))))
        .or_else(|| topic.and_then(|t| non_empty_str(t.get("id"))))
}

fn extract_error(body: &Value) -> Option<String> {
    let raw = body
        .get("error")
        .or_else(|| body.pointer("/data/error"))
        .or_else(|| body.pointer("/result/error"));
    match raw {
        Some(Value::String(s)) if !s.trim().is_empty() => Some(format!("Agent error: {}", s.trim())),
        Some(Value::Object(map)) => map
            .get("message")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| format!("Agent error: {s}")),
        _ => None,
    }
}

fn normalize_status(raw: Option<&str>) -> Option<&'static str> {
    match raw.map(str::trim).map(str::to_ascii_lowercase).as_deref() {
        Some("completed" | "succeeded" | "done" | "ok") => Some("completed"),
        Some("failed" | "error" | "errored") => Some("failed"),
        Some("canceled" | "cancelled" | "aborted") => Some("canceled"),
        Some("queued" | "starting" | "running" | "working") => Some("working"),
        _ => None,
    }
}

fn extract_reply_text(body: &Value) -> String {
    let candidates = [
        body.get("reply"),
        body.get("content"),
        body.get("text"),
        body.pointer("/result/reply"),
        body.pointer("/result/content"),
        body.pointer("/result/text"),
        body.pointer("/data/reply"),
        body.pointer("/data/content"),
        body.pointer("/data/text"),
    ];
    for candidate in candidates {
        let text = text_from_value(candidate);
        if !text.is_empty() {
            return text;
        }
    }
    String::new()
}

fn extract_messages(body: &Value) -> Vec<&Value> {
    if let Some(arr) = body.as_array() {
        return arr.iter().collect();
    }
    let candidates = [
        body.get("messages"),
        body.get("items"),
        body.pointer("/data/messages"),
        body.pointer("/data/items"),
        body.get("data"),
    ];
    for candidate in candidates {
        if let Some(arr) = candidate.and_then(Value::as_array) {
            return arr.iter().collect();
        }
    }
    Vec::new()
}

impl A2A {
    pub fn new(
        url: String,
        bot_id: String,
        webhook_secret: String,
        api_key: String,
        agent_id: String,
    ) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(DEFAULT_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            client,
            url: url.trim().trim_end_matches('/').to_owned(),
            bot_id: bot_id.trim().to_owned(),
            webhook_secret: webhook_secret.trim().to_owned(),
            api_key: api_key.trim().to_owned(),
            agent_id: agent_id.trim().to_owned(),
            poll: Duration::from_millis(DEFAULT_POLL_MS),
            budget: Duration::from_secs(DEFAULT_BUDGET_SECS),
        }
    }

    pub fn from_env(url: String) -> Self {
        Self::new(
            url,
            std::env::var("LOBEHUB_BOT_ID").unwrap_or_default(),
            std::env::var("LOBEHUB_WEBHOOK_SECRET").unwrap_or_default(),
            std::env::var("LOBEHUB_API_KEY").unwrap_or_default(),
            std::env::var("LOBEHUB_AGENT_ID").unwrap_or_default(),
        )
    }

    pub fn with_timing(mut self, poll: Duration, budget: Duration) -> Self {
        self.poll = poll;
        self.budget = budget;
        self
    }

    fn endpoint(&self) -> String {
        format!(
            "{}/api/agent/webhooks/custom/{}",
            self.url,
            encode_path_segment(&self.bot_id)
        )
    }

    fn payload(
        &self,
        caller: &Caller<'_>,
        conversation_id: &str,
        topic_id: &str,
        job_id: &str,
        text: &str,
    ) -> Value {
        json!({
            "event": "message.created",
            "botId": self.bot_id,
            "conversationId": conversation_id,
            "topicId": topic_id,
            "text": text,
            "metadata": {
                "jobId": job_id,
                "conversationId": conversation_id,
                "topicId": topic_id,
                "athlete": caller.athlete,
                "person": caller.person,
                "scope": caller.domain,
                "kind": "domain",
                "domain": caller.domain,
                "operation": caller.operation,
                "auth": {
                    "mode": "nolift-mcp-oauth",
                    "refresh": true,
                    "person": caller.person,
                    "athlete": caller.athlete,
                },
            },
        })
    }

    async fn ensure_topic(&self, caller: &Caller<'_>, conversation_id: &str) -> Result<String, String> {
        if self.api_key.is_empty() {
            return Ok(format!("topic_{conversation_id}"));
        }
        let mut body = json!({
            "title": format!("{}:{}", caller.domain, caller.operation),
            "metadata": {
                "conversationId": conversation_id,
                "athlete": caller.athlete,
                "person": caller.person,
                "scope": caller.domain,
            },
        });
        if !self.agent_id.is_empty() {
            body["agentId"] = json!(self.agent_id);
        }
        let response = self
            .client
            .post(format!("{}/api/v1/topics", self.url))
            .bearer_auth(&self.api_key)
            .json(&body)
            .send()
            .await
            .map_err(|_| "Agent unavailable".to_owned())?;
        if !response.status().is_success() {
            return Err(format!("Failed to create LobeHub topic ({})", response.status().as_u16()));
        }
        let json_body = response
            .json::<Value>()
            .await
            .map_err(|_| "Invalid LobeHub topic response".to_owned())?;
        extract_topic_id(&json_body)
            .ok_or_else(|| "LobeHub topic creation did not return a topic id".to_owned())
    }

    async fn poll_topic(
        &self,
        topic_id: &str,
        job_id: &str,
    ) -> Result<Value, String> {
        let deadline = Instant::now() + self.budget;
        let url = format!(
            "{}/api/v1/topics/{}/messages",
            self.url,
            encode_path_segment(topic_id)
        );
        loop {
            let response = self
                .client
                .get(&url)
                .bearer_auth(&self.api_key)
                .send()
                .await
                .map_err(|_| "Agent unavailable".to_owned())?;
            if !response.status().is_success() {
                return Err("Agent unavailable".to_owned());
            }
            let body = response
                .json::<Value>()
                .await
                .map_err(|_| "Invalid agent response".to_owned())?;
            if let Some(message) = extract_messages(&body).into_iter().rev().find(|msg| {
                msg.get("role")
                    .and_then(Value::as_str)
                    .is_some_and(|role| role.eq_ignore_ascii_case("assistant"))
            }) {
                if let Some(err) = extract_error(message) {
                    return Err(err);
                }
                let status = normalize_status(message.get("status").and_then(Value::as_str));
                if matches!(status, Some("failed" | "canceled")) {
                    return Err(format!("Agent {}", status.unwrap_or("failed")));
                }
                let text = text_from_value(message.get("content"));
                if !text.is_empty() && !matches!(status, Some("working")) {
                    return Ok(json!({
                        "state": status.unwrap_or("completed"),
                        "text": text,
                        "task_id": topic_id,
                        "job_id": job_id,
                    }));
                }
            }
            if Instant::now() >= deadline {
                return Err("Agent did not finish in time".to_owned());
            }
            tokio::time::sleep(self.poll).await;
        }
    }

    pub async fn send(&self, caller: &Caller<'_>, text: &str) -> Result<Value, String> {
        if self.url.is_empty() || self.bot_id.is_empty() || self.webhook_secret.is_empty() {
            return Err("LobeHub Custom Webhook is not configured".to_owned());
        }
        let job_id = Uuid::new_v4().to_string();
        let conversation_id = format!(
            "powerlifting:{}:domain:{}:{}",
            caller.athlete, caller.domain, job_id
        );
        let initial_topic_id = self.ensure_topic(caller, &conversation_id).await?;
        let payload = self.payload(caller, &conversation_id, &initial_topic_id, &job_id, text);
        let raw_body = serde_json::to_string(&payload)
            .map_err(|_| "Failed to serialize webhook payload".to_owned())?;
        let (signature, timestamp) =
            sign_webhook(&raw_body, &self.webhook_secret, Utc::now().timestamp());

        let response = self
            .client
            .post(self.endpoint())
            .header("content-type", "application/json")
            .header("x-lobehub-signature", signature)
            .header("x-lobehub-timestamp", timestamp)
            .body(raw_body)
            .send()
            .await
            .map_err(|_| "Agent unavailable".to_owned())?;
        if !response.status().is_success() {
            return Err(format!(
                "LobeHub webhook rejected request ({})",
                response.status().as_u16()
            ));
        }
        let body = response
            .json::<Value>()
            .await
            .map_err(|_| "Invalid agent response".to_owned())?;
        if let Some(err) = extract_error(&body) {
            return Err(err);
        }
        let topic_id = extract_topic_id(&body).unwrap_or(initial_topic_id);
        let state = normalize_status(body.get("status").and_then(Value::as_str));
        if matches!(state, Some("failed" | "canceled")) {
            return Err(format!("Agent {}", state.unwrap_or("failed")));
        }
        let reply = extract_reply_text(&body);
        if !reply.is_empty() {
            return Ok(json!({
                "state": state.unwrap_or("completed"),
                "text": reply,
                "task_id": topic_id,
                "job_id": job_id,
            }));
        }
        if matches!(state, Some("completed")) || self.api_key.is_empty() {
            return Err("Agent returned no reply".to_owned());
        }
        self.poll_topic(&topic_id, &job_id).await
    }

    pub fn failure() -> Value {
        json!({"status":"failed","error":"Agent unavailable"})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        Json, Router,
        body::Bytes,
        http::HeaderMap,
        routing::{get, post},
    };
    use std::sync::{Arc, Mutex};

    #[test]
    fn signature_matches_rfc4231_and_v1_prefix() {
        let key = vec![0x0bu8; 20];
        let digest = hmac_sha256(&key, b"Hi There");
        assert_eq!(
            hex_lower(&digest),
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
        );
        let (sig, ts) = sign_webhook("{\"hello\":\"world\"}", "whsec_test", 1_700_000_000);
        assert_eq!(ts, "1700000000");
        assert_eq!(
            sig,
            "v1=f592bbf3951cfc94e560eecfb5d9dd4da6b0fff2e626235f8ab4b54860925d0b"
        );
    }

    #[test]
    fn endpoint_encodes_bot_id_and_trims_url() {
        let client = A2A::new(
            "http://lobechat:3210///".to_owned(),
            "bot/alpha".to_owned(),
            "secret".to_owned(),
            String::new(),
            String::new(),
        );
        assert_eq!(
            client.endpoint(),
            "http://lobechat:3210/api/agent/webhooks/custom/bot%2Falpha"
        );
    }

    #[test]
    fn extract_reply_and_error_cover_webhook_shapes() {
        assert_eq!(
            extract_reply_text(&json!({"reply": "{\"ok\":true}"})),
            "{\"ok\":true}"
        );
        assert_eq!(
            extract_reply_text(&json!({"result": {"content": [{"text": "a"}, {"text": "b"}]}})),
            "a\nb"
        );
        assert_eq!(
            extract_error(&json!({"error": {"message": "upstream down"}})),
            Some("Agent error: upstream down".to_owned())
        );
        assert_eq!(extract_error(&json!({"status": "queued"})), None);
    }

    #[test]
    fn payload_includes_oauth_metadata_without_caller_assertion() {
        let client = A2A::new(
            "http://lobechat:3210".to_owned(),
            "bot-1".to_owned(),
            "secret".to_owned(),
            String::new(),
            String::new(),
        );
        let caller = Caller {
            domain: "imports",
            operation: "import_parse_file",
            person: "person_1",
            athlete: "athlete_1",
        };
        let payload = client.payload(&caller, "conv-1", "topic-1", "job-1", "parse me");
        assert_eq!(payload["event"], "message.created");
        assert_eq!(payload["botId"], "bot-1");
        assert_eq!(payload["topicId"], "topic-1");
        assert_eq!(payload["text"], "parse me");
        assert_eq!(payload["metadata"]["domain"], "imports");
        assert_eq!(payload["metadata"]["operation"], "import_parse_file");
        assert_eq!(payload["metadata"]["person"], "person_1");
        assert_eq!(payload["metadata"]["athlete"], "athlete_1");
        assert_eq!(payload["metadata"]["auth"]["mode"], "nolift-mcp-oauth");
        assert_eq!(payload["metadata"]["auth"]["refresh"], true);
        assert!(payload["metadata"].get("caller_assertion").is_none());
    }

    #[tokio::test]
    async fn send_fails_closed_when_webhook_unconfigured() {
        let client = A2A::new(
            "http://127.0.0.1:1".to_owned(),
            String::new(),
            String::new(),
            String::new(),
            String::new(),
        );
        let caller = Caller {
            domain: "imports",
            operation: "import_parse_file",
            person: "person_1",
            athlete: "athlete_1",
        };
        let err = client.send(&caller, "{}").await.unwrap_err();
        assert_eq!(err, "LobeHub Custom Webhook is not configured");
    }

    #[tokio::test]
    async fn send_signs_body_creates_topic_and_polls_messages() {
        #[derive(Default)]
        struct Captured {
            topic_auth: String,
            webhook_sig: String,
            webhook_ts: String,
            webhook_raw: String,
            polls: usize,
        }
        let captured = Arc::new(Mutex::new(Captured::default()));
        let secret = "whsec_unit_test";

        let app = Router::new()
            .route(
                "/api/v1/topics",
                post({
                    let captured = captured.clone();
                    move |headers: HeaderMap, Json(body): Json<Value>| async move {
                        captured.lock().unwrap().topic_auth = headers
                            .get("authorization")
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or_default()
                            .to_owned();
                        assert_eq!(body["agentId"], "agent-1");
                        Json(json!({"id": "topic-99"}))
                    }
                }),
            )
            .route(
                "/api/agent/webhooks/custom/bot-1",
                post({
                    let captured = captured.clone();
                    move |headers: HeaderMap, body: Bytes| async move {
                        let mut guard = captured.lock().unwrap();
                        guard.webhook_sig = headers
                            .get("x-lobehub-signature")
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or_default()
                            .to_owned();
                        guard.webhook_ts = headers
                            .get("x-lobehub-timestamp")
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or_default()
                            .to_owned();
                        guard.webhook_raw = String::from_utf8(body.to_vec()).unwrap();
                        (
                            axum::http::StatusCode::ACCEPTED,
                            Json(json!({"status": "queued", "topicId": "topic-99"})),
                        )
                    }
                }),
            )
            .route(
                "/api/v1/topics/topic-99/messages",
                get({
                    let captured = captured.clone();
                    move || async move {
                        let mut guard = captured.lock().unwrap();
                        guard.polls += 1;
                        if guard.polls == 1 {
                            Json(json!({"messages": [{"role": "user", "content": "parse"}]}))
                        } else {
                            Json(json!({"messages": [
                                {"role": "user", "content": "parse"},
                                {"role": "assistant", "status": "completed", "content": "{\"sessions\":[{}]}"}
                            ]}))
                        }
                    }
                }),
            );

        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let task = tokio::spawn(async move {
            axum::serve(listener, app).await.unwrap();
        });

        let client = A2A::new(
            format!("http://{addr}"),
            "bot-1".to_owned(),
            secret.to_owned(),
            "lobe-key".to_owned(),
            "agent-1".to_owned(),
        )
        .with_timing(Duration::from_millis(10), Duration::from_secs(2));
        let caller = Caller {
            domain: "imports",
            operation: "import_parse_file",
            person: "person_1",
            athlete: "athlete_1",
        };
        let outcome = client.send(&caller, "{\"task\":\"import-parse\"}").await.unwrap();
        assert_eq!(outcome["state"], "completed");
        assert_eq!(outcome["task_id"], "topic-99");
        assert_eq!(outcome["text"], "{\"sessions\":[{}]}");

        let guard = captured.lock().unwrap();
        assert_eq!(guard.topic_auth, "Bearer lobe-key");
        let ts: i64 = guard.webhook_ts.parse().unwrap();
        let (expected_sig, _) = sign_webhook(&guard.webhook_raw, secret, ts);
        assert_eq!(guard.webhook_sig, expected_sig);
        assert_eq!(guard.polls, 2);
        drop(guard);
        task.abort();
    }

    #[test]
    fn failure_shape_matches_the_existing_contract() {
        assert_eq!(A2A::failure()["status"], "failed");
    }
}
