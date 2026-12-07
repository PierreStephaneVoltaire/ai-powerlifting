use serde_json::{Value, json};

pub struct LiteLLM {
    client: reqwest::Client,
    url: String,
    key: String,
}

impl LiteLLM {
    pub fn new(url: String, key: String) -> Self {
        Self {
            client: reqwest::Client::new(),
            url: url.trim_end_matches('/').to_owned(),
            key,
        }
    }

    pub async fn complete(&self, request: &Value) -> Result<Value, String> {
        let response = self
            .client
            .post(format!("{}/v1/chat/completions", self.url))
            .bearer_auth(&self.key)
            .json(request)
            .send()
            .await
            .map_err(|_| "Inference unavailable")?;
        if !response.status().is_success() {
            return Err("Inference unavailable".into());
        }
        let payload: Value = response
            .json()
            .await
            .map_err(|_| "Invalid inference response")?;
        let choice = payload["choices"]
            .as_array()
            .and_then(|choices| choices.first())
            .ok_or("Inference returned no choices")?;
        Ok(choice["message"].clone())
    }

    pub fn answer(message: &Value) -> Result<Value, String> {
        let calls = message["tool_calls"]
            .as_array()
            .ok_or("Inference returned no tool call")?
            .first()
            .ok_or("Inference returned no tool call")?;
        serde_json::from_str(
            calls["function"]["arguments"]
                .as_str()
                .ok_or("Inference returned invalid arguments")?,
        )
        .map_err(|error| format!("Inference returned invalid arguments: {error}"))
    }

    pub fn failure() -> Value {
        json!({"status":"failed","error":"Inference unavailable"})
    }
}
