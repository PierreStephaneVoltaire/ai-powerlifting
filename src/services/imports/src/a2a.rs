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
    webhook_owner_id: String,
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

fn encode_component(value: &str) -> String {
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
            } else if let Some(s) = part.get("text").and_then(Value::as_str)
                && !s.is_empty()
            {
                out.push(s.to_owned());
            }
        }
        return out.join("\n");
    }
    String::new()
}

fn extract_thread_id(body: &Value) -> Option<String> {
    let nested = body.get("data").filter(|v| v.is_object());
    non_empty_str(body.get("threadId"))
        .or_else(|| non_empty_str(body.get("thread_id")))
        .or_else(|| non_empty_str(body.get("topicId")))
        .or_else(|| non_empty_str(body.get("topic_id")))
        .or_else(|| non_empty_str(body.get("id")))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("threadId"))))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("thread_id"))))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("topicId"))))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("topic_id"))))
        .or_else(|| nested.and_then(|d| non_empty_str(d.get("id"))))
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

fn is_bot_role(role: &str) -> bool {
    role.eq_ignore_ascii_case("assistant")
        || role.eq_ignore_ascii_case("bot")
        || role.eq_ignore_ascii_case("agent")
}

fn is_user_role(role: &str) -> bool {
    role.eq_ignore_ascii_case("user") || role.eq_ignore_ascii_case("system")
}

fn is_assistant_message(msg: &Value, sent_message_id: &str) -> bool {
    if non_empty_str(msg.get("id")).as_deref() == Some(sent_message_id)
        || non_empty_str(msg.get("messageId")).as_deref() == Some(sent_message_id)
    {
        return false;
    }
    if msg.get("isBot").and_then(Value::as_bool) == Some(true)
        || msg.pointer("/sender/isBot").and_then(Value::as_bool) == Some(true)
    {
        return true;
    }
    if let Some(role) = msg.get("role").and_then(Value::as_str) {
        if is_bot_role(role) {
            return true;
        }
        if is_user_role(role) {
            return false;
        }
    }
    if let Some(sender) = msg.get("sender").and_then(Value::as_str) {
        if is_bot_role(sender) {
            return true;
        }
        if is_user_role(sender) {
            return false;
        }
    }
    if let Some(role) = msg.pointer("/sender/role").and_then(Value::as_str) {
        return is_bot_role(role);
    }
    false
}

fn extract_message_text(msg: &Value) -> String {
    let text = text_from_value(msg.get("text"));
    if !text.is_empty() {
        return text;
    }
    text_from_value(msg.get("content"))
}

fn is_placeholder_reply(text: &str) -> bool {
    let text = text.trim();
    text.is_empty() || text == "..."
}

impl A2A {
    pub fn new(url: String, bot_id: String, webhook_secret: String) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(DEFAULT_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            client,
            url: url.trim().trim_end_matches('/').to_owned(),
            bot_id: bot_id.trim().to_owned(),
            webhook_secret: webhook_secret.trim().to_owned(),
            webhook_owner_id: std::env::var("LOBEHUB_WEBHOOK_OWNER_ID")
                .ok()
                .map(|value| value.trim().to_owned())
                .filter(|value| !value.is_empty())
                .unwrap_or_else(|| "nolift-portal".to_owned()),
            poll: Duration::from_millis(DEFAULT_POLL_MS),
            budget: Duration::from_secs(DEFAULT_BUDGET_SECS),
        }
    }

    pub fn from_env(url: String) -> Self {
        Self::new(
            url,
            std::env::var("LOBEHUB_BOT_ID").unwrap_or_default(),
            std::env::var("LOBEHUB_WEBHOOK_SECRET").unwrap_or_default(),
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
            encode_component(&self.bot_id)
        )
    }

    fn messages_target(&self, conversation_id: &str) -> (String, String) {
        let pathname = format!(
            "/api/agent/webhooks/custom/{}/messages",
            encode_component(&self.bot_id)
        );
        let search = format!(
            "?conversationId={}&isDirect=true",
            encode_component(conversation_id)
        );
        let target = format!("{pathname}{search}");
        (format!("{}{}", self.url, target), target)
    }

    fn payload(
        &self,
        caller: &Caller<'_>,
        message_id: &str,
        conversation_id: &str,
        text: &str,
    ) -> Value {
        let user_name = if caller.athlete.is_empty() {
            caller.person
        } else {
            caller.athlete
        };
        json!({
            "type": "message",
            "message": {
                "id": message_id,
                "conversationId": conversation_id,
                "isDirect": true,
                "text": text,
                "user": {
                    "id": self.webhook_owner_id,
                    "name": user_name,
                },
            },
        })
    }

    async fn poll_messages(
        &self,
        conversation_id: &str,
        sent_message_id: &str,
        thread_id: &str,
        job_id: &str,
    ) -> Result<Value, String> {
        let deadline = Instant::now() + self.budget;
        let (url, signing_target) = self.messages_target(conversation_id);
        loop {
            let (signature, timestamp) =
                sign_webhook(&signing_target, &self.webhook_secret, Utc::now().timestamp());
            let response = self
                .client
                .get(&url)
                .header("x-lobehub-signature", signature)
                .header("x-lobehub-timestamp", timestamp)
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
            if let Some(message) = extract_messages(&body)
                .into_iter()
                .rev()
                .find(|msg| is_assistant_message(msg, sent_message_id))
            {
                if let Some(err) = extract_error(message) {
                    return Err(err);
                }
                let status = normalize_status(message.get("status").and_then(Value::as_str));
                if matches!(status, Some("failed" | "canceled")) {
                    return Err(format!("Agent {}", status.unwrap_or("failed")));
                }
                let text = extract_message_text(message);
                if !is_placeholder_reply(&text) && !matches!(status, Some("working")) {
                    return Ok(json!({
                        "state": status.unwrap_or("completed"),
                        "text": text,
                        "task_id": thread_id,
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
        let message_id = format!("msg_{job_id}");
        let conversation_id = format!(
            "powerlifting:{}:domain:{}:{}",
            caller.athlete, caller.domain, job_id
        );
        let payload = self.payload(caller, &message_id, &conversation_id, text);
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
        let thread_id = extract_thread_id(&body).unwrap_or_else(|| conversation_id.clone());
        let state = normalize_status(body.get("status").and_then(Value::as_str));
        if matches!(state, Some("failed" | "canceled")) {
            return Err(format!("Agent {}", state.unwrap_or("failed")));
        }
        let reply = extract_reply_text(&body);
        if !reply.is_empty() {
            return Ok(json!({
                "state": state.unwrap_or("completed"),
                "text": reply,
                "task_id": thread_id,
                "job_id": job_id,
            }));
        }
        if matches!(state, Some("completed")) {
            return Err("Agent returned no reply".to_owned());
        }
        self.poll_messages(&conversation_id, &message_id, &thread_id, &job_id)
            .await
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
        extract::OriginalUri,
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
    fn endpoint_and_messages_target_encode_components_and_trim_url() {
        let client = A2A::new(
            "http://lobechat:3210///".to_owned(),
            "bot/alpha".to_owned(),
            "secret".to_owned(),
        );
        assert_eq!(
            client.endpoint(),
            "http://lobechat:3210/api/agent/webhooks/custom/bot%2Falpha"
        );
        let (url, signing_target) = client.messages_target("powerlifting:a:domain:imports:1");
        assert_eq!(
            signing_target,
            "/api/agent/webhooks/custom/bot%2Falpha/messages?conversationId=powerlifting%3Aa%3Adomain%3Aimports%3A1&isDirect=true"
        );
        assert_eq!(url, format!("http://lobechat:3210{signing_target}"));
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
    fn payload_matches_bot_webhook_inbound_schema() {
        let client = A2A::new(
            "http://lobechat:3210".to_owned(),
            "bot-1".to_owned(),
            "secret".to_owned(),
        );
        let caller = Caller {
            domain: "imports",
            operation: "import_parse_file",
            person: "person_1",
            athlete: "athlete_1",
        };
        let payload = client.payload(&caller, "msg-1", "conv-1", "parse me");
        assert_eq!(payload["type"], "message");
        assert_eq!(payload["message"]["id"], "msg-1");
        assert_eq!(payload["message"]["conversationId"], "conv-1");
        assert_eq!(payload["message"]["isDirect"], true);
        assert_eq!(payload["message"]["text"], "parse me");
        assert_eq!(payload["message"]["user"]["id"], "nolift-portal");
        assert_eq!(payload["message"]["user"]["name"], "athlete_1");
    }

    #[test]
    fn assistant_message_detection_handles_flexible_shapes() {
        assert!(!is_assistant_message(
            &json!({"id": "msg-1", "isBot": true, "text": "echo"}),
            "msg-1"
        ));
        assert!(is_assistant_message(
            &json!({"id": "msg-2", "isBot": true, "text": "ok"}),
            "msg-1"
        ));
        assert!(is_assistant_message(
            &json!({"id": "msg-3", "sender": "assistant", "content": "ok"}),
            "msg-1"
        ));
        assert!(!is_assistant_message(
            &json!({"id": "msg-4", "role": "user", "text": "hello"}),
            "msg-1"
        ));
        assert_eq!(
            extract_message_text(&json!({"text": "from-text", "content": "from-content"})),
            "from-text"
        );
        assert_eq!(
            extract_message_text(&json!({"content": "from-content"})),
            "from-content"
        );
    }

    #[test]
    fn placeholder_assistant_replies_are_ignored() {
        assert!(is_placeholder_reply("..."));
        assert!(is_placeholder_reply("  ...  \n"));
        assert!(is_placeholder_reply(" \n "));
        assert!(!is_placeholder_reply("final reply"));
    }

    #[tokio::test]
    async fn send_fails_closed_when_webhook_unconfigured() {
        let client = A2A::new(
            "http://127.0.0.1:1".to_owned(),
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
    async fn send_signs_post_and_polls_signed_messages_endpoint() {
        #[derive(Default)]
        struct Captured {
            webhook_sig: String,
            webhook_ts: String,
            webhook_raw: String,
            sent_message_id: String,
            get_sig: String,
            get_ts: String,
            get_target: String,
            polls: usize,
        }
        let captured = Arc::new(Mutex::new(Captured::default()));
        let secret = "whsec_unit_test";

        let app = Router::new()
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
                        let parsed: Value = serde_json::from_str(&guard.webhook_raw).unwrap();
                        guard.sent_message_id = parsed["message"]["id"]
                            .as_str()
                            .unwrap_or_default()
                            .to_owned();
                        Json(json!({"ok": true, "threadId": "thread-99"}))
                    }
                }),
            )
            .route(
                "/api/agent/webhooks/custom/bot-1/messages",
                get({
                    let captured = captured.clone();
                    move |headers: HeaderMap, OriginalUri(uri): OriginalUri| async move {
                        let mut guard = captured.lock().unwrap();
                        guard.polls += 1;
                        guard.get_sig = headers
                            .get("x-lobehub-signature")
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or_default()
                            .to_owned();
                        guard.get_ts = headers
                            .get("x-lobehub-timestamp")
                            .and_then(|v| v.to_str().ok())
                            .unwrap_or_default()
                            .to_owned();
                        guard.get_target = uri
                            .path_and_query()
                            .map(|pq| pq.as_str())
                            .unwrap_or(uri.path())
                            .to_owned();
                        let sent_id = guard.sent_message_id.clone();
                        if guard.polls == 1 {
                            Json(json!([
                                {"id": sent_id, "role": "user", "text": "parse"}
                            ]))
                        } else if guard.polls == 2 {
                            Json(json!({"messages": [
                                {"id": sent_id, "role": "user", "text": "parse"},
                                {"id": "bot-reply-1", "isBot": true, "text": "..."}
                            ]}))
                        } else {
                            Json(json!({"messages": [
                                {"id": sent_id, "role": "user", "text": "parse"},
                                {"id": "bot-reply-1", "isBot": true, "text": "{\"sessions\":[{}]}"}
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
        )
        .with_timing(Duration::from_millis(10), Duration::from_secs(2));
        let caller = Caller {
            domain: "imports",
            operation: "import_parse_file",
            person: "person_1",
            athlete: "athlete_1",
        };
        let outcome = client
            .send(&caller, "{\"task\":\"import-parse\"}")
            .await
            .unwrap();
        assert_eq!(outcome["state"], "completed");
        assert_eq!(outcome["task_id"], "thread-99");
        assert_eq!(outcome["text"], "{\"sessions\":[{}]}");

        let guard = captured.lock().unwrap();
        let parsed: Value = serde_json::from_str(&guard.webhook_raw).unwrap();
        assert_eq!(parsed["type"], "message");
        assert_eq!(parsed["message"]["isDirect"], true);
        assert_eq!(parsed["message"]["text"], "{\"task\":\"import-parse\"}");
        assert_eq!(parsed["message"]["user"]["id"], "nolift-portal");
        assert_eq!(parsed["message"]["user"]["name"], "athlete_1");
        let ts: i64 = guard.webhook_ts.parse().unwrap();
        let (expected_sig, _) = sign_webhook(&guard.webhook_raw, secret, ts);
        assert_eq!(guard.webhook_sig, expected_sig);

        let get_ts: i64 = guard.get_ts.parse().unwrap();
        let (expected_get_sig, _) = sign_webhook(&guard.get_target, secret, get_ts);
        assert_eq!(guard.get_sig, expected_get_sig);
        assert!(guard.get_target.starts_with(
            "/api/agent/webhooks/custom/bot-1/messages?conversationId="
        ));
        assert!(guard.get_target.ends_with("&isDirect=true"));
        assert_eq!(guard.polls, 3);
        drop(guard);
        task.abort();
    }

    #[tokio::test]
    async fn send_returns_inline_reply_without_polling() {
        let app = Router::new().route(
            "/api/agent/webhooks/custom/bot-1",
            post(|| async {
                Json(json!({
                    "ok": true,
                    "threadId": "thread-inline",
                    "reply": "{\"inline\":true}"
                }))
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
            "whsec_inline".to_owned(),
        );
        let caller = Caller {
            domain: "imports",
            operation: "import_parse_file",
            person: "person_1",
            athlete: "athlete_1",
        };
        let outcome = client.send(&caller, "parse").await.unwrap();
        assert_eq!(outcome["state"], "completed");
        assert_eq!(outcome["task_id"], "thread-inline");
        assert_eq!(outcome["text"], "{\"inline\":true}");
        task.abort();
    }

    #[test]
    fn failure_shape_matches_the_existing_contract() {
        assert_eq!(A2A::failure()["status"], "failed");
    }
}
