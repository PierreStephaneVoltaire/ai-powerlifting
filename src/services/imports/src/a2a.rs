use serde_json::{Value, json};
use std::time::{Duration, Instant};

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
        format!("{}/a2a/{}", self.url, agent)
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
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned();
        if task_id.is_empty() {
            let result = envelope.get("result").cloned().unwrap_or(Value::Null);
            return Ok(json!({"state": "completed", "text": Self::artifact_text(&result), "task_id": ""}));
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
                        "text": Self::artifact_text(&task),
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
    fn endpoint_strips_the_prefix() {
        let client = A2A::new("http://litellm:4000/".to_owned(), "sk".to_owned());
        assert_eq!(client.endpoint("pl-analytics"), "http://litellm:4000/a2a/analytics");
        assert_eq!(client.endpoint("imports"), "http://litellm:4000/a2a/imports");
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
