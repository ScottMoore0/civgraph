use crate::records::hash::{push_js_string, stringify_sql_values};
use clap::Args;
use rayon::prelude::*;
use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use sha1::{Digest, Sha1};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Args)]
pub struct SitemapFingerprintArgs {
    /// Path to records SQLite database.
    #[arg(long)]
    pub db: PathBuf,

    /// Path to fingerprint spec JSON exported from @civgraph/loader/record-fingerprints.mjs & @civgraph/schema.
    #[arg(long)]
    pub spec: PathBuf,

    /// Optional comma-separated list of Browse types to fingerprint (default: all in spec).
    #[arg(long)]
    pub types: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FingerprintPartSpec {
    pub sql: String,
    #[serde(rename = "hasParam", default)]
    pub has_param: bool,
    pub by: Option<String>,
    #[serde(rename = "readsVotes", default)]
    pub reads_votes: bool,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FingerprintTypeSpec {
    #[serde(rename = "type")]
    pub type_name: String,
    #[serde(rename = "keysSql")]
    pub keys_sql: Option<String>,
    #[serde(rename = "keysHasParam", default)]
    pub keys_has_param: bool,
    #[serde(rename = "isEntity", default)]
    pub is_entity: bool,
    #[serde(rename = "listSql")]
    pub list_sql: Option<String>,
    pub parts: Vec<FingerprintPartSpec>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct FingerprintSpecFile {
    pub sources: Vec<FingerprintTypeSpec>,
    /// Optional slug lists per type; if omitted for a type, fingerprints every key discovered from DB.
    #[serde(default)]
    pub slugs: HashMap<String, Vec<String>>,
}

#[derive(Debug, Serialize)]
pub struct TypeFingerprintOutput {
    pub fingerprints: HashMap<String, String>,
    #[serde(rename = "listFingerprint")]
    pub list_fingerprint: Option<String>,
    #[serde(rename = "emptyFingerprint")]
    pub empty_fingerprint: String,
}

#[derive(Debug, Serialize)]
pub struct SitemapFingerprintReport {
    pub types: HashMap<String, Option<TypeFingerprintOutput>>,
}

fn open_ro(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("failed opening {}: {e}", path.display()))
}

fn sql_key_to_string(v: &SqlValue) -> String {
    match v {
        SqlValue::Null => "null".to_string(),
        SqlValue::Integer(i) => i.to_string(),
        SqlValue::Real(f) => {
            let mut s = String::new();
            crate::records::hash::push_js_f64(*f, &mut s);
            s
        }
        SqlValue::Text(s) => s.clone(),
        SqlValue::Blob(_) => String::new(),
    }
}

/// Exact port of `fingerprintOf(digests)` from `packages/loader/src/record-fingerprints.mjs`:
/// `createHash('sha1').update(JSON.stringify(digests)).digest('hex').slice(0, 12)`
pub fn fingerprint_of(digests: &[&str]) -> String {
    let mut json = String::with_capacity(digests.len() * 44 + 2);
    json.push('[');
    for (i, d) in digests.iter().enumerate() {
        if i > 0 {
            json.push(',');
        }
        push_js_string(d, &mut json);
    }
    json.push(']');
    let hex_str = hex::encode(Sha1::digest(json.as_bytes()));
    hex_str[..12].to_string()
}

/// Exact port of `partDigests(db, part, type)` from `packages/loader/src/record-fingerprints.mjs`.
fn part_digests(
    db_path: &Path,
    sql: &str,
    has_param: bool,
    type_name: &str,
) -> Result<HashMap<String, String>, String> {
    let conn = open_ro(db_path)?;
    let mut stmt = conn.prepare(sql).map_err(|e| e.to_string())?;
    let col_count = stmt.column_count();
    let mut rows = if has_param {
        stmt.query([type_name]).map_err(|e| e.to_string())?
    } else {
        stmt.query([]).map_err(|e| e.to_string())?
    };

    let mut hashes: HashMap<String, Sha1> = HashMap::new();
    let mut vals: Vec<SqlValue> = Vec::with_capacity(col_count.saturating_sub(1));

    while let Some(r) = rows.next().map_err(|e| e.to_string())? {
        let k_val: SqlValue = r.get(0).map_err(|e| e.to_string())?;
        let key = sql_key_to_string(&k_val);
        vals.clear();
        for i in 1..col_count {
            vals.push(r.get::<_, SqlValue>(i).map_err(|e| e.to_string())?);
        }
        let mut line = stringify_sql_values(&vals);
        line.push('\n');
        hashes
            .entry(key)
            .or_insert_with(Sha1::new)
            .update(line.as_bytes());
    }

    Ok(hashes
        .into_iter()
        .map(|(k, h)| (k, hex::encode(h.finalize())))
        .collect())
}

fn lacks_votes(db_path: &Path) -> bool {
    let Ok(conn) = open_ro(db_path) else {
        return false;
    };
    conn.query_row(
        "SELECT value FROM dataset WHERE key = 'votes_from'",
        [],
        |r| r.get::<_, Option<String>>(0),
    )
    .ok()
    .flatten()
    .as_deref()
        == Some("none")
}

fn fingerprint_type(
    db_path: &Path,
    src: &FingerprintTypeSpec,
    requested_slugs: Option<&[String]>,
    no_votes: bool,
) -> Option<TypeFingerprintOutput> {
    if no_votes && src.parts.iter().any(|p| p.reads_votes) {
        return None;
    }

    // Load secondary keys mapping (slug -> { col -> value }) if keysSql is set.
    let mut key_map: HashMap<String, HashMap<String, Option<String>>> = HashMap::new();
    if let Some(ref ksql) = src.keys_sql {
        let conn = open_ro(db_path).ok()?;
        let mut stmt = conn.prepare(ksql).ok()?;
        let col_names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
        let slug_col = col_names.iter().position(|c| c == "slug")?;
        let mut rows = if src.keys_has_param {
            stmt.query([src.type_name.as_str()]).ok()?
        } else {
            stmt.query([]).ok()?
        };
        while let Some(r) = rows.next().ok()? {
            let slug_val: SqlValue = r.get(slug_col).ok()?;
            let slug = sql_key_to_string(&slug_val);
            let mut row_cols = HashMap::with_capacity(col_names.len());
            for (i, cname) in col_names.iter().enumerate() {
                let v: SqlValue = r.get(i).ok()?;
                let s = match v {
                    SqlValue::Null => None,
                    other => Some(sql_key_to_string(&other)),
                };
                row_cols.insert(cname.clone(), s);
            }
            key_map.insert(slug, row_cols);
        }
    }

    // Run all parts for this type in parallel!
    let digests_res: Result<Vec<HashMap<String, String>>, String> = src
        .parts
        .par_iter()
        .map(|part| part_digests(db_path, &part.sql, part.has_param, &src.type_name))
        .collect();
    let digests = digests_res.ok()?;

    // Determine which slugs to compute fingerprints for.
    let slugs: Vec<String> = if let Some(req) = requested_slugs {
        req.to_vec()
    } else {
        let mut set: HashSet<String> = HashSet::new();
        for k in key_map.keys() {
            set.insert(k.clone());
        }
        for (part, dmap) in src.parts.iter().zip(digests.iter()) {
            if part.by.is_none() {
                for k in dmap.keys() {
                    set.insert(k.clone());
                }
            }
        }
        set.into_iter().collect()
    };

    let empty_vec: Vec<&str> = vec![""; src.parts.len()];
    let empty_fingerprint = fingerprint_of(&empty_vec);

    let fingerprints: HashMap<String, String> = slugs
        .par_iter()
        .map(|slug| {
            let mut part_hexes: Vec<&str> = Vec::with_capacity(src.parts.len());
            for (part, dmap) in src.parts.iter().zip(digests.iter()) {
                let lookup_key: Option<&str> = match part.by {
                    Some(ref col) => key_map
                        .get(slug)
                        .and_then(|row| row.get(col))
                        .and_then(|opt| opt.as_deref()),
                    None => Some(slug.as_str()),
                };
                let hex_val = lookup_key
                    .and_then(|k| dmap.get(k))
                    .map(|s| s.as_str())
                    .unwrap_or("");
                part_hexes.push(hex_val);
            }
            (slug.clone(), fingerprint_of(&part_hexes))
        })
        .collect();

    let list_fingerprint = if src.is_entity {
        let list_sql = src.list_sql.as_deref()?;
        let list_map = part_digests(db_path, list_sql, true, &src.type_name).ok()?;
        let d = list_map.get("list").map(|s| s.as_str()).unwrap_or("");
        Some(fingerprint_of(&[d]))
    } else {
        None
    };

    Some(TypeFingerprintOutput {
        fingerprints,
        list_fingerprint,
        empty_fingerprint,
    })
}

pub fn run(args: SitemapFingerprintArgs) -> Result<(), String> {
    let spec: FingerprintSpecFile = serde_json::from_str(
        &fs::read_to_string(&args.spec)
            .map_err(|e| format!("failed reading spec {}: {e}", args.spec.display()))?,
    )
    .map_err(|e| format!("failed parsing spec JSON: {e}"))?;

    let only: HashSet<String> = args
        .types
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let no_votes = lacks_votes(&args.db);

    let active_sources: Vec<&FingerprintTypeSpec> = spec
        .sources
        .iter()
        .filter(|s| only.is_empty() || only.contains(&s.type_name))
        .collect();

    let computed: Vec<(String, Option<TypeFingerprintOutput>)> = active_sources
        .par_iter()
        .map(|src| {
            let req = spec.slugs.get(&src.type_name).map(|v| v.as_slice());
            (
                src.type_name.clone(),
                fingerprint_type(&args.db, src, req, no_votes),
            )
        })
        .collect();

    let report = SitemapFingerprintReport {
        types: computed.into_iter().collect(),
    };
    println!(
        "{}",
        serde_json::to_string(&report).map_err(|e| e.to_string())?
    );
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fingerprint_of_matches_node_sha1_12() {
        let fp = fingerprint_of(&["", ""]);
        assert_eq!(fp.len(), 12);
        // SHA-1 of `["",""]` = first 12 hex digits
        let expected = &hex::encode(Sha1::digest(b"[\"\",\"\"]"))[..12];
        assert_eq!(fp, expected);
    }
}
