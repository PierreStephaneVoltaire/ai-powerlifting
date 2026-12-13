use chrono::Utc;
use jsonwebtoken::{Algorithm, EncodingKey, Header, encode};
use serde::Serialize;
use serde_json::{Value, json};
use std::time::{Duration, Instant};
use uuid::Uuid;

const CALLER_AUDIENCE: &str = "pl-assistant-a2a";
const CALLER_ISSUER_PREFIX: &str = "pl-domain-";
const CALLER_TTL_SECS: i64 = 300;
const CALLER_LEEWAY_SECS: i64 = 30;

pub struct AssertionSigner {
    key: EncodingKey,
}

#[derive(Serialize)]
struct CallerClaims<'a> {
    domain: &'a str,
    #[serde(skip_serializing_if = "str::is_empty")]
    athlete: &'a str,
    iss: String,
    aud: &'static str,
    sub: &'a str,
    iat: i64,
    exp: i64,
    nbf: i64,
    jti: String,
}

impl AssertionSigner {
    pub fn from_pem(pem: &str) -> Result<Self, String> {
        let key = EncodingKey::from_ec_pem(pem.as_bytes())
            .map_err(|error| format!("Invalid caller assertion private key: {error}"))?;
        Ok(Self { key })
    }

    pub fn from_env() -> Result<Option<Self>, String> {
        let raw = std::env::var("PL_CALLER_ASSERTION_PRIVATE_KEY").unwrap_or_default();
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            let has_api_key = !std::env::var("LITELLM_API_KEY")
                .unwrap_or_default()
                .trim()
                .is_empty();
            if has_api_key {
                return Err("PL_CALLER_ASSERTION_PRIVATE_KEY is required".to_owned());
            }
            return Ok(None);
        }
        Self::from_pem(trimmed).map(Some)
    }

    pub fn sign(&self, domain: &str, person: &str, athlete: &str) -> Result<String, String> {
        if domain.is_empty() || person.is_empty() {
            return Err("Caller domain and person are required".to_owned());
        }
        let now = Utc::now().timestamp();
        let claims = CallerClaims {
            domain,
            athlete,
            iss: format!("{CALLER_ISSUER_PREFIX}{domain}"),
            aud: CALLER_AUDIENCE,
            sub: person,
            iat: now,
            exp: now + CALLER_TTL_SECS,
            nbf: now - CALLER_LEEWAY_SECS,
            jti: Uuid::new_v4().simple().to_string(),
        };
        encode(&Header::new(Algorithm::ES256), &claims, &self.key)
            .map_err(|error| format!("Failed to sign caller assertion: {error}"))
    }
}

pub struct A2A {
    client: reqwest::Client,
    url: String,
    key: String,
    poll: Duration,
    budget: Duration,
}

pub struct Caller<'a> {
    pub domain: &'a str,
    pub person: &'a str,
    pub athlete: &'a str,
    pub assertion: &'a str,
}

pub struct Outcome {
    pub state: String,
    pub text: String,
    pub task_id: String,
}

impl A2A {
    pub fn new(url: String, key: String) -> Self {
        Self {
            client: reqwest::Client::new(),
            url: url.trim_end_matches('/').to_owned(),
            key,
            poll: Duration::from_millis(250),
            budget: Duration::from_secs(60),
        }
    }

    pub fn with_timing(mut self, poll: Duration, budget: Duration) -> Self {
        self.poll = poll;
        self.budget = budget;
        self
    }

    fn endpoint(&self, domain: &str) -> String {
        let agent = domain.strip_prefix("pl-").unwrap_or(domain);
        format!("{}/a2a/pl-{}", self.url, agent)
    }

    async fn post(&self, url: &str, payload: &Value) -> std::result::Result<Value, String> {
        let response = self
            .client
            .post(url)
            .bearer_auth(&self.key)
            .header("A2A-Version", "1.0")
            .json(payload)
            .send()
            .await
            .map_err(|_| "Agent unavailable".to_owned())?;
        if !response.status().is_success() {
            return Err("Agent unavailable".to_owned());
        }
        response
            .json::<Value>()
            .await
            .map_err(|_| "Invalid agent response".to_owned())
    }

    fn envelope_error(envelope: &Value) -> Option<String> {
        envelope
            .get("error")
            .and_then(|error| error.get("message"))
            .and_then(|message| message.as_str())
            .map(|message| format!("Agent error: {message}"))
    }

    fn metadata(caller: &Caller<'_>) -> Value {
        json!({
            "domain": caller.domain,
            "person": caller.person,
            "athlete": caller.athlete,
            "caller_assertion": caller.assertion,
        })
    }

    pub async fn send(&self, caller: &Caller<'_>, text: &str) -> std::result::Result<Value, String> {
        let payload = json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "SendMessage",
            "params": {
                "message": {
                    "role": "user",
                    "parts": [{"kind": "text", "text": text}],
                },
                "metadata": Self::metadata(caller),
            },
        });
        let envelope = self.post(&self.endpoint(caller.domain), &payload).await?;
        if let Some(message) = Self::envelope_error(&envelope) {
            return Err(message);
        }
        let task_id = envelope
            .pointer("/result/task/id")
            .or_else(|| envelope.pointer("/result/id"))
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        let result = envelope.get("result").cloned().unwrap_or(Value::Null);
        let initial_text = Self::extract_text(&result);
        let initial_state = result
            .pointer("/task/status/state")
            .or_else(|| result.pointer("/status/state"))
            .and_then(Value::as_str)
            .unwrap_or("completed");
        if task_id.is_empty() || (!initial_text.is_empty() && matches!(initial_state, "completed" | "failed" | "canceled" | "rejected" | "input-required")) {
            return Ok(json!({"state": initial_state, "text": initial_text, "task_id": task_id}));
        }
        self.poll_task(caller, &task_id).await
    }

    async fn poll_task(&self, caller: &Caller<'_>, task_id: &str) -> std::result::Result<Value, String> {
        let deadline = Instant::now() + self.budget;
        loop {
            let payload = json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "GetTask",
                "params": {"id": task_id},
            });
            let envelope = self.post(&self.endpoint(caller.domain), &payload).await?;
            if let Some(message) = Self::envelope_error(&envelope) {
                return Err(message);
            }
            let task = envelope.get("result").cloned().unwrap_or(Value::Null);
            let state = task
                .pointer("/status/state")
                .and_then(Value::as_str)
                .unwrap_or("working")
                .to_owned();
            match state.as_str() {
                "completed" | "failed" | "canceled" | "rejected" | "input-required" => {
                    return Ok(json!({
                        "state": state,
                        "text": Self::extract_text(&task),
                        "task_id": task_id,
                    }));
                }
                _ => {}
            }
            if Instant::now() >= deadline {
                return Err("Agent did not finish in time".to_owned());
            }
            tokio::time::sleep(self.poll).await;
        }
    }

    fn parts_text(parts: Option<&Vec<Value>>) -> String {
        let mut text = String::new();
        if let Some(parts) = parts {
            for part in parts {
                if let Some(part_text) = part.get("text").and_then(Value::as_str) {
                    text.push_str(part_text);
                }
            }
        }
        text
    }

    fn extract_text(value: &Value) -> String {
        if let Some(task) = value.get("task") {
            let nested = Self::extract_text(task);
            if !nested.is_empty() {
                return nested;
            }
        }
        let artifacts = Self::artifact_text(value);
        if !artifacts.is_empty() {
            return artifacts;
        }
        let status_msg = Self::parts_text(value.pointer("/status/message/parts").and_then(Value::as_array));
        if !status_msg.is_empty() {
            return status_msg;
        }
        if let Some(history) = value.get("history").and_then(Value::as_array) {
            for msg in history.iter().rev() {
                let role = msg.get("role").and_then(Value::as_str).unwrap_or_default();
                if matches!(role, "agent" | "model" | "assistant") {
                    let msg_text = Self::parts_text(msg.get("parts").and_then(Value::as_array));
                    if !msg_text.is_empty() {
                        return msg_text;
                    }
                }
            }
        }
        let direct_msg = Self::parts_text(value.pointer("/message/parts").and_then(Value::as_array));
        if !direct_msg.is_empty() {
            return direct_msg;
        }
        Self::parts_text(value.get("parts").and_then(Value::as_array))
    }

    fn artifact_text(task: &Value) -> String {
        let mut text = String::new();
        if let Some(artifacts) = task.get("artifacts").and_then(Value::as_array) {
            for artifact in artifacts {
                if let Some(parts) = artifact.get("parts").and_then(Value::as_array) {
                    for part in parts {
                        if let Some(part_text) = part.get("text").and_then(Value::as_str) {
                            text.push_str(part_text);
                        }
                    }
                }
            }
        }
        text
    }

    pub fn failure() -> Value {
        json!({"status":"failed","error":"Agent unavailable"})
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn endpoint_ensures_the_pl_prefix() {
        let client = A2A::new("http://litellm:4000/".to_owned(), "sk".to_owned());
        assert_eq!(client.endpoint("pl-analytics"), "http://litellm:4000/a2a/pl-analytics");
        assert_eq!(client.endpoint("imports"), "http://litellm:4000/a2a/pl-imports");
    }

    #[test]
    fn extract_text_handles_status_message_and_direct_parts() {
        let task = json!({"status":{"state":"completed","message":{"role":"agent","parts":[{"text":"{\"ok\":true}"}]}}});
        assert_eq!(A2A::extract_text(&task), "{\"ok\":true}");
        let direct = json!({"role":"agent","parts":[{"text":"inline"}]});
        assert_eq!(A2A::extract_text(&direct), "inline");
    }

    #[test]
    fn metadata_carries_the_caller_assertion() {
        let caller = Caller {
            domain: "imports",
            person: "person_1",
            athlete: "athlete_1",
            assertion: "signed-jwt",
        };
        let metadata = A2A::metadata(&caller);
        assert_eq!(metadata["caller_assertion"], "signed-jwt");
        assert_eq!(metadata["person"], "person_1");
        assert_eq!(metadata["athlete"], "athlete_1");
    }

    #[test]
    fn artifact_text_joins_every_part() {
        let task = json!({"artifacts":[{"parts":[{"text":"hello "},{"text":"world"}]}]});
        assert_eq!(A2A::artifact_text(&task), "hello world");
    }

    #[test]
    fn artifact_text_handles_a_missing_artifact() {
        assert_eq!(A2A::artifact_text(&json!({})), "");
    }

    #[test]
    fn envelope_error_is_surfaced() {
        let envelope = json!({"error":{"code":-32603,"message":"upstream down"}});
        assert_eq!(
            A2A::envelope_error(&envelope),
            Some("Agent error: upstream down".to_owned())
        );
        assert_eq!(A2A::envelope_error(&json!({"result":{}})), None);
    }

    #[test]
    fn base_url_is_trimmed() {
        let client = A2A::new("http://litellm:4000///".to_owned(), "sk".to_owned());
        assert_eq!(client.url, "http://litellm:4000");
    }

    #[test]
    fn failure_shape_matches_the_existing_contract() {
        assert_eq!(A2A::failure()["status"], "failed");
    }
}
