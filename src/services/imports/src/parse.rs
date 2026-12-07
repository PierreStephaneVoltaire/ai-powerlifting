use std::collections::BTreeMap;
use std::io::Cursor;

use base64::{Engine, engine::general_purpose::STANDARD};
use calamine::{Data, DataType, Reader, open_workbook_auto_from_rs};
use chrono::NaiveDate;
use regex::Regex;
use serde_json::{Map, Value, json};
use sha2::{Digest, Sha256};

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

#[derive(Debug)]
pub struct Extracted {
    pub rows: Vec<Value>,
    pub headings: BTreeMap<String, Vec<String>>,
    pub file_hash: String,
}

pub fn extract(content: &str, filename: &str, template: bool) -> Result<Extracted> {
    let bytes = STANDARD
        .decode(content)
        .map_err(|_| "base64_content is invalid")?;
    let digest = Sha256::digest(&bytes);
    let file_hash = format!(
        "sha256:{}",
        digest[..8]
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect::<String>()
    );
    let (mut rows, headings) = if filename.to_ascii_lowercase().ends_with(".xlsx") {
        workbook(&bytes, template)?
    } else {
        (csv(&bytes)?, BTreeMap::new())
    };
    if template {
        normalize_dates(&mut rows);
    }
    Ok(Extracted {
        rows,
        headings,
        file_hash,
    })
}

fn csv(bytes: &[u8]) -> Result<Vec<Value>> {
    let text = String::from_utf8_lossy(bytes);
    let mut reader = csv::ReaderBuilder::new()
        .flexible(true)
        .from_reader(text.as_bytes());
    let headers = reader.headers()?.clone();
    let mut result = Vec::new();
    for row in reader.records() {
        let row = row?;
        if !row.iter().any(|cell| !cell.is_empty()) {
            continue;
        }
        let mut values = Map::new();
        for (index, header) in headers.iter().enumerate() {
            values.insert(
                header.to_owned(),
                row.get(index).map_or(Value::Null, |v| json!(v)),
            );
        }
        if row.len() > headers.len() {
            values.insert(
                "null".to_owned(),
                json!(row.iter().skip(headers.len()).collect::<Vec<_>>()),
            );
        }
        result.push(Value::Object(values));
    }
    Ok(result)
}

fn date(value: &str) -> Option<NaiveDate> {
    let value = value.trim();
    let date_part = value.split(['T', ' ']).next().unwrap_or(value);
    [
        "%Y-%m-%d", "%m/%d/%Y", "%d/%m/%Y", "%Y/%m/%d", "%m-%d-%Y", "%d-%m-%Y",
    ]
    .iter()
    .find_map(|format| NaiveDate::parse_from_str(date_part, format).ok())
}

fn training_header(row: &[Data]) -> bool {
    let names: Vec<String> = row
        .iter()
        .map(|v| v.to_string().trim().to_lowercase())
        .collect();
    names
        .iter()
        .any(|name| ["day", "day of week", "weekday"].contains(&name.as_str()))
        && names
            .iter()
            .any(|name| ["lift", "exercise", "exercise name", "movement"].contains(&name.as_str()))
}

fn value(cell: &Data) -> Value {
    match cell {
        Data::Empty => Value::Null,
        Data::String(v) | Data::DateTimeIso(v) | Data::DurationIso(v) => json!(v),
        Data::Bool(v) => json!(v),
        Data::Int(v) => json!(v),
        Data::Float(v) => json!(v),
        Data::DateTime(_) => cell
            .as_datetime()
            .map(|v| json!(v.date().to_string()))
            .unwrap_or(Value::Null),
        Data::Error(v) => json!(format!("{v:?}")),
    }
}

fn has_uncached_formulas<R: std::io::Read + std::io::Seek>(
    workbook: &mut calamine::Sheets<R>,
    names: &[String],
) -> bool {
    for name in names {
        let Ok(formulas) = workbook.worksheet_formula(name) else {
            continue;
        };
        if formulas.is_empty() {
            continue;
        }
        let Ok(values) = workbook.worksheet_range(name) else {
            return true;
        };
        for (row, col, formula) in formulas.used_cells() {
            if formula.trim().is_empty() {
                continue;
            }
            let abs_row = formulas
                .start()
                .map_or(row as u32, |(sr, _)| sr + row as u32);
            let abs_col = formulas
                .start()
                .map_or(col as u32, |(_, sc)| sc + col as u32);
            match values.get_value((abs_row, abs_col)) {
                None | Some(Data::Empty) => return true,
                _ => {}
            }
        }
    }
    false
}

fn normalize_xlsx_for_eval(bytes: &[u8]) -> Result<Vec<u8>> {
    let mut reader = zip::ZipArchive::new(Cursor::new(bytes))?;
    let empty_cell =
        Regex::new(r"<(?:[a-zA-Z0-9_]+:)?c\b[^>]*?(?:/>|>\s*</(?:[a-zA-Z0-9_]+:)?c>)")?;
    let mut out = Cursor::new(Vec::with_capacity(bytes.len()));
    {
        let mut writer = zip::ZipWriter::new(&mut out);
        for index in 0..reader.len() {
            let mut entry = reader.by_index(index)?;
            let name = entry.name()?.into_owned();
            if entry.is_dir() {
                continue;
            }
            let mut content = Vec::with_capacity(entry.size() as usize);
            std::io::Read::read_to_end(&mut entry, &mut content)?;
            if name.starts_with("xl/worksheets/_rels/") && name.ends_with(".rels") {
                if let Ok(text) = String::from_utf8(content.clone()) {
                    content = text.replace("Target=\"/xl/", "Target=\"../").into_bytes();
                }
            } else if name.starts_with("xl/worksheets/sheet") && name.ends_with(".xml") {
                if let Ok(text) = String::from_utf8(content.clone()) {
                    content = empty_cell.replace_all(&text, "").into_owned().into_bytes();
                }
            }
            let options = zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated);
            writer.start_file(&name, options)?;
            std::io::Write::write_all(&mut writer, &content)?;
        }
        writer.finish()?;
    }
    Ok(out.into_inner())
}

fn evaluate_model(bytes: &[u8]) -> Result<ironcalc::base::Model<'static>> {
    let normalized = normalize_xlsx_for_eval(bytes).unwrap_or_else(|_| bytes.to_vec());
    let wb = ironcalc::import::load_from_xlsx_bytes(&normalized, "import", "en", "UTC")?;
    let mut model = ironcalc::base::Model::from_workbook(wb, "en")
        .map_err(|err| format!("workbook evaluation failed: {err}"))?;
    model.evaluate();
    Ok(model)
}

fn is_date_format(fmt: &str) -> bool {
    let lower = fmt.to_ascii_lowercase();
    (lower.contains("yy") || lower.contains("dd") || lower.contains("mm"))
        && !lower.contains('#')
        && !lower.contains("0.0")
}

fn evaluated_cell(model: &ironcalc::base::Model<'_>, sheet_index: u32, row: i32, col: i32) -> Data {
    match model.get_cell_value_by_index(sheet_index, row, col) {
        Ok(ironcalc::base::cell::CellValue::String(text)) if !text.is_empty() => Data::String(text),
        Ok(ironcalc::base::cell::CellValue::Number(n)) => {
            if model
                .get_style_for_cell(sheet_index, row, col)
                .is_ok_and(|style| is_date_format(&style.num_fmt))
            {
                Data::DateTime(calamine::ExcelDateTime::new(
                    n,
                    calamine::ExcelDateTimeType::DateTime,
                    false,
                ))
            } else {
                Data::Float(n)
            }
        }
        Ok(ironcalc::base::cell::CellValue::Boolean(b)) => Data::Bool(b),
        _ => Data::Empty,
    }
}

fn sheet_grid<R: std::io::Read + std::io::Seek>(
    workbook: &mut calamine::Sheets<R>,
    name: &str,
    sheet_index: u32,
    model: Option<&ironcalc::base::Model<'_>>,
) -> Result<Vec<Vec<Data>>> {
    let values = workbook.worksheet_range(name)?;
    let formulas = model.and_then(|_| workbook.worksheet_formula(name).ok());
    let Some((model, formulas)) = model.zip(formulas.as_ref()).filter(|(_, f)| !f.is_empty())
    else {
        return Ok(values.rows().map(|r| r.to_vec()).collect());
    };
    let (v_sr, v_sc) = values.start().unwrap_or((0, 0));
    let (v_er, v_ec) = values.end().unwrap_or((0, 0));
    let (f_sr, f_sc) = formulas.start().unwrap_or((v_sr, v_sc));
    let (f_er, f_ec) = formulas.end().unwrap_or((v_er, v_ec));
    let start_row = v_sr.min(f_sr);
    let start_col = v_sc.min(f_sc);
    let end_row = v_er.max(f_er);
    let end_col = v_ec.max(f_ec);
    let height = (end_row - start_row + 1) as usize;
    let width = (end_col - start_col + 1) as usize;
    let mut grid = vec![vec![Data::Empty; width]; height];
    for (r, c, cell) in values.used_cells() {
        let abs_r = v_sr + r as u32;
        let abs_c = v_sc + c as u32;
        grid[(abs_r - start_row) as usize][(abs_c - start_col) as usize] = cell.clone();
    }
    for (r, c, formula) in formulas.used_cells() {
        if formula.trim().is_empty() {
            continue;
        }
        let abs_r = f_sr + r as u32;
        let abs_c = f_sc + c as u32;
        let slot = &mut grid[(abs_r - start_row) as usize][(abs_c - start_col) as usize];
        if matches!(slot, Data::Empty) {
            *slot = evaluated_cell(model, sheet_index, (abs_r + 1) as i32, (abs_c + 1) as i32);
        }
    }
    Ok(grid)
}

fn workbook(bytes: &[u8], template: bool) -> Result<(Vec<Value>, BTreeMap<String, Vec<String>>)> {
    let mut workbook = open_workbook_auto_from_rs(Cursor::new(bytes))?;
    let names = workbook.sheet_names().to_vec();
    let model = if has_uncached_formulas(&mut workbook, &names) {
        std::panic::catch_unwind(|| evaluate_model(bytes))
            .ok()
            .and_then(std::result::Result::ok)
    } else {
        None
    };
    let week_pattern = Regex::new(r"(?i)\bweek\s*#?\s*(\d+)\b")?;
    let mut rows = Vec::new();
    let mut headings = BTreeMap::new();
    for (sheet_index, name) in names.into_iter().enumerate() {
        let grid = sheet_grid(&mut workbook, &name, sheet_index as u32, model.as_ref())?;
        let sheet: Vec<&[Data]> = grid.iter().map(Vec::as_slice).collect();
        if sheet.len() < 2 {
            continue;
        }
        let week = template
            .then(|| {
                week_pattern
                    .captures(&name)
                    .and_then(|c| c[1].parse::<u64>().ok())
            })
            .flatten();
        let header_index = if template {
            sheet
                .iter()
                .take(12)
                .position(|row| training_header(row))
                .unwrap_or(0)
        } else {
            0
        };
        if template {
            headings.insert(
                name.clone(),
                sheet[..=header_index]
                    .iter()
                    .flat_map(|row| row.iter())
                    .filter_map(|cell| match cell {
                        Data::String(text) if !text.trim().is_empty() => {
                            Some(text.trim().to_owned())
                        }
                        _ => None,
                    })
                    .collect(),
            );
        }
        let header = sheet[header_index];
        let dates: BTreeMap<usize, NaiveDate> = header
            .iter()
            .enumerate()
            .filter_map(|(index, cell)| {
                let parsed = match cell {
                    Data::DateTime(_) => cell.as_datetime().map(|v| v.date()),
                    Data::String(s) => date(s),
                    _ => None,
                };
                parsed.map(|date| (index, date))
            })
            .collect();
        let label_index = header.iter().position(|cell| {
            matches!(
                cell.to_string().trim().to_lowercase().as_str(),
                "date" | "row_label"
            )
        });
        let event_row = if template {
            label_index.and_then(|index| {
                sheet[header_index + 1..].iter().find(|row| {
                    row.get(index).is_some_and(|v| {
                        matches!(
                            v.to_string().trim().to_lowercase().as_str(),
                            "phase" | "event" | "type"
                        )
                    })
                })
            })
        } else {
            None
        };
        let event_columns: Vec<usize> = dates
            .keys()
            .copied()
            .filter(|index| {
                event_row.and_then(|row| row.get(*index)).is_some_and(|v| {
                    matches!(
                        v.to_string().trim().to_lowercase().as_str(),
                        "meet" | "competition" | "comp" | "event"
                    )
                })
            })
            .collect();
        let first_date = dates.values().min().copied();
        let headers: Vec<String> = header
            .iter()
            .enumerate()
            .map(|(index, cell)| {
                if let (Some(day), Some(first)) = (dates.get(&index), first_date) {
                    if !event_columns.contains(&index) {
                        return format!(
                            "week_{}",
                            day.signed_duration_since(first).num_days() / 7 + 1
                        );
                    }
                }
                if template && cell.to_string().trim().eq_ignore_ascii_case("date") {
                    return "row_label".into();
                }
                if matches!(cell, Data::Empty) {
                    format!("col_{index}")
                } else {
                    cell.to_string().trim().to_owned()
                }
            })
            .collect();
        let mut last_day = Value::Null;
        for cells in &sheet[header_index + 1..] {
            let mut row = Map::new();
            row.insert(
                "_sheet".into(),
                json!(
                    week.map(|w| format!("Week {w}"))
                        .unwrap_or_else(|| name.clone())
                ),
            );
            if let Some(week) = week {
                row.insert("week_number".into(), json!(week));
            }
            let mut has_data = false;
            for (index, cell) in cells.iter().enumerate().take(headers.len()) {
                if event_columns.contains(&index) {
                    continue;
                }
                let cell = value(cell);
                if template
                    && headers[index].to_lowercase().contains("date")
                    && cell.as_str().and_then(date).is_some()
                {
                    continue;
                }
                has_data |= !cell.is_null() && cell.as_str().is_none_or(|s| !s.trim().is_empty());
                row.insert(headers[index].clone(), cell);
            }
            if template && row.contains_key("day") {
                let day = &row["day"];
                if !day.is_null() && day != "" {
                    last_day = day.clone();
                }
                row.insert("day".into(), last_day.clone());
            }
            if has_data {
                rows.push(Value::Object(row));
            }
        }
    }
    Ok((rows, headings))
}

fn normalize_dates(rows: &mut [Value]) {
    let date_key = |key: &str| {
        let key = key.to_lowercase();
        key.contains("date")
            && !["meet", "competition", "comp", "event"]
                .iter()
                .any(|s| key.contains(s))
    };
    let first = rows
        .iter()
        .filter_map(Value::as_object)
        .flat_map(|row| row.iter())
        .filter(|(key, _)| date_key(key))
        .filter_map(|(_, v)| v.as_str().and_then(date))
        .min();
    let date_pattern =
        Regex::new(r"\b\d{4}-\d{2}-\d{2}(?:[T ][0-9:.+Z-]+)?\b").expect("valid pattern");
    for row in rows.iter_mut().filter_map(Value::as_object_mut) {
        let original = std::mem::take(row);
        for (key, mut v) in original {
            if date_key(&key) {
                if let (Some(day), Some(first)) = (v.as_str().and_then(date), first) {
                    row.insert(
                        "_relative_week".into(),
                        json!(day.signed_duration_since(first).num_days() / 7 + 1),
                    );
                    row.insert("_day_of_week".into(), json!(day.format("%A").to_string()));
                } else if key.eq_ignore_ascii_case("date") {
                    row.insert("row_label".into(), v);
                }
                continue;
            }
            let normalized = key.to_lowercase().replace(['_', '-'], " ");
            if ["meet date", "competition date", "comp date", "event date"]
                .iter()
                .any(|s| normalized.contains(s))
                || v.as_str().and_then(date).is_some()
            {
                continue;
            }
            if let Some(s) = v.as_str() {
                v = json!(date_pattern.replace_all(s, "").to_string());
            }
            row.insert(key, v);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn csv_extracts_and_removes_calendar_dates_from_templates() {
        let source = STANDARD.encode(
            b"date,exercise,notes\n2026-09-01,Squat,Keep knees out\n2026-09-09,Bench,Brace\n",
        );
        let result = extract(&source, "test.csv", true).unwrap();
        assert_eq!(result.rows[0]["_relative_week"], 1);
        assert_eq!(result.rows[1]["_relative_week"], 2);
        assert_eq!(result.rows[0]["exercise"], "Squat");
        assert!(!result.rows[0].as_object().unwrap().contains_key("date"));
        assert!(result.file_hash.starts_with("sha256:"));
        assert_eq!(result.file_hash.len(), 23);
    }

    #[test]
    fn rejects_invalid_base64_and_workbooks() {
        assert!(extract("!", "test.csv", false).is_err());
        assert!(extract(&STANDARD.encode(b"not a workbook"), "test.xlsx", true).is_err());
    }

    #[test]
    fn extracts_workbook_title_week_and_carried_day() {
        let workbook = include_str!("week_test_data.txt");
        let result = extract(workbook, "program.xlsx", true).unwrap();
        assert!(result.headings["Week 1"].contains(&"Meet Prep".to_string()));
        assert_eq!(result.rows.len(), 2);
        assert_eq!(result.rows[0]["week_number"], 1);
        assert_eq!(result.rows[0]["exercise"], "Squat");
        assert_eq!(result.rows[1]["exercise"], "Bench");
        assert_eq!(result.rows[1]["day"], "Monday");
    }

    #[test]
    fn evaluates_uncached_xlsx_formulas_and_empty_numeric_cells() {
        let mut buf = Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            let files: &[(&str, &str)] = &[
                (
                    "[Content_Types].xml",
                    r#"<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>"#,
                ),
                (
                    "_rels/.rels",
                    r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
                ),
                (
                    "xl/workbook.xml",
                    r#"<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Block" sheetId="1" r:id="rId1"/><sheet name="Week 1" sheetId="2" r:id="rId2"/></sheets></workbook>"#,
                ),
                (
                    "xl/_rels/workbook.xml.rels",
                    r#"<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="/xl/worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#,
                ),
                (
                    "xl/styles.xml",
                    r#"<?xml version="1.0" encoding="UTF-8"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#,
                ),
                (
                    "xl/worksheets/sheet1.xml",
                    r#"<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Sat</t></is></c><c r="B1" t="n"><v>212.5</v></c><c r="C1" t="inlineStr"><is><t>AMRAP</t></is></c><c r="D1" t="n"></c></row></sheetData></worksheet>"#,
                ),
                (
                    "xl/worksheets/sheet2.xml",
                    r#"<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>day</t></is></c><c r="B1" t="inlineStr"><is><t>lift</t></is></c><c r="C1" t="inlineStr"><is><t>weight (kg)</t></is></c><c r="D1" t="inlineStr"><is><t>reps</t></is></c></row><row r="2"><c r="A2"><f>Block!A1</f></c><c r="B2"><f>IF(C2="","","Squat")</f></c><c r="C2"><f>Block!B1</f></c><c r="D2"><f>IF(Block!D1&lt;&gt;"",6,Block!C1)</f></c></row></sheetData></worksheet>"#,
                ),
            ];
            for (path, body) in files {
                z.start_file(*path, opts).unwrap();
                std::io::Write::write_all(&mut z, body.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        let encoded = STANDARD.encode(buf.into_inner());
        let result = extract(&encoded, "peaking.xlsx", true).unwrap();
        let week_row = result
            .rows
            .iter()
            .find(|r| r.get("_sheet").and_then(Value::as_str) == Some("Week 1"))
            .expect("Week 1 row");
        assert_eq!(week_row["day"], "Sat");
        assert_eq!(week_row["lift"], "Squat");
        assert_eq!(week_row["weight (kg)"], 212.5);
        assert_eq!(week_row["reps"], "AMRAP");
    }
}
