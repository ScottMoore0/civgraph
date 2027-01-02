use base64::engine::general_purpose::STANDARD as BASE64_STANDARD;
use base64::Engine;
use rusqlite::types::Value as SqlValue;
use serde::Deserialize;
use sha1::{Digest, Sha1};
use std::collections::HashMap;

#[derive(Debug, Clone, Deserialize)]
pub struct ColumnSpec {
    pub name: String,
    #[serde(rename = "type")]
    pub col_type: String,
    #[serde(rename = "notNull", default)]
    #[allow(dead_code)]
    pub not_null: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct StableOrderSpec {
    pub sort: Vec<String>,
    #[serde(default)]
    pub group: Vec<String>,
    pub identity: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct VolatileJsonSpec {
    pub column: String,
    #[serde(rename = "defaultKeys", default)]
    pub default_keys: Vec<String>,
    #[serde(rename = "byName", default)]
    pub by_name: HashMap<String, Vec<String>>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct TableSpec {
    pub name: String,
    pub pk: Vec<String>,
    pub columns: Vec<ColumnSpec>,
    #[serde(default)]
    pub hashed: bool,
    #[serde(rename = "stableOrder")]
    pub stable_order: Option<StableOrderSpec>,
    #[serde(rename = "volatileJson")]
    pub volatile_json: Option<VolatileJsonSpec>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct SchemaSpecFile {
    pub tables: Vec<TableSpec>,
}

impl TableSpec {
    pub fn value_columns(&self) -> Vec<String> {
        self.columns
            .iter()
            .map(|c| c.name.clone())
            .filter(|n| n != "row_hash" && n != "row_hash_n")
            .collect()
    }
}

/// Exact ECMAScript `Number::toString` (ECMA-262 §6.1.6.1.20) for finite f64 using ryu shortest digits.
pub fn push_js_f64(val: f64, out: &mut String) {
    if !val.is_finite() {
        out.push_str("null");
        return;
    }
    if val == 0.0 {
        out.push('0');
        return;
    }
    if val.is_sign_negative() {
        out.push('-');
    }
    let abs = val.abs();
    // Fast path for exact safe integers (the common case for SQLite REAL/INTEGER values).
    if abs.fract() == 0.0 && abs < 9_007_199_254_740_992.0 {
        use std::fmt::Write;
        let _ = write!(out, "{}", abs as u64);
        return;
    }

    let mut buf = ryu::Buffer::new();
    let s = buf.format_finite(abs);

    // Parse ryu output into (significant digits without trailing zeros, base-10 exponent n where
    // 10^(n-1) <= abs < 10^n).
    let (mantissa, exp_part) = match s.find(['e', 'E']) {
        Some(idx) => (&s[..idx], s[idx + 1..].parse::<i32>().unwrap_or(0)),
        None => (s, 0),
    };

    let mut digits = Vec::with_capacity(mantissa.len());
    let mut dot_pos: Option<usize> = None;
    for b in mantissa.bytes() {
        if b == b'.' {
            dot_pos = Some(digits.len());
        } else {
            digits.push(b);
        }
    }
    let int_digits = dot_pos.unwrap_or(digits.len()) as i32;

    // Strip leading zeros to find first significant digit.
    let first_nz = digits.iter().position(|&b| b != b'0').unwrap_or(digits.len());
    let n = int_digits - (first_nz as i32) + exp_part;
    let mut sig = &digits[first_nz..];
    while sig.last() == Some(&b'0') {
        sig = &sig[..sig.len() - 1];
    }
    let k = sig.len() as i32;

    if k <= n && n <= 21 {
        for &b in sig {
            out.push(b as char);
        }
        for _ in 0..(n - k) {
            out.push('0');
        }
    } else if 0 < n && n <= 21 {
        let split = n as usize;
        for &b in &sig[..split] {
            out.push(b as char);
        }
        out.push('.');
        for &b in &sig[split..] {
            out.push(b as char);
        }
    } else if -6 < n && n <= 0 {
        out.push_str("0.");
        for _ in 0..(-n) {
            out.push('0');
        }
        for &b in sig {
            out.push(b as char);
        }
    } else if k == 1 {
        out.push(sig[0] as char);
        out.push('e');
        let e = n - 1;
        if e >= 0 {
            out.push('+');
        }
        use std::fmt::Write;
        let _ = write!(out, "{e}");
    } else {
        out.push(sig[0] as char);
        out.push('.');
        for &b in &sig[1..] {
            out.push(b as char);
        }
        out.push('e');
        let e = n - 1;
        if e >= 0 {
            out.push('+');
        }
        use std::fmt::Write;
        let _ = write!(out, "{e}");
    }
}

/// Push a JSON-escaped string identical to V8 `JSON.stringify(str)`.
pub fn push_js_string(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                use std::fmt::Write;
                let _ = write!(out, "\\u{:04x}", c as u32);
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

/// Serialize a `serde_json::Value` with JS-identical number formatting (no `1.0` for whole floats!).
pub fn push_js_json_value(v: &serde_json::Value, out: &mut String) {
    match v {
        serde_json::Value::Null => out.push_str("null"),
        serde_json::Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                use std::fmt::Write;
                let _ = write!(out, "{i}");
            } else if let Some(u) = n.as_u64() {
                use std::fmt::Write;
                let _ = write!(out, "{u}");
            } else if let Some(f) = n.as_f64() {
                push_js_f64(f, out);
            } else {
                out.push_str(&n.to_string());
            }
        }
        serde_json::Value::String(s) => push_js_string(s, out),
        serde_json::Value::Array(arr) => {
            out.push('[');
            for (i, elem) in arr.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                push_js_json_value(elem, out);
            }
            out.push(']');
        }
        serde_json::Value::Object(map) => {
            out.push('{');
            for (i, (k, val)) in map.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                push_js_string(k, out);
                out.push(':');
                push_js_json_value(val, out);
            }
            out.push('}');
        }
    }
}

/// Push a SQLite value formatted identically to `JSON.stringify(val)` in Node `db.mjs`.
pub fn push_sql_value_json(v: &SqlValue, out: &mut String) {
    match v {
        SqlValue::Null => out.push_str("null"),
        SqlValue::Integer(i) => {
            use std::fmt::Write;
            let _ = write!(out, "{i}");
        }
        SqlValue::Real(f) => push_js_f64(*f, out),
        SqlValue::Text(s) => push_js_string(s, out),
        SqlValue::Blob(b) => {
            // Node Buffer/Uint8Array JSON.stringify rarely occurs in Civgraph text/int tables.
            out.push('{');
            for (i, byte) in b.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                use std::fmt::Write;
                let _ = write!(out, "\"{i}\":{byte}");
            }
            out.push('}');
        }
    }
}

pub fn stringify_sql_values(values: &[SqlValue]) -> String {
    let mut out = String::with_capacity(values.len() * 16 + 2);
    out.push('[');
    for (i, v) in values.iter().enumerate() {
        if i > 0 {
            out.push(',');
        }
        push_sql_value_json(v, &mut out);
    }
    out.push(']');
    out
}

/// Exact port of `packages/loader/src/db.mjs` `hashValues(spec, row, values, valueColumns)`.
pub fn apply_volatile_json(
    spec: &TableSpec,
    value_columns: &[String],
    values: &[SqlValue],
) -> Vec<SqlValue> {
    let Some(ref v) = spec.volatile_json else {
        return values.to_vec();
    };
    let Some(col_idx) = value_columns.iter().position(|c| c == &v.column) else {
        return values.to_vec();
    };
    let SqlValue::Text(ref text) = values[col_idx] else {
        return values.to_vec();
    };

    // Determine keys for this row (by `name` column if present in `byName`, else `defaultKeys`).
    let row_name = value_columns
        .iter()
        .position(|c| c == "name")
        .and_then(|i| match &values[i] {
            SqlValue::Text(s) => Some(s.as_str()),
            _ => None,
        });

    let keys: &[String] = row_name
        .and_then(|n| v.by_name.get(n))
        .map(|k| k.as_slice())
        .unwrap_or(&v.default_keys);

    if !keys.iter().any(|k| text.contains(&format!("\"{k}\""))) {
        return values.to_vec();
    }

    let Ok(mut doc) = serde_json::from_str::<serde_json::Value>(text) else {
        return values.to_vec();
    };
    let Some(obj) = doc.as_object_mut() else {
        return values.to_vec();
    };
    for k in keys {
        obj.shift_remove(k);
    }
    let mut rendered = String::with_capacity(text.len());
    push_js_json_value(&doc, &mut rendered);
    let mut out = values.to_vec();
    out[col_idx] = SqlValue::Text(rendered);
    out
}

/// Exact port of `packages/loader/src/db.mjs` `rowHash(values)` -> `(sha1_hex, first_8_hex_u32_as_i64)`.
pub fn row_hash(values: &[SqlValue]) -> (String, i64) {
    let json = stringify_sql_values(values);
    let digest = Sha1::digest(json.as_bytes());
    let hex_str = hex::encode(digest);
    let n = u32::from_be_bytes([digest[0], digest[1], digest[2], digest[3]]) as i64;
    (hex_str, n)
}

/// Exact port of `packages/loader/src/stable-order.mjs` `idOf(values)` -> SHA-1 base64.
pub fn id_of(values: &[SqlValue]) -> String {
    let json = stringify_sql_values(values);
    let digest = Sha1::digest(json.as_bytes());
    BASE64_STANDARD.encode(digest)
}

/// Convert a JS-style f64 sort key to SQLite Value (Integer if exact i64, else Real).
pub fn f64_to_sql_value(v: f64) -> SqlValue {
    if v.fract() == 0.0 && v >= (i64::MIN as f64) && v <= (i64::MAX as f64) {
        SqlValue::Integer(v as i64)
    } else {
        SqlValue::Real(v)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn js_f64_formatting_matches_v8() {
        let cases = [
            (0.0, "0"),
            (-0.0, "0"),
            (1.0, "1"),
            (-42.0, "-42"),
            (0.5, "0.5"),
            (1.0 / 512.0, "0.001953125"),
            (1e-6, "0.000001"),
            (1e-7, "1e-7"),
            (1e20, "100000000000000000000"),
            (1e21, "1e+21"),
            (f64::NAN, "null"),
            (f64::INFINITY, "null"),
        ];
        for (val, expected) in cases {
            let mut s = String::new();
            push_js_f64(val, &mut s);
            assert_eq!(s, expected, "for {val}");
        }
    }

    #[test]
    fn row_hash_matches_node_sha1() {
        let vals = vec![
            SqlValue::Text("hello".to_string()),
            SqlValue::Integer(42),
            SqlValue::Real(1.0),
            SqlValue::Real(0.5),
            SqlValue::Null,
        ];
        let json = stringify_sql_values(&vals);
        assert_eq!(json, r#"["hello",42,1,0.5,null]"#);
        let (h, hn) = row_hash(&vals);
        assert_eq!(h.len(), 40);
        assert_eq!(hn, i64::from_str_radix(&h[..8], 16).unwrap());
    }

    #[test]
    fn volatile_json_preserves_key_order_and_strips_stamps() {
        let mut by_name = HashMap::new();
        by_name.insert(
            "graph/manifest.json".to_string(),
            vec!["generatedAt".to_string(), "inputs".to_string()],
        );
        let spec = TableSpec {
            name: "documents".to_string(),
            pk: vec!["name".to_string()],
            columns: vec![
                ColumnSpec {
                    name: "name".to_string(),
                    col_type: "TEXT".to_string(),
                    not_null: true,
                },
                ColumnSpec {
                    name: "body".to_string(),
                    col_type: "TEXT".to_string(),
                    not_null: true,
                },
            ],
            hashed: true,
            stable_order: None,
            volatile_json: Some(VolatileJsonSpec {
                column: "body".to_string(),
                default_keys: vec!["generatedAt".to_string()],
                by_name,
            }),
        };
        let cols = spec.value_columns();
        let vals = vec![
            SqlValue::Text("graph/manifest.json".to_string()),
            SqlValue::Text(
                r#"{"z":1,"generatedAt":"2026-01-01","a":2,"inputs":{"x":"y"}}"#.to_string(),
            ),
        ];
        let stripped = apply_volatile_json(&spec, &cols, &vals);
        assert_eq!(
            stripped[1],
            SqlValue::Text(r#"{"z":1,"a":2}"#.to_string())
        );
    }
}
