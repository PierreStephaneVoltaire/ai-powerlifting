use serde_json::{Value, json};

use crate::parse::Extracted;

pub const PROMPT_ID: &str = "import-parse";
pub const MODEL: &str = "pl-documents";

pub fn request(
    extracted: &Extracted,
    filename: &str,
    classification: &str,
    context: &Value,
    instructions: &str,
) -> Result<Value, serde_json::Error> {
    let rows = if classification == "template" {
        &extracted.rows[..]
    } else {
        &extracted.rows[..extracted.rows.len().min(100)]
    };
    let variables = json!({
        "file_content": serde_json::to_string_pretty(rows)?,
        "file_name": filename,
        "sheet_headings": serde_json::to_string_pretty(&extracted.headings)?,
        "classification": classification,
        "athlete_context": serde_json::to_string_pretty(context)?,
        "import_instructions": if instructions.is_empty() { "Not provided." } else { instructions }
    });
    Ok(json!({
        "model": MODEL,
        "prompt_id": PROMPT_ID,
        "prompt_variables": variables,
        "cache": {"no-cache": true, "no-store": true},
        "tools": [{"type":"function","function":{
            "name":"report_parse_result", "description":"Report the structured parse result of a training program",
            "parameters":{"type":"object","properties":{
                "program_name":{"type":["string","null"]}, "phases":{"type":"array","items":{"type":"object","properties":{"target_rpe_min":{"type":["number","null"]},"target_rpe_max":{"type":["number","null"]}}}},
                "sessions":{"type":"array","items":{"type":"object","properties":{"exercises":{"type":"array","items":{"type":"object","properties":{"load_type":{"type":"string","enum":["rpe","percentage","absolute","duration","unresolvable"]},"load_value":{"type":["number","null"]},"rpe_target":{"type":["number","null"]}}}}}}}, "warnings":{"type":"array","items":{"type":"object"}},
                "new_exercises":{"type":"array","items":{"type":"object"}}, "parse_notes":{"type":"string"}
            }, "required":["program_name","phases","sessions","warnings","parse_notes"]}
        }}],
    }))
}

pub fn validate_result(parsed: &Value) -> Result<(), String> {
    let object = parsed
        .as_object()
        .ok_or("The AI parser returned an invalid result")?;
    if let Some(error) = object
        .get("warnings")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .find(|warning| warning["type"] == "error")
    {
        return Err(error
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("AI could not parse the uploaded file")
            .to_owned());
    }
    if object
        .get("sessions")
        .and_then(Value::as_array)
        .is_none_or(Vec::is_empty)
    {
        return Err("No training sessions were found in the uploaded file".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn limits_session_prompt_and_validates_ai_errors() {
        let extracted = Extracted {
            rows: (0..101).map(|n| json!({"row":n})).collect(),
            headings: BTreeMap::new(),
            file_hash: String::new(),
        };
        let request = request(&extracted, "test.csv", "session_import", &json!({}), "").unwrap();
        assert_eq!(request["prompt_id"], "import-parse");
        let content = request["prompt_variables"]["file_content"]
            .as_str()
            .unwrap();
        let rows: Vec<Value> = serde_json::from_str(content).unwrap();
        assert_eq!(rows.len(), 100);
        assert!(validate_result(&json!({"sessions":[]})).is_err());
        assert!(
            validate_result(
                &json!({"sessions":[{}],"warnings":[{"type":"error","message":"bad"}]})
            )
            .is_err()
        );
        assert!(validate_result(&json!({"sessions":[{}]})).is_ok());
    }
}
