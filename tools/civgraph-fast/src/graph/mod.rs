use crate::records::hash::{push_js_json_value, row_hash};
use clap::Args;
use rayon::prelude::*;
use regex::Regex;
use rusqlite::types::Value as SqlValue;
use rusqlite::Connection;
use serde::de::{DeserializeSeed, IgnoredAny, MapAccess, SeqAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Map as JsonMap, Value as JsonValue};
use sha2::{Digest, Sha256};
use std::cmp::Ordering;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::fs::{self, File};
use std::io::BufReader;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use unicode_normalization::UnicodeNormalization;

const ENTITY_SHARD_SIZE: usize = 5000;
const COMPACT_REFERENCE_LIMIT: usize = 3;
const COMPACT_DESCRIPTION_LIMIT: usize = 600;
const RELATED_CAP: usize = 1000;

const TYPE_PERSON: &str = "cg:entity-type:person";
const TYPE_PARTY: &str = "cg:entity-type:political-party";
const TYPE_BODY: &str = "cg:entity-type:elected-body";
const TYPE_OFFICE: &str = "cg:entity-type:office";
const TYPE_ELECTION: &str = "cg:entity-type:election";
const TYPE_CONTEST: &str = "cg:entity-type:contest";
const TYPE_CANDIDATURE: &str = "cg:entity-type:candidature";
const TYPE_MAP_LAYER: &str = "cg:entity-type:map-layer";
const TYPE_FEATURE_GROUP: &str = "cg:entity-type:feature-group";
const TYPE_GEOGRAPHIC_FEATURE: &str = "cg:entity-type:geographic-feature";
const TYPE_SOURCE_FILE: &str = "cg:entity-type:source-file";
const TYPE_PROVIDER: &str = "cg:entity-type:provider";
const TYPE_SOURCE: &str = "cg:entity-type:source";
const TYPE_REGISTER_RECORD: &str = "cg:entity-type:register-record";
const TYPE_REGISTER_INTEREST: &str = "cg:entity-type:register-interest";
const TYPE_MAP_CATEGORY: &str = "cg:entity-type:map-category";
const TYPE_DATE_YEAR: &str = "cg:entity-type:date-year";
const TYPE_DATE_MONTH: &str = "cg:entity-type:date-month";

const PROP_INSTANCE_OF: &str = "cg:property:instance-of";
const PROP_NAME: &str = "cg:property:name";
const PROP_ELECTED_BODY: &str = "cg:property:elected-body";
const PROP_POLITICAL_OFFICE: &str = "cg:property:political-office";
const PROP_MEMBER_OF_PARTY: &str = "cg:property:member-of-political-party";
const PROP_STOOD_IN_ELECTION: &str = "cg:property:stood-in-election";
const PROP_HAS_CONTEST: &str = "cg:property:has-contest";
const PROP_CONTEST_IN_ELECTION: &str = "cg:property:contest-in-election";
const PROP_HAS_CANDIDATURE: &str = "cg:property:has-candidature";
const PROP_CANDIDATE: &str = "cg:property:candidate";
const PROP_CONTEST: &str = "cg:property:contest";
const PROP_APPEARED_IN_ELECTION: &str = "cg:property:appeared-in-election";
const PROP_REGISTER_RECORD: &str = "cg:property:register-record";
const PROP_DECLARED_INTEREST: &str = "cg:property:declared-interest";
const PROP_INTEREST_CATEGORY: &str = "cg:property:interest-category";
const PROP_SOURCE: &str = "cg:property:source";
const PROP_SOURCE_FILE: &str = "cg:property:source-file";
const PROP_DOWNLOAD: &str = "cg:property:download";
const PROP_PROVIDER: &str = "cg:property:provider";
const PROP_FILE_FORMAT: &str = "cg:property:file-format";
const PROP_URL: &str = "cg:property:url";
const PROP_INTERACTIVE_URL: &str = "cg:property:interactive-url";
const PROP_MAP_CATEGORY: &str = "cg:property:map-category";
const PROP_FEATURE_IN_LAYER: &str = "cg:property:feature-in-layer";
const PROP_HAS_FEATURE: &str = "cg:property:has-feature";
const PROP_RELATED_ELECTION: &str = "cg:property:related-election";
const PROP_FEATURE_COUNT: &str = "cg:property:feature-count";
const PROP_BOUNDING_BOX: &str = "cg:property:bounding-box";
const PROP_SPATIAL_INDEX: &str = "cg:property:spatial-index";
const PROP_SOURCE_KIND: &str = "cg:property:source-kind";
const PROP_INTEREST_TEXT: &str = "cg:property:interest-text";
const PROP_NIL_RETURN: &str = "cg:property:nil-return";
const PROP_CANDIDATURE_STATUS: &str = "cg:property:candidature-status";
const PROP_ELECTED: &str = "cg:property:elected";
const PROP_FIRST_PREF_VOTES: &str = "cg:property:first-preference-votes";
const PROP_VOTES: &str = "cg:property:votes";
const PROP_SEATS: &str = "cg:property:seats";
const PROP_STOOD: &str = "cg:property:stood";
const PROP_VOTE_SHARE: &str = "cg:property:vote-share";
const PROP_SOURCE_ROW_COUNT: &str = "cg:property:source-row-count";
const PROP_EXTRACTION_CONFIDENCE: &str = "cg:property:extraction-confidence";
const PROP_DATE: &str = "cg:property:date";
const PROP_YEAR: &str = "cg:property:year";
const PROP_CONSTITUENCY: &str = "cg:property:constituency";
const PROP_JURISDICTION: &str = "cg:property:jurisdiction";
const PROP_SAME_AS: &str = "cg:property:same-as";

const MONTH_NAMES: [&str; 13] = [
    "",
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

#[derive(Args)]
pub struct GraphBuildArgs {
    /// Browse directory containing Browse JSON indexes & shards (e.g. tmp/records/browse).
    #[arg(long)]
    pub input: Option<PathBuf>,

    /// Existing built semantic graph directory (ingest-graph.mjs parity mode).
    #[arg(long)]
    pub from_graph_dir: Option<PathBuf>,

    /// Destination SQLite database path (creates graph_* tables if absent).
    #[arg(long)]
    pub output_db: PathBuf,

    /// Optional registry directory containing graph-entity-types.json & graph-properties.json.
    #[arg(long)]
    pub registry_dir: Option<PathBuf>,

    /// Optional JSON file listing excluded source ID prefixes.
    #[arg(long)]
    pub exclude_sources: Option<PathBuf>,

    /// Optional JSON file listing non-party labels.
    #[arg(long)]
    pub not_a_party: Option<PathBuf>,

    /// Replace existing rows in graph_* tables before writing.
    #[arg(long, default_value_t = true)]
    pub replace: bool,
}

#[derive(Debug, Serialize)]
pub struct GraphBuildReport {
    pub mode: String,
    pub counts: GraphCounts,
}

#[derive(Debug, Serialize, Default)]
pub struct GraphCounts {
    pub graph_entities: usize,
    pub graph_browse_keys: usize,
    pub graph_statements: usize,
    pub graph_reverse: usize,
    pub graph_source_statements: usize,
}

// ------------------------------------------------------------------ Text & ID helpers

/// Exact port of `slugify` in `packages/core/src/format.js`.
pub fn slugify(value: &str) -> String {
    let mut folded = String::with_capacity(value.len());
    for ch in value.nfkd() {
        let code = ch as u32;
        if (0x0300..=0x036f).contains(&code) {
            continue;
        }
        for lc in ch.to_lowercase() {
            if lc == '&' {
                folded.push_str(" and ");
            } else {
                folded.push(lc);
            }
        }
    }
    let mut out = String::with_capacity(folded.len());
    let mut prev_dash = true;
    for ch in folded.chars() {
        if ch.is_ascii_lowercase() || ch.is_ascii_digit() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash {
            out.push('-');
            prev_dash = true;
        }
    }
    while out.ends_with('-') {
        out.pop();
    }
    if out.is_empty() {
        "entry".to_string()
    } else {
        out
    }
}

/// Exact port of `foldSearchText` in `packages/core/src/format.js`.
pub fn fold_search_text(value: &str) -> String {
    static BYE_RE: OnceLock<Regex> = OnceLock::new();
    let bye_re = BYE_RE.get_or_init(|| Regex::new(r"(?-u)\bbye([- ]election)").unwrap());
    let mut out = String::with_capacity(value.len());
    for ch in value.nfkd() {
        let code = ch as u32;
        if (0x0300..=0x036f).contains(&code) {
            continue;
        }
        let mapped = match ch {
            '\u{2018}' | '\u{2019}' | '`' => '\'',
            other => other,
        };
        for lc in mapped.to_lowercase() {
            out.push(lc);
        }
    }
    bye_re.replace_all(&out, "by$1").into_owned()
}

pub fn short_hash(value: &str, length: usize) -> String {
    let hex_str = hex::encode(Sha256::digest(value.as_bytes()));
    hex_str[..length.min(hex_str.len())].to_string()
}

pub fn make_entity_id(prefix: &str, key: &str) -> String {
    let slug = slugify(if key.is_empty() { prefix } else { key });
    if slug.len() > 96 {
        format!("cg:{prefix}:{}-{}", &slug[..72], short_hash(&slug, 12))
    } else {
        format!("cg:{prefix}:{slug}")
    }
}

fn clean_text(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut in_ws = true;
    for ch in value.chars() {
        if ch.is_whitespace() {
            if !in_ws {
                out.push(' ');
                in_ws = true;
            }
        } else {
            out.push(ch);
            in_ws = false;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

fn truncate_text(value: &str, max_len: usize) -> String {
    let text = clean_text(value);
    if max_len == 0 || text.chars().count() <= max_len {
        return text;
    }
    let head: String = text.chars().take(max_len.saturating_sub(1)).collect();
    format!("{}...", head.trim())
}

fn normalize_key(value: &str) -> String {
    clean_text(value).to_lowercase()
}

fn normalize_name(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    let mut prev_sp = true;
    for ch in clean_text(value).to_lowercase().chars() {
        if ch.is_alphanumeric() {
            out.push(ch);
            prev_sp = false;
        } else if !prev_sp {
            out.push(' ');
            prev_sp = true;
        }
    }
    if out.ends_with(' ') {
        out.pop();
    }
    out
}

/// Zero-allocation fast-path English collation comparison for ASCII strings, with NFKD fallback.
pub fn en_cmp(a: &str, b: &str) -> Ordering {
    #[inline]
    fn ascii_key(byte: u8) -> (u8, u8) {
        let lc = byte.to_ascii_lowercase();
        let cls = if lc.is_ascii_lowercase() {
            2u8
        } else if lc.is_ascii_digit() {
            1u8
        } else {
            0u8
        };
        (cls, lc)
    }

    if a.is_ascii() && b.is_ascii() {
        for (&ba, &bb) in a.as_bytes().iter().zip(b.as_bytes().iter()) {
            let ka = ascii_key(ba);
            let kb = ascii_key(bb);
            if ka != kb {
                return ka.cmp(&kb);
            }
        }
        match a.len().cmp(&b.len()) {
            Ordering::Equal => {
                // Secondary: lowercase before uppercase
                for (&ba, &bb) in a.as_bytes().iter().zip(b.as_bytes().iter()) {
                    if ba != bb {
                        let a_up = ba.is_ascii_uppercase();
                        let b_up = bb.is_ascii_uppercase();
                        if a_up != b_up {
                            return a_up.cmp(&b_up);
                        }
                        return ba.cmp(&bb);
                    }
                }
                Ordering::Equal
            }
            other => other,
        }
    } else {
        fn nfkd_keys(s: &str) -> Vec<(u8, u32)> {
            let mut out = Vec::with_capacity(s.len());
            for ch in s.nfkd() {
                let code = ch as u32;
                if (0x0300..=0x036f).contains(&code) {
                    continue;
                }
                let lc = ch.to_lowercase().next().unwrap_or(ch);
                let cls = if lc.is_alphabetic() {
                    2u8
                } else if lc.is_ascii_digit() {
                    1u8
                } else {
                    0u8
                };
                out.push((cls, lc as u32));
            }
            out
        }
        match nfkd_keys(a).cmp(&nfkd_keys(b)) {
            Ordering::Equal => a.cmp(b),
            other => other,
        }
    }
}

fn json_to_js_string(v: &JsonValue) -> String {
    let mut s = String::new();
    push_js_json_value(v, &mut s);
    s
}

fn compact_map(map: JsonMap<String, JsonValue>) -> JsonMap<String, JsonValue> {
    let mut out = JsonMap::new();
    for (k, v) in map {
        let drop = match &v {
            JsonValue::Null => true,
            JsonValue::String(s) => s.is_empty(),
            JsonValue::Array(a) => a.is_empty(),
            JsonValue::Object(o) => o.is_empty(),
            _ => false,
        };
        if !drop {
            out.insert(k, v);
        }
    }
    out
}

fn val_str(v: &JsonValue, key: &str) -> String {
    match v.get(key) {
        Some(JsonValue::String(s)) => s.clone(),
        Some(JsonValue::Number(n)) => n.to_string(),
        _ => String::new(),
    }
}

fn val_opt_str(v: &JsonValue, key: &str) -> Option<String> {
    let s = val_str(v, key);
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

fn ensure_graph_schema(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        PRAGMA journal_mode = OFF;
        PRAGMA synchronous = OFF;
        PRAGMA foreign_keys = OFF;
        PRAGMA temp_store = FILE;
        PRAGMA cache_size = -16000;
        PRAGMA temp.cache_size = -16000;
        CREATE TABLE IF NOT EXISTS graph_entities (
            entity_id TEXT NOT NULL,
            shard INTEGER NOT NULL,
            ord INTEGER NOT NULL,
            slug TEXT,
            label TEXT,
            label_norm TEXT,
            entity TEXT NOT NULL,
            summary TEXT,
            search TEXT,
            row_hash TEXT NOT NULL,
            row_hash_n INTEGER NOT NULL,
            PRIMARY KEY (entity_id)
        );
        CREATE INDEX IF NOT EXISTS graph_entities_shard ON graph_entities(shard, ord);
        CREATE INDEX IF NOT EXISTS graph_entities_slug ON graph_entities(slug);
        CREATE INDEX IF NOT EXISTS graph_entities_label ON graph_entities(label_norm);

        CREATE TABLE IF NOT EXISTS graph_browse_keys (
            browse_key TEXT NOT NULL,
            entity_id TEXT NOT NULL,
            row_hash TEXT NOT NULL,
            row_hash_n INTEGER NOT NULL,
            PRIMARY KEY (browse_key)
        );

        CREATE TABLE IF NOT EXISTS graph_statements (
            subject_id TEXT NOT NULL,
            ord INTEGER NOT NULL,
            statement_id TEXT,
            property_id TEXT,
            statement TEXT NOT NULL,
            row_hash TEXT NOT NULL,
            row_hash_n INTEGER NOT NULL,
            PRIMARY KEY (subject_id, ord)
        );

        CREATE TABLE IF NOT EXISTS graph_reverse (
            entity_id TEXT NOT NULL,
            ord INTEGER NOT NULL,
            item TEXT NOT NULL,
            row_hash TEXT NOT NULL,
            row_hash_n INTEGER NOT NULL,
            PRIMARY KEY (entity_id, ord)
        );

        CREATE TABLE IF NOT EXISTS graph_source_statements (
            source_id TEXT NOT NULL,
            ord INTEGER NOT NULL,
            item TEXT NOT NULL,
            row_hash TEXT NOT NULL,
            row_hash_n INTEGER NOT NULL,
            PRIMARY KEY (source_id, ord)
        );
        ",
    )
    .map_err(|e| format!("failed creating graph schema: {e}"))
}

fn clear_graph_tables(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        DELETE FROM graph_entities;
        DELETE FROM graph_browse_keys;
        DELETE FROM graph_statements;
        DELETE FROM graph_reverse;
        DELETE FROM graph_source_statements;
        ",
    )
    .map_err(|e| format!("failed clearing graph tables: {e}"))
}

// ------------------------------------------------------------------ Mode 1: Direct shard ingest (100% ingest-graph.mjs parity)

fn sorted_json_files(dir: &Path) -> Result<Vec<PathBuf>, String> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut files: Vec<PathBuf> = fs::read_dir(dir)
        .map_err(|e| format!("failed reading {}: {e}", dir.display()))?
        .filter_map(Result::ok)
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|s| s.to_str()) == Some("json"))
        .collect();
    files.sort_by(|a, b| {
        a.file_name()
            .and_then(|s| s.to_str())
            .cmp(&b.file_name().and_then(|s| s.to_str()))
    });
    Ok(files)
}

fn parse_json_files_parallel(files: &[PathBuf]) -> Result<Vec<(String, JsonValue)>, String> {
    files
        .par_iter()
        .map(|p| {
            let name = p
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_string();
            let raw = fs::read_to_string(p)
                .map_err(|e| format!("failed reading {}: {e}", p.display()))?;
            let val: JsonValue = serde_json::from_str(&raw)
                .map_err(|e| format!("failed parsing {}: {e}", p.display()))?;
            Ok((name, val))
        })
        .collect()
}

fn read_json_optional(path: &Path) -> Option<JsonValue> {
    let raw = fs::read_to_string(path).ok()?;
    serde_json::from_str(&raw).ok()
}

fn run_from_graph_dir(
    graph_dir: &Path,
    output_db: &Path,
    replace: bool,
) -> Result<GraphBuildReport, String> {
    if let Some(parent) = output_db.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let mut conn = Connection::open(output_db).map_err(|e| e.to_string())?;
    ensure_graph_schema(&conn)?;
    if replace {
        clear_graph_tables(&conn)?;
    }

    let idx = graph_dir.join("indexes");

    // 1. Load lookup/entity and entity-search in bounded batches.
    let lookup_entity_files = sorted_json_files(&idx.join("lookup").join("entity"))?;
    let mut lookup_entry: HashMap<String, JsonMap<String, JsonValue>> = HashMap::new();
    for chunk in lookup_entity_files.chunks(32) {
        let lookup_entity_docs = parse_json_files_parallel(chunk)?;
        for (_, doc) in lookup_entity_docs {
            if let Some(items) = doc.get("items").and_then(|v| v.as_object()) {
                for (id, entry) in items {
                    if let Some(obj) = entry.as_object() {
                        let mut summary = obj.clone();
                        summary.shift_remove("st");
                        summary.shift_remove("rv");
                        summary.shift_remove("ss");
                        lookup_entry.insert(id.clone(), summary);
                    }
                }
            }
        }
    }

    let mut search_entry: HashMap<String, JsonValue> = HashMap::new();
    if let Some(head) = read_json_optional(&idx.join("entity-search.json")) {
        if let Some(parts) = head.get("parts").and_then(|v| v.as_array()) {
            for part_url in parts.iter().filter_map(|u| u.as_str()) {
                let rel = part_url.strip_prefix("/data/graph/").unwrap_or(part_url);
                if let Some(doc) = read_json_optional(&graph_dir.join(rel)) {
                    if let Some(arr) = doc.get("items").and_then(|v| v.as_array()) {
                        for item in arr {
                            if let Some(eid) = item.get("entityId").and_then(|v| v.as_str()) {
                                search_entry
                                    .entry(eid.to_string())
                                    .or_insert_with(|| item.clone());
                            }
                        }
                    }
                }
            }
        } else if let Some(arr) = head.get("items").and_then(|v| v.as_array()) {
            for item in arr {
                if let Some(eid) = item.get("entityId").and_then(|v| v.as_str()) {
                    search_entry
                        .entry(eid.to_string())
                        .or_insert_with(|| item.clone());
                }
            }
        }
    }

    let mut counts = GraphCounts::default();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // 2. graph_entities
    {
        let shard_files = sorted_json_files(&graph_dir.join("entity-shards"))?;
        let mut stmt = tx
            .prepare(
                "INSERT INTO graph_entities (entity_id, shard, ord, slug, label, label_norm, entity, summary, search, row_hash, row_hash_n)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;

        for chunk in shard_files.chunks(8) {
            let parsed = parse_json_files_parallel(chunk)?;
            let rows: Vec<Vec<SqlValue>> = parsed
                .into_par_iter()
                .flat_map(|(fname, shard)| {
                    let shard_no = shard
                        .get("shard")
                        .and_then(|v| v.as_i64())
                        .unwrap_or_else(|| {
                            fname
                                .chars()
                                .filter(|c| c.is_ascii_digit())
                                .collect::<String>()
                                .parse::<i64>()
                                .unwrap_or(0)
                        });
                    let items = shard
                        .get("items")
                        .and_then(|v| v.as_array())
                        .cloned()
                        .unwrap_or_default();
                    items
                        .into_iter()
                        .enumerate()
                        .map(|(ord, entity)| {
                            let entity_id = val_str(&entity, "id");
                            let summary_map = lookup_entry.get(&entity_id);
                            let search_val = search_entry.get(&entity_id);
                            let slug = summary_map
                                .and_then(|m| m.get("slug"))
                                .and_then(|v| v.as_str())
                                .map(|s| SqlValue::Text(s.to_string()))
                                .unwrap_or(SqlValue::Null);
                            let label_opt = entity
                                .get("label")
                                .and_then(|v| v.as_str())
                                .or_else(|| {
                                    summary_map
                                        .and_then(|m| m.get("label"))
                                        .and_then(|v| v.as_str())
                                });
                            let label_val = label_opt
                                .map(|s| SqlValue::Text(s.to_string()))
                                .unwrap_or(SqlValue::Null);
                            let label_norm = SqlValue::Text(fold_search_text(label_opt.unwrap_or("")));
                            let entity_json = SqlValue::Text(json_to_js_string(&entity));
                            let summary_json = summary_map
                                .map(|m| SqlValue::Text(json_to_js_string(&JsonValue::Object(m.clone()))))
                                .unwrap_or(SqlValue::Null);
                            let search_json = search_val
                                .map(|v| SqlValue::Text(json_to_js_string(v)))
                                .unwrap_or(SqlValue::Null);

                            let mut vals = vec![
                                SqlValue::Text(entity_id),
                                SqlValue::Integer(shard_no),
                                SqlValue::Integer(ord as i64),
                                slug,
                                label_val,
                                label_norm,
                                entity_json,
                                summary_json,
                                search_json,
                            ];
                            let (h, hn) = row_hash(&vals);
                            vals.push(SqlValue::Text(h));
                            vals.push(SqlValue::Integer(hn));
                            vals
                        })
                        .collect::<Vec<_>>()
                })
                .collect();

            for vals in rows {
                stmt.execute(rusqlite::params_from_iter(vals.iter()))
                    .map_err(|e| e.to_string())?;
                counts.graph_entities += 1;
            }
        }
    }
    drop(lookup_entry);
    drop(search_entry);

    // 3. graph_browse_keys
    {
        let mut seen_keys: HashSet<String> = HashSet::new();
        let mut pairs: Vec<(String, String)> = Vec::new();

        for bucket_file in sorted_json_files(&idx.join("lookup").join("browse"))? {
            let raw = fs::read_to_string(&bucket_file).map_err(|e| e.to_string())?;
            let doc: JsonValue = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            if let Some(items) = doc.get("items").and_then(|v| v.as_object()) {
                for (k, id) in items {
                    if seen_keys.insert(k.clone()) {
                        pairs.push((k.clone(), id.as_str().unwrap_or("").to_string()));
                    }
                }
            }
        }
        for bucket_file in sorted_json_files(&idx.join("lookup").join("slug"))? {
            let raw = fs::read_to_string(&bucket_file).map_err(|e| e.to_string())?;
            let doc: JsonValue = serde_json::from_str(&raw).map_err(|e| e.to_string())?;
            if let Some(items) = doc.get("items").and_then(|v| v.as_object()) {
                for (slug, id) in items {
                    let key = format!("slug:{slug}");
                    if seen_keys.insert(key.clone()) {
                        pairs.push((key, id.as_str().unwrap_or("").to_string()));
                    }
                }
            }
        }
        if let Some(aliases) = read_json_optional(&idx.join("entity-aliases.json")) {
            for (prefix, field) in [("alias:", "ids"), ("slug:", "slugs")] {
                if let Some(map) = aliases.get(field).and_then(|v| v.as_object()) {
                    for (old, id) in map {
                        let key = format!("{prefix}{old}");
                        if seen_keys.insert(key.clone()) {
                            pairs.push((key, id.as_str().unwrap_or("").to_string()));
                        }
                    }
                }
            }
        }

        let hashed: Vec<(String, String, String, i64)> = pairs
            .into_par_iter()
            .map(|(k, eid)| {
                let (h, hn) = row_hash(&[SqlValue::Text(k.clone()), SqlValue::Text(eid.clone())]);
                (k, eid, h, hn)
            })
            .collect();

        let mut stmt = tx
            .prepare(
                "INSERT INTO graph_browse_keys (browse_key, entity_id, row_hash, row_hash_n) VALUES (?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;
        for (k, eid, h, hn) in hashed {
            stmt.execute(rusqlite::params![k, eid, h, hn])
                .map_err(|e| e.to_string())?;
            counts.graph_browse_keys += 1;
        }
    }

    // 4. graph_statements (bounded 32-shard chunks)
    {
        let shard_files = sorted_json_files(&idx.join("statements-by-subject-shards"))?;
        let mut stmt = tx
            .prepare(
                "INSERT INTO graph_statements (subject_id, ord, statement_id, property_id, statement, row_hash, row_hash_n)
                 VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;

        for chunk in shard_files.chunks(32) {
            let parsed = parse_json_files_parallel(chunk)?;
            let rows: Vec<Vec<SqlValue>> = parsed
                .into_par_iter()
                .flat_map(|(_, doc)| {
                    let mut out = Vec::new();
                    if let Some(items) = doc.get("items").and_then(|v| v.as_object()) {
                        for (subject, list) in items {
                            if let Some(arr) = list.as_array() {
                                for (ord, s) in arr.iter().enumerate() {
                                    let sid = s
                                        .get("id")
                                        .and_then(|v| v.as_str())
                                        .map(|x| SqlValue::Text(x.to_string()))
                                        .unwrap_or(SqlValue::Null);
                                    let pid = s
                                        .get("propertyId")
                                        .and_then(|v| v.as_str())
                                        .map(|x| SqlValue::Text(x.to_string()))
                                        .unwrap_or(SqlValue::Null);
                                    let mut vals = vec![
                                        SqlValue::Text(subject.clone()),
                                        SqlValue::Integer(ord as i64),
                                        sid,
                                        pid,
                                        SqlValue::Text(json_to_js_string(s)),
                                    ];
                                    let (h, hn) = row_hash(&vals);
                                    vals.push(SqlValue::Text(h));
                                    vals.push(SqlValue::Integer(hn));
                                    out.push(vals);
                                }
                            }
                        }
                    }
                    out
                })
                .collect();

            for vals in rows {
                stmt.execute(rusqlite::params_from_iter(vals.iter()))
                    .map_err(|e| e.to_string())?;
                counts.graph_statements += 1;
            }
        }
    }

    // 5. graph_reverse
    {
        let shard_files = sorted_json_files(&idx.join("reverse-entity-value-shards"))?;
        let mut stmt = tx
            .prepare(
                "INSERT INTO graph_reverse (entity_id, ord, item, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;

        for chunk in shard_files.chunks(32) {
            let parsed = parse_json_files_parallel(chunk)?;
            let rows: Vec<Vec<SqlValue>> = parsed
                .into_par_iter()
                .flat_map(|(_, doc)| {
                    let mut out = Vec::new();
                    if let Some(items) = doc.get("items").and_then(|v| v.as_object()) {
                        for (entity, list) in items {
                            if let Some(arr) = list.as_array() {
                                for (ord, item) in arr.iter().enumerate() {
                                    let mut vals = vec![
                                        SqlValue::Text(entity.clone()),
                                        SqlValue::Integer(ord as i64),
                                        SqlValue::Text(json_to_js_string(item)),
                                    ];
                                    let (h, hn) = row_hash(&vals);
                                    vals.push(SqlValue::Text(h));
                                    vals.push(SqlValue::Integer(hn));
                                    out.push(vals);
                                }
                            }
                        }
                    }
                    out
                })
                .collect();

            for vals in rows {
                stmt.execute(rusqlite::params_from_iter(vals.iter()))
                    .map_err(|e| e.to_string())?;
                counts.graph_reverse += 1;
            }
        }
    }

    // 6. graph_source_statements
    {
        let shard_files = sorted_json_files(&idx.join("source-statements-shards"))?;
        let mut stmt = tx
            .prepare(
                "INSERT INTO graph_source_statements (source_id, ord, item, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;

        for chunk in shard_files.chunks(32) {
            let parsed = parse_json_files_parallel(chunk)?;
            let rows: Vec<Vec<SqlValue>> = parsed
                .into_par_iter()
                .flat_map(|(_, doc)| {
                    let mut out = Vec::new();
                    if let Some(items) = doc.get("items").and_then(|v| v.as_object()) {
                        for (source, list) in items {
                            if let Some(arr) = list.as_array() {
                                for (ord, item) in arr.iter().enumerate() {
                                    let mut vals = vec![
                                        SqlValue::Text(source.clone()),
                                        SqlValue::Integer(ord as i64),
                                        SqlValue::Text(json_to_js_string(item)),
                                    ];
                                    let (h, hn) = row_hash(&vals);
                                    vals.push(SqlValue::Text(h));
                                    vals.push(SqlValue::Integer(hn));
                                    out.push(vals);
                                }
                            }
                        }
                    }
                    out
                })
                .collect();

            for vals in rows {
                stmt.execute(rusqlite::params_from_iter(vals.iter()))
                    .map_err(|e| e.to_string())?;
                counts.graph_source_statements += 1;
            }
        }
    }

    tx.commit().map_err(|e| e.to_string())?;

    Ok(GraphBuildReport {
        mode: "from-graph-dir".to_string(),
        counts,
    })
}

// ------------------------------------------------------------------ Mode 2: Low-RAM Streaming Browse -> SQLite Semantic Graph Builder
// Streams Browse JSON shards in small parallel batches and spills statements to SQLite TEMP tables
// (PRAGMA temp_store = FILE, 32 MB cache) so peak RSS stays < 400 MB even on 1+ GB corpora!

#[derive(Deserialize)]
struct RegistryEntry {
    id: String,
    label: String,
    #[serde(default)]
    description: String,
}

#[derive(Deserialize)]
struct EntityTypesRegistry {
    #[serde(default)]
    types: Vec<RegistryEntry>,
}

#[derive(Deserialize)]
struct PropertiesRegistry {
    #[serde(default)]
    properties: Vec<RegistryEntry>,
}

struct CompactEntity {
    id: String,
    label: String,
    description: String,
    kind: String,
    type_ids: Vec<String>,
    browse_type: Option<String>,
    browse_slug: Option<String>,
    browse_url: Option<String>,
    source_url: Option<String>,
}

impl CompactEntity {
    fn to_json_string(&self, attrs_json: Option<&str>) -> String {
        let mut map = JsonMap::new();
        map.insert("id".to_string(), json!(self.id));
        map.insert("label".to_string(), json!(self.label));
        if !self.description.is_empty() {
            map.insert("description".to_string(), json!(self.description));
        }
        map.insert("kind".to_string(), json!(self.kind));
        if let Some(ref bt) = self.browse_type {
            map.insert("browseType".to_string(), json!(bt));
        }
        if let Some(ref bs) = self.browse_slug {
            map.insert("browseSlug".to_string(), json!(bs));
        }
        if let Some(ref bu) = self.browse_url {
            map.insert("browseUrl".to_string(), json!(bu));
        }
        if let Some(ref su) = self.source_url {
            map.insert("sourceUrl".to_string(), json!(su));
        }
        if let Some(aj) = attrs_json {
            if let Ok(v) = serde_json::from_str::<JsonValue>(aj) {
                map.insert("attributes".to_string(), v);
            }
        }
        map.insert("typeIds".to_string(), json!(self.type_ids));
        json_to_js_string(&JsonValue::Object(map))
    }
}

/// Streams items from a JSON file (either a top-level array `[...]` or an object `{ "items": [...] }`)
/// ONE element at a time using serde's streaming Deserializer, so a 100+ MB `elections.json` uses
/// < 5 MB of RAM instead of materializing a 1 GB JSON DOM!
fn stream_json_items_file<F>(path: &Path, mut on_item: F) -> Result<(), String>
where
    F: FnMut(JsonValue) -> Result<(), String>,
{
    struct ItemsSeq<'a, F: FnMut(JsonValue) -> Result<(), String>>(&'a mut F);
    impl<'de, F: FnMut(JsonValue) -> Result<(), String>> DeserializeSeed<'de> for ItemsSeq<'_, F> {
        type Value = ();
        fn deserialize<D: Deserializer<'de>>(self, deserializer: D) -> Result<(), D::Error> {
            struct SeqVis<'a, F: FnMut(JsonValue) -> Result<(), String>>(&'a mut F);
            impl<'de, F: FnMut(JsonValue) -> Result<(), String>> Visitor<'de> for SeqVis<'_, F> {
                type Value = ();
                fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
                    f.write_str("a JSON array of items")
                }
                fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
                    while let Some(item) = seq.next_element::<JsonValue>()? {
                        (self.0)(item).map_err(serde::de::Error::custom)?;
                    }
                    Ok(())
                }
            }
            deserializer.deserialize_seq(SeqVis(self.0))
        }
    }

    struct RootVis<'a, F: FnMut(JsonValue) -> Result<(), String>>(&'a mut F);
    impl<'de, F: FnMut(JsonValue) -> Result<(), String>> Visitor<'de> for RootVis<'_, F> {
        type Value = ();
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a Browse JSON object or array")
        }
        fn visit_seq<A: SeqAccess<'de>>(self, mut seq: A) -> Result<(), A::Error> {
            while let Some(item) = seq.next_element::<JsonValue>()? {
                (self.0)(item).map_err(serde::de::Error::custom)?;
            }
            Ok(())
        }
        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<(), A::Error> {
            while let Some(key) = map.next_key::<String>()? {
                if key == "items" {
                    map.next_value_seed(ItemsSeq(self.0))?;
                } else {
                    let _: IgnoredAny = map.next_value()?;
                }
            }
            Ok(())
        }
    }

    let file = File::open(path).map_err(|e| format!("failed opening {}: {e}", path.display()))?;
    let reader = BufReader::with_capacity(256 * 1024, file);
    let mut de = serde_json::Deserializer::from_reader(reader);
    de.deserialize_any(RootVis(&mut on_item))
        .map_err(|e| format!("failed streaming {}: {e}", path.display()))
}

#[derive(Deserialize)]
struct ShardedHead {
    #[serde(rename = "indexLayout")]
    index_layout: Option<String>,
    #[serde(default)]
    shards: Vec<ShardEntry>,
}

#[derive(Deserialize)]
struct ShardEntry {
    url: Option<String>,
}

/// Streams a Browse JSON index (either flat or sharded) with bounded peak memory:
/// large flat files (e.g. 102 MB `elections.json`) stream item-by-item via `BufReader`,
/// and sharded indexes stream 1 shard at a time (or in tiny batches) with zero full-file DOM retention!
fn for_each_browse_chunk<F>(browse_dir: &Path, filename: &str, mut on_items: F) -> Result<(), String>
where
    F: FnMut(Vec<JsonValue>) -> Result<(), String>,
{
    let path = browse_dir.join(filename);
    if !path.exists() {
        return Ok(());
    }

    // Peek if the file is a small sharded head (< 1 MB) before streaming.
    let meta = fs::metadata(&path).map_err(|e| format!("failed stat {}: {e}", path.display()))?;
    if meta.len() < 1024 * 1024 {
        let raw = fs::read_to_string(&path)
            .map_err(|e| format!("failed reading {}: {e}", path.display()))?;
        if let Ok(head) = serde_json::from_str::<ShardedHead>(&raw) {
            if head.index_layout.as_deref() == Some("sharded") {
                let shard_paths: Vec<PathBuf> = head
                    .shards
                    .iter()
                    .filter_map(|s| s.url.as_deref())
                    .map(|url| {
                        let rel = url
                            .strip_prefix("/data/browse/")
                            .or_else(|| url.strip_prefix("data/browse/"))
                            .unwrap_or(url.trim_start_matches('/'));
                        browse_dir.join(rel)
                    })
                    .filter(|p| p.exists())
                    .collect();

                for shard_path in &shard_paths {
                    let mut batch = Vec::with_capacity(256);
                    stream_json_items_file(shard_path, |item| {
                        batch.push(item);
                        if batch.len() >= 256 {
                            let take = std::mem::take(&mut batch);
                            on_items(take)?;
                        }
                        Ok(())
                    })?;
                    if !batch.is_empty() {
                        on_items(batch)?;
                    }
                }
                return Ok(());
            }
        }
    }

    let mut batch = Vec::with_capacity(256);
    stream_json_items_file(&path, |item| {
        batch.push(item);
        if batch.len() >= 256 {
            let take = std::mem::take(&mut batch);
            on_items(take)?;
        }
        Ok(())
    })?;
    if !batch.is_empty() {
        on_items(batch)?;
    }
    Ok(())
}

struct StreamingBuilder<'a> {
    entities: HashMap<String, CompactEntity>,
    mapped_entity_ids: HashSet<String>,
    person_by_name: HashMap<String, String>,
    party_by_name: HashMap<String, String>,
    election_by_key: HashMap<String, String>,
    contest_by_key: HashMap<String, String>,
    source_by_key: HashMap<String, String>,
    provider_by_name: HashMap<String, String>,
    source_file_by_url: HashMap<String, String>,
    map_layer_by_key: HashMap<String, String>,
    map_category_by_name: HashMap<String, String>,
    date_year_by_year: HashMap<String, String>,
    date_month_by_key: HashMap<String, String>,
    not_a_party: HashSet<String>,
    excluded_source_prefixes: Vec<String>,
    prop_labels: HashMap<String, String>,
    ins_stmt: rusqlite::Statement<'a>,
    ins_src: rusqlite::Statement<'a>,
    ins_bkey: rusqlite::Statement<'a>,
    ins_attr: rusqlite::Statement<'a>,
}

impl<'a> StreamingBuilder<'a> {
    fn new(
        tx: &'a rusqlite::Transaction<'_>,
        not_a_party: HashSet<String>,
        excluded_source_prefixes: Vec<String>,
        prop_labels: HashMap<String, String>,
    ) -> Result<Self, String> {
        let ins_stmt = tx
            .prepare(
                "INSERT OR IGNORE INTO _stg_stmt (stmt_id, subject_id, property_id, value_type, value_id, value_json, quals_json, refs_json)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;
        let ins_src = tx
            .prepare(
                "INSERT OR IGNORE INTO _stg_src (dedupe_key, source_id, stmt_id, subject_id, property_id, ref_json)
                 VALUES (?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;
        let ins_bkey = tx
            .prepare("INSERT OR REPLACE INTO _stg_bkey (browse_key, entity_id) VALUES (?, ?)")
            .map_err(|e| e.to_string())?;
        let ins_attr = tx
            .prepare("INSERT OR IGNORE INTO _stg_attr (entity_id, attrs_json) VALUES (?, ?)")
            .map_err(|e| e.to_string())?;

        Ok(Self {
            entities: HashMap::new(),
            mapped_entity_ids: HashSet::new(),
            person_by_name: HashMap::new(),
            party_by_name: HashMap::new(),
            election_by_key: HashMap::new(),
            contest_by_key: HashMap::new(),
            source_by_key: HashMap::new(),
            provider_by_name: HashMap::new(),
            source_file_by_url: HashMap::new(),
            map_layer_by_key: HashMap::new(),
            map_category_by_name: HashMap::new(),
            date_year_by_year: HashMap::new(),
            date_month_by_key: HashMap::new(),
            not_a_party,
            excluded_source_prefixes,
            prop_labels,
            ins_stmt,
            ins_src,
            ins_bkey,
            ins_attr,
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn add_entity(
        &mut self,
        id: &str,
        type_ids: &[&str],
        label: Option<&str>,
        description: Option<&str>,
        kind: Option<&str>,
        browse_type: Option<&str>,
        browse_slug: Option<&str>,
        browse_url: Option<&str>,
        source_url: Option<&str>,
        attributes: JsonMap<String, JsonValue>,
    ) -> Result<(), String> {
        let attrs = compact_map(attributes);
        if !attrs.is_empty() {
            let aj = json_to_js_string(&JsonValue::Object(attrs));
            self.ins_attr
                .execute(rusqlite::params![id, aj])
                .map_err(|e| e.to_string())?;
        }

        if let Some(existing) = self.entities.get_mut(id) {
            for &tid in type_ids {
                if !tid.is_empty() && !existing.type_ids.iter().any(|x| x == tid) {
                    existing.type_ids.push(tid.to_string());
                }
            }
            if existing.label.is_empty() {
                if let Some(l) = label.filter(|s| !s.is_empty()) {
                    existing.label = l.to_string();
                }
            }
            if existing.description.is_empty() {
                if let Some(d) = description.filter(|s| !s.is_empty()) {
                    existing.description = d.to_string();
                }
            }
            if existing.browse_type.is_none() {
                existing.browse_type = browse_type.filter(|s| !s.is_empty()).map(|s| s.to_string());
            }
            if existing.browse_slug.is_none() {
                existing.browse_slug = browse_slug.filter(|s| !s.is_empty()).map(|s| s.to_string());
            }
            if existing.browse_url.is_none() {
                existing.browse_url = browse_url.filter(|s| !s.is_empty()).map(|s| s.to_string());
            }
            if existing.source_url.is_none() {
                existing.source_url = source_url.filter(|s| !s.is_empty()).map(|s| s.to_string());
            }
        } else {
            let mut tids = Vec::new();
            for &tid in type_ids {
                if !tid.is_empty() && !tids.iter().any(|x| x == tid) {
                    tids.push(tid.to_string());
                }
            }
            self.entities.insert(
                id.to_string(),
                CompactEntity {
                    id: id.to_string(),
                    label: label.filter(|s| !s.is_empty()).unwrap_or(id).to_string(),
                    description: description.unwrap_or("").to_string(),
                    kind: kind.filter(|s| !s.is_empty()).unwrap_or("entity").to_string(),
                    type_ids: tids,
                    browse_type: browse_type.filter(|s| !s.is_empty()).map(|s| s.to_string()),
                    browse_slug: browse_slug.filter(|s| !s.is_empty()).map(|s| s.to_string()),
                    browse_url: browse_url.filter(|s| !s.is_empty()).map(|s| s.to_string()),
                    source_url: source_url.filter(|s| !s.is_empty()).map(|s| s.to_string()),
                },
            );
        }

        for &tid in type_ids {
            if !tid.is_empty() {
                self.add_statement(
                    id,
                    PROP_INSTANCE_OF,
                    json!({ "type": "entity", "id": tid }),
                    &[],
                    &[],
                )?;
            }
        }
        Ok(())
    }

    fn add_statement(
        &mut self,
        subject_id: &str,
        property_id: &str,
        value: JsonValue,
        qualifiers: &[JsonValue],
        references: &[JsonValue],
    ) -> Result<(), String> {
        if subject_id.is_empty() || property_id.is_empty() || value.is_null() {
            return Ok(());
        }
        let norm_val = |v: &JsonValue| -> JsonValue {
            if v.get("type").and_then(|t| t.as_str()) == Some("entity") {
                json!({ "type": "entity", "id": v.get("id").cloned().unwrap_or(JsonValue::Null) })
            } else {
                json!({
                    "type": v.get("type").cloned().unwrap_or(JsonValue::Null),
                    "value": v.get("value").cloned().unwrap_or(JsonValue::Null)
                })
            }
        };

        let q_sorted: Vec<JsonValue> = if qualifiers.is_empty() {
            Vec::new()
        } else {
            let mut q_keys: Vec<(String, JsonValue)> = qualifiers
                .iter()
                .filter_map(|q| {
                    let pid = q.get("propertyId")?.as_str()?;
                    let val = q.get("value")?;
                    let obj = json!({ "propertyId": pid, "value": norm_val(val) });
                    Some((json_to_js_string(&obj), obj))
                })
                .collect();
            q_keys.sort_by(|(a, _), (b, _)| en_cmp(a, b));
            q_keys.into_iter().map(|(_, v)| v).collect()
        };

        let key_doc = json!({
            "subjectId": subject_id,
            "propertyId": property_id,
            "value": norm_val(&value),
            "qualifiers": q_sorted
        });
        let sem_key = json_to_js_string(&key_doc);
        let stmt_id = format!("cg:statement:{}", short_hash(&sem_key, 20));

        let vtype = value.get("type").and_then(|v| v.as_str()).map(|s| s.to_string());
        let vid = value.get("id").and_then(|v| v.as_str()).map(|s| s.to_string());
        let val_json = json_to_js_string(&value);
        let quals_json = if qualifiers.is_empty() {
            None
        } else {
            Some(json_to_js_string(&JsonValue::Array(qualifiers.to_vec())))
        };
        let refs_json = if references.is_empty() {
            None
        } else {
            Some(json_to_js_string(&JsonValue::Array(references.to_vec())))
        };

        self.ins_stmt
            .execute(rusqlite::params![
                stmt_id,
                subject_id,
                property_id,
                vtype,
                vid,
                val_json,
                quals_json,
                refs_json
            ])
            .map_err(|e| e.to_string())?;

        for r in references {
            if let Some(sid) = r.get("sourceId").and_then(|v| v.as_str()) {
                let srow = val_str(r, "sourceRowId");
                let dkey = format!("{sid}|{stmt_id}|{subject_id}|{property_id}|{srow}");
                self.ins_src
                    .execute(rusqlite::params![
                        dkey,
                        sid,
                        stmt_id,
                        subject_id,
                        property_id,
                        json_to_js_string(r)
                    ])
                    .map_err(|e| e.to_string())?;
            }
        }
        Ok(())
    }

    fn add_browse_mappings(&mut self, btype: &str, item: &JsonValue, entity_id: &str) -> Result<(), String> {
        let fields: &[&str] = if btype == "register-interests" {
            &["slug", "id"]
        } else {
            &["slug", "id", "key", "title", "name"]
        };
        let mut any = false;
        for &f in fields {
            if let Some(k) = val_opt_str(item, f) {
                any = true;
                self.ins_bkey
                    .execute(rusqlite::params![format!("{btype}:{k}"), entity_id])
                    .map_err(|e| e.to_string())?;
                self.ins_bkey
                    .execute(rusqlite::params![format!("{btype}:{}", slugify(&k)), entity_id])
                    .map_err(|e| e.to_string())?;
            }
        }
        if any {
            self.mapped_entity_ids.insert(entity_id.to_string());
        }
        Ok(())
    }

    fn add_synthetic_source(&mut self, key: &str, title: &str, source_kind: &str) -> Result<String, String> {
        let id = make_entity_id("source", key);
        let mut attrs = JsonMap::new();
        attrs.insert("sourceKind".to_string(), json!(source_kind));
        attrs.insert("generated".to_string(), json!(true));
        self.add_entity(&id, &[TYPE_SOURCE], Some(title), None, None, None, None, None, None, attrs)?;
        self.add_statement(&id, PROP_SOURCE_KIND, json!({ "type": "string", "value": source_kind }), &[], &[])?;
        self.source_by_key.insert(normalize_key(key), id.clone());
        Ok(id)
    }

    fn browse_reference(&self, source_id: &str) -> JsonValue {
        let mut map = JsonMap::new();
        map.insert("sourceId".to_string(), json!(source_id));
        if let Some(ent) = self.entities.get(source_id) {
            if !ent.label.is_empty() {
                map.insert("sourceTitle".to_string(), json!(ent.label));
            }
        }
        map.insert("sourceKind".to_string(), json!("generated-browse-index"));
        JsonValue::Object(compact_map(map))
    }

    fn get_provider(&mut self, raw: &str) -> Result<String, String> {
        let label = clean_text(raw);
        if label.is_empty() {
            return Ok(make_entity_id("provider", "unknown-provider"));
        }
        let nk = normalize_key(&label);
        if let Some(id) = self.provider_by_name.get(&nk) {
            return Ok(id.clone());
        }
        let id = make_entity_id("provider", &label);
        let mut attrs = JsonMap::new();
        attrs.insert("createdFrom".to_string(), json!("provider-label"));
        self.add_entity(&id, &[TYPE_PROVIDER], Some(&label), None, None, None, None, None, None, attrs)?;
        self.provider_by_name.insert(nk, id.clone());
        Ok(id)
    }

    fn get_map_category(&mut self, raw: &str) -> Result<Option<String>, String> {
        let label = clean_text(raw);
        if label.is_empty() {
            return Ok(None);
        }
        let nk = normalize_key(&label);
        if let Some(id) = self.map_category_by_name.get(&nk) {
            return Ok(Some(id.clone()));
        }
        let id = make_entity_id("map-category", &label);
        let desc = format!("Map category: {label}");
        let mut attrs = JsonMap::new();
        attrs.insert("createdFrom".to_string(), json!("map-category-label"));
        self.add_entity(&id, &[TYPE_MAP_CATEGORY], Some(&label), Some(&desc), None, None, None, None, None, attrs)?;
        self.map_category_by_name.insert(nk, id.clone());
        Ok(Some(id))
    }

    fn get_body(&mut self, raw: &str) -> Result<String, String> {
        let clean = clean_text(raw);
        let lower = clean.to_lowercase();
        let (slug, label, desc, juris) = if lower.contains("house of commons") {
            ("house-of-commons", "House of Commons", "House of Commons of the United Kingdom", "United Kingdom")
        } else if lower.contains("northern ireland assembly") || lower == "assembly" {
            ("northern-ireland-assembly", "Northern Ireland Assembly", "Northern Ireland Assembly", "Northern Ireland")
        } else {
            (
                if clean.is_empty() { "unknown-elected-body" } else { clean.as_str() },
                if clean.is_empty() { "Unknown elected body" } else { clean.as_str() },
                "",
                "",
            )
        };
        let id = make_entity_id("body", slug);
        let mut attrs = JsonMap::new();
        if !juris.is_empty() {
            attrs.insert("jurisdiction".to_string(), json!(juris));
        }
        self.add_entity(&id, &[TYPE_BODY], Some(label), Some(desc), None, None, None, None, None, attrs)?;
        if !juris.is_empty() {
            self.add_statement(&id, PROP_JURISDICTION, json!({ "type": "string", "value": juris }), &[], &[])?;
        }
        Ok(id)
    }

    fn get_office(&mut self, raw: &str) -> Result<String, String> {
        let clean = clean_text(raw);
        let lower = clean.to_lowercase();
        let (slug, label, short_label, desc) = if lower == "mp" || lower.contains("member of parliament") {
            ("mp", "Member of Parliament", "MP", "Member of Parliament in the House of Commons")
        } else if lower == "mla" || lower.contains("member of the legislative assembly") {
            ("mla", "Member of the Legislative Assembly", "MLA", "Member of the Northern Ireland Assembly")
        } else {
            (
                if clean.is_empty() { "unknown-office" } else { clean.as_str() },
                if clean.is_empty() { "Unknown office" } else { clean.as_str() },
                clean.as_str(),
                "",
            )
        };
        let id = make_entity_id("office", slug);
        let mut attrs = JsonMap::new();
        if !short_label.is_empty() {
            attrs.insert("shortLabel".to_string(), json!(short_label));
        }
        self.add_entity(&id, &[TYPE_OFFICE], Some(label), Some(desc), None, None, None, None, None, attrs)?;
        Ok(id)
    }

    fn get_party(&mut self, raw: &str) -> Result<String, String> {
        let label = {
            let c = clean_text(raw);
            if c.is_empty() { "Unknown party / label".to_string() } else { c }
        };
        let nk = normalize_name(&label);
        if let Some(id) = self.party_by_name.get(&nk) {
            return Ok(id.clone());
        }
        let id = make_entity_id("party", &label);
        let mut attrs = JsonMap::new();
        attrs.insert("createdFrom".to_string(), json!("observed-party-label"));
        self.add_entity(&id, &[TYPE_PARTY], Some(&label), None, None, None, None, None, None, attrs)?;
        if !nk.is_empty() {
            self.party_by_name.entry(nk).or_insert_with(|| id.clone());
        }
        Ok(id)
    }

    fn get_date_year(&mut self, year: &str) -> Result<String, String> {
        if let Some(id) = self.date_year_by_year.get(year) {
            return Ok(id.clone());
        }
        let id = make_entity_id("date-year", year);
        let desc = format!("Entities dated {year}");
        let mut attrs = JsonMap::new();
        attrs.insert("createdFrom".to_string(), json!("date-year"));
        attrs.insert("year".to_string(), json!(year));
        self.add_entity(&id, &[TYPE_DATE_YEAR], Some(year), Some(&desc), None, None, None, None, None, attrs)?;
        self.date_year_by_year.insert(year.to_string(), id.clone());
        Ok(id)
    }

    fn get_date_month(&mut self, year: &str, month: &str) -> Result<String, String> {
        let key = format!("{year}-{month}");
        if let Some(id) = self.date_month_by_key.get(&key) {
            return Ok(id.clone());
        }
        let id = make_entity_id("date-month", &key);
        let m_idx: usize = month.parse().unwrap_or(0);
        let m_name = MONTH_NAMES.get(m_idx).copied().unwrap_or(month);
        let label = format!("{m_name} {year}");
        let desc = format!("Entities dated {label}");
        let mut attrs = JsonMap::new();
        attrs.insert("createdFrom".to_string(), json!("date-month"));
        attrs.insert("year".to_string(), json!(year));
        attrs.insert("month".to_string(), json!(month));
        self.add_entity(&id, &[TYPE_DATE_MONTH], Some(&label), Some(&desc), None, None, None, None, None, attrs)?;
        self.date_month_by_key.insert(key, id.clone());
        Ok(id)
    }

    fn add_date_statements(&mut self, subject_id: &str, date_text: &str, references: &[JsonValue]) -> Result<(), String> {
        static ISO_RE: OnceLock<Regex> = OnceLock::new();
        static YEAR_RE: OnceLock<Regex> = OnceLock::new();
        let text = clean_text(date_text);
        if text.is_empty() {
            return Ok(());
        }
        let iso_re = ISO_RE.get_or_init(|| Regex::new(r"(\d{4})-(\d{2})(?:-\d{2})?").unwrap());
        let year_re = YEAR_RE.get_or_init(|| Regex::new(r"\b(1[5-9]\d{2}|20\d{2})\b").unwrap());

        if let Some(caps) = iso_re.captures(&text) {
            let y = &caps[1];
            let m = &caps[2];
            let mn: u32 = m.parse().unwrap_or(0);
            if (1..=12).contains(&mn) {
                let mid = self.get_date_month(y, m)?;
                let yid = self.get_date_year(y)?;
                self.add_statement(subject_id, PROP_DATE, json!({ "type": "entity", "id": mid, "label": text }), &[], references)?;
                self.add_statement(subject_id, PROP_YEAR, json!({ "type": "entity", "id": yid }), &[], references)?;
                return Ok(());
            }
        }
        if let Some(caps) = year_re.captures(&text) {
            let y = &caps[1];
            let yid = self.get_date_year(y)?;
            self.add_statement(subject_id, PROP_DATE, json!({ "type": "entity", "id": yid, "label": text }), &[], references)?;
            return Ok(());
        }
        self.add_statement(subject_id, PROP_DATE, json!({ "type": "date", "value": text }), &[], references)
    }

    fn get_election(&mut self, el: &JsonValue) -> Result<String, String> {
        let key = val_opt_str(el, "key");
        let id_str = val_opt_str(el, "id");
        let title = val_opt_str(el, "title");
        let date = val_opt_str(el, "date");

        for c in [
            key.as_deref().map(normalize_key),
            id_str.as_deref().map(normalize_key),
            title.as_deref().zip(date.as_deref()).map(|(t, d)| normalize_key(&format!("{t}|{d}"))),
        ]
        .into_iter()
        .flatten()
        {
            if let Some(eid) = self.election_by_key.get(&c) {
                return Ok(eid.clone());
            }
        }
        let seed_key = key
            .clone()
            .unwrap_or_else(|| format!("{}:{}", title.as_deref().unwrap_or("election"), date.as_deref().unwrap_or("")));
        let eid = make_entity_id("election", &seed_key);
        let label = title.as_deref().or(key.as_deref()).unwrap_or("Election");
        let slug = slugify(key.as_deref().or(title.as_deref()).unwrap_or(&eid));
        let mut attrs = JsonMap::new();
        if let Some(ref k) = key {
            attrs.insert("key".to_string(), json!(k));
        }
        if let Some(ref d) = date {
            attrs.insert("date".to_string(), json!(d));
        }
        attrs.insert("createdFrom".to_string(), json!("person-election-appearance"));
        self.add_entity(&eid, &[TYPE_ELECTION], Some(label), date.as_deref(), None, Some("elections"), Some(&slug), None, None, attrs)?;
        if let Some(ref k) = key {
            self.election_by_key.insert(normalize_key(k), eid.clone());
        }
        Ok(eid)
    }

    fn get_contest(&mut self, election: &JsonValue, contest_key_raw: &str, contest_name_raw: &str, browse_url: Option<&str>) -> Result<String, String> {
        let el_key = val_opt_str(election, "key")
            .or_else(|| val_opt_str(election, "id"))
            .or_else(|| val_opt_str(election, "title"))
            .unwrap_or_else(|| "election".to_string());
        let cname = {
            let c = clean_text(contest_name_raw);
            if c.is_empty() { "contest".to_string() } else { c }
        };
        let ckey_part = if contest_key_raw.is_empty() { cname.as_str() } else { contest_key_raw };
        let full_key = normalize_key(&format!("{el_key}::{ckey_part}"));
        if let Some(cid) = self.contest_by_key.get(&full_key) {
            return Ok(cid.clone());
        }
        let id = make_entity_id("contest", &format!("{el_key}::{ckey_part}"));
        let el_title = val_opt_str(election, "title");
        let desc = el_title.as_deref().map(|t| format!("{cname} - {t}")).unwrap_or_default();
        let bslug = browse_url.and_then(|u| u.rsplit('/').next()).filter(|s| !s.is_empty());
        let mut attrs = JsonMap::new();
        attrs.insert("electionKey".to_string(), json!(el_key));
        attrs.insert("constituency".to_string(), json!(cname));
        self.add_entity(&id, &[TYPE_CONTEST], Some(&cname), Some(&desc), None, browse_url.map(|_| "elections"), bslug, browse_url, None, attrs)?;
        self.contest_by_key.insert(full_key, id.clone());
        if let Some(ek) = val_opt_str(election, "key") {
            self.contest_by_key.insert(normalize_key(&format!("{ek}::{cname}")), id.clone());
        }
        Ok(id)
    }

    fn get_source_file(&mut self, url: &str, label: &str, format: &str, parent_label: &str, rel: &str) -> Result<String, String> {
        let u = clean_text(url);
        let lbl = {
            let l = clean_text(label);
            if !l.is_empty() { l } else if !parent_label.is_empty() { parent_label.to_string() } else { "Source file".to_string() }
        };
        let key = if !u.is_empty() { u.clone() } else { format!("{parent_label}|{lbl}|{format}") };
        let nk = normalize_key(&key);
        if let Some(id) = self.source_file_by_url.get(&nk) {
            return Ok(id.clone());
        }
        let id = make_entity_id("source-file", &format!("{lbl}-{}", short_hash(&key, 12)));
        let desc = if !parent_label.is_empty() { format!("{lbl} for {parent_label}") } else { String::new() };
        let mut attrs = JsonMap::new();
        if !u.is_empty() { attrs.insert("url".to_string(), json!(u)); }
        if !format.is_empty() { attrs.insert("format".to_string(), json!(format)); }
        if !rel.is_empty() { attrs.insert("relationship".to_string(), json!(rel)); }
        self.add_entity(&id, &[TYPE_SOURCE_FILE], Some(&lbl), Some(&desc), None, None, None, None, if u.is_empty() { None } else { Some(&u) }, attrs)?;
        if !u.is_empty() {
            self.add_statement(&id, PROP_URL, json!({ "type": "url", "value": u }), &[], &[])?;
            self.source_file_by_url.insert(normalize_key(&u), id.clone());
        }
        if !format.is_empty() {
            self.add_statement(&id, PROP_FILE_FORMAT, json!({ "type": "string", "value": format }), &[], &[])?;
        }
        self.source_file_by_url.insert(nk, id.clone());
        Ok(id)
    }

    fn get_generic_source(&mut self, label: &str, url: Option<&str>, kind: Option<&str>) -> Result<String, String> {
        let lbl = {
            let c = clean_text(label);
            if !c.is_empty() { c } else { url.unwrap_or("External source").to_string() }
        };
        let skey = url.unwrap_or(&lbl);
        let nk = normalize_key(skey);
        if let Some(id) = self.source_by_key.get(&nk) {
            return Ok(id.clone());
        }
        let id = make_entity_id("source", &format!("{lbl}-{}", short_hash(skey, 12)));
        let mut attrs = JsonMap::new();
        if let Some(k) = kind { attrs.insert("sourceKind".to_string(), json!(k)); }
        attrs.insert("createdFrom".to_string(), json!("external-reference"));
        self.add_entity(&id, &[TYPE_SOURCE], Some(&lbl), None, None, None, None, None, url, attrs)?;
        if let Some(u) = url {
            self.add_statement(&id, PROP_URL, json!({ "type": "url", "value": u }), &[], &[])?;
        }
        if let Some(k) = kind {
            self.add_statement(&id, PROP_SOURCE_KIND, json!({ "type": "string", "value": k }), &[], &[])?;
        }
        self.source_by_key.insert(nk, id.clone());
        self.source_by_key.insert(normalize_key(&lbl), id.clone());
        Ok(id)
    }
}

fn build_public_entity_id_set(
    entities: &[&CompactEntity],
    mapped_ids: &HashSet<String>,
) -> HashSet<String> {
    let public_types: HashSet<&str> = [
        TYPE_PERSON,
        TYPE_PARTY,
        TYPE_BODY,
        TYPE_OFFICE,
        TYPE_ELECTION,
        TYPE_CONTEST,
        TYPE_MAP_LAYER,
        TYPE_FEATURE_GROUP,
        TYPE_GEOGRAPHIC_FEATURE,
        TYPE_PROVIDER,
        TYPE_SOURCE,
        TYPE_REGISTER_RECORD,
        TYPE_MAP_CATEGORY,
        TYPE_DATE_YEAR,
        TYPE_DATE_MONTH,
    ]
    .into_iter()
    .collect();

    let mut out = mapped_ids.clone();
    for e in entities {
        if e.type_ids.iter().any(|t| public_types.contains(t.as_str())) {
            out.insert(e.id.clone());
        }
    }
    out
}

fn run_from_browse_dir(
    browse_dir: &Path,
    output_db: &Path,
    args: &GraphBuildArgs,
) -> Result<GraphBuildReport, String> {
    let (entity_types, properties) = if let Some(ref reg_dir) = args.registry_dir {
        let et: Vec<RegistryEntry> = read_json_optional(&reg_dir.join("graph-entity-types.json"))
            .and_then(|v| serde_json::from_value::<EntityTypesRegistry>(v).ok())
            .map(|r| r.types)
            .unwrap_or_default();
        let pr: Vec<RegistryEntry> = read_json_optional(&reg_dir.join("graph-properties.json"))
            .and_then(|v| serde_json::from_value::<PropertiesRegistry>(v).ok())
            .map(|r| r.properties)
            .unwrap_or_default();
        (et, pr)
    } else {
        (Vec::new(), Vec::new())
    };

    let not_a_party: HashSet<String> = args
        .not_a_party
        .as_ref()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_else(|| {
            vec![
                "No party recorded".to_string(),
                "No label".to_string(),
                "Unknown".to_string(),
            ]
        })
        .into_iter()
        .collect();

    let excluded_prefixes: Vec<String> = args
        .exclude_sources
        .as_ref()
        .and_then(|p| fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_else(|| {
            vec![
                "approved-publication:cso-pxstat-".to_string(),
                "approved-publication:opendata-ie-".to_string(),
                "approved-publication:nisra-pub-".to_string(),
                "approved-publication:opendata-ni-".to_string(),
            ]
        });

    let type_labels: HashMap<String, String> = entity_types
        .iter()
        .map(|t| (t.id.clone(), t.label.clone()))
        .collect();
    let prop_labels: HashMap<String, String> = properties
        .iter()
        .map(|p| (p.id.clone(), p.label.clone()))
        .collect();

    if let Some(parent) = output_db.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let mut conn = Connection::open(output_db).map_err(|e| e.to_string())?;
    ensure_graph_schema(&conn)?;
    if args.replace {
        clear_graph_tables(&conn)?;
    }

    // Create file-backed TEMP staging tables so RAM stays bounded (< 400 MB) even on 1+ GB corpora.
    conn.execute_batch(
        "
        DROP TABLE IF EXISTS temp._stg_stmt;
        DROP TABLE IF EXISTS temp._stg_src;
        DROP TABLE IF EXISTS temp._stg_bkey;
        DROP TABLE IF EXISTS temp._stg_attr;
        CREATE TEMP TABLE _stg_stmt (
            stmt_id TEXT PRIMARY KEY,
            subject_id TEXT NOT NULL,
            property_id TEXT NOT NULL,
            value_type TEXT,
            value_id TEXT,
            value_json TEXT NOT NULL,
            quals_json TEXT,
            refs_json TEXT
        );
        CREATE TEMP TABLE _stg_src (
            dedupe_key TEXT PRIMARY KEY,
            source_id TEXT NOT NULL,
            stmt_id TEXT NOT NULL,
            subject_id TEXT NOT NULL,
            property_id TEXT NOT NULL,
            ref_json TEXT NOT NULL
        );
        CREATE TEMP TABLE _stg_bkey (
            browse_key TEXT PRIMARY KEY,
            entity_id TEXT NOT NULL
        );
        CREATE TEMP TABLE _stg_attr (
            entity_id TEXT PRIMARY KEY,
            attrs_json TEXT NOT NULL
        );
        ",
    )
    .map_err(|e| format!("failed creating staging tables: {e}"))?;

    let mut counts = GraphCounts::default();
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    let (entities_map, mapped_ids, prop_labels_out) = {
        let mut b = StreamingBuilder::new(&tx, not_a_party, excluded_prefixes, prop_labels)?;

        for t in &entity_types {
            let mut attrs = JsonMap::new();
            attrs.insert("registry".to_string(), json!("entity-types"));
            b.add_entity(&t.id, &[], Some(&t.label), Some(&t.description), Some("entity-type"), None, None, None, None, attrs)?;
        }

        let browse_election_source = b.add_synthetic_source(
            "civgraph-browse-election-index",
            "Civgraph Browse election index",
            "generated-browse-index",
        )?;
        let browse_person_source = b.add_synthetic_source(
            "civgraph-browse-person-index",
            "Civgraph Browse person index",
            "generated-browse-index",
        )?;

        // 1. Sources (streamed in chunks)
        for_each_browse_chunk(browse_dir, "sources.json", |items| {
            for item in &items {
                let raw_id = val_str(item, "id");
                if b.excluded_source_prefixes.iter().any(|p| raw_id.starts_with(p)) {
                    continue;
                }
                let seed_key = val_opt_str(item, "id")
                    .or_else(|| val_opt_str(item, "slug"))
                    .or_else(|| val_opt_str(item, "title"))
                    .unwrap_or_default();
                let id = make_entity_id("source", &seed_key);
                let label = val_opt_str(item, "title")
                    .or_else(|| val_opt_str(item, "id"))
                    .unwrap_or_else(|| "Source".to_string());
                let desc = val_opt_str(item, "description")
                    .or_else(|| val_opt_str(item, "subtitle"))
                    .unwrap_or_default();
                let bslug = val_opt_str(item, "slug").unwrap_or_else(|| slugify(&seed_key));
                let mut attrs = JsonMap::new();
                if let Some(cat) = val_opt_str(item, "category") {
                    attrs.insert("sourceCategory".to_string(), json!(cat));
                }
                if let Some(d) = val_opt_str(item, "date") {
                    attrs.insert("date".to_string(), json!(d));
                }
                b.add_entity(&id, &[TYPE_SOURCE], Some(&label), Some(&desc), None, Some("sources"), Some(&bslug), val_opt_str(item, "browseUrl").as_deref(), val_opt_str(item, "url").as_deref(), attrs)?;
                b.add_browse_mappings("sources", item, &id)?;
                for f in ["id", "slug", "title"] {
                    if let Some(k) = val_opt_str(item, f) {
                        b.source_by_key.insert(normalize_key(&k), id.clone());
                    }
                }
                if let Some(cat) = val_opt_str(item, "category") {
                    b.add_statement(&id, PROP_SOURCE_KIND, json!({ "type": "string", "value": cat }), &[], &[])?;
                }
                if let Some(d) = val_opt_str(item, "date") {
                    b.add_date_statements(&id, &d, &[])?;
                }
                if let Some(u) = val_opt_str(item, "url") {
                    b.add_statement(&id, PROP_URL, json!({ "type": "url", "value": u }), &[], &[])?;
                }
                if let Some(prov) = item.get("provider") {
                    let provs: Vec<String> = match prov {
                        JsonValue::Array(arr) => arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect(),
                        JsonValue::String(s) => vec![s.clone()],
                        _ => Vec::new(),
                    };
                    for p in provs {
                        let pid = b.get_provider(&p)?;
                        b.add_statement(&id, PROP_PROVIDER, json!({ "type": "entity", "id": pid }), &[], &[])?;
                    }
                }
                if let Some(dls) = item.get("downloads").and_then(|v| v.as_array()) {
                    for dl in dls {
                        if let Some(u) = val_opt_str(dl, "url") {
                            let lbl = val_opt_str(dl, "label").or_else(|| val_opt_str(dl, "name")).unwrap_or_else(|| u.clone());
                            let fmt = val_str(dl, "type");
                            let fid = b.get_source_file(&u, &lbl, &fmt, &label, "source-download")?;
                            let mut quals = Vec::new();
                            if !fmt.is_empty() {
                                quals.push(json!({ "propertyId": PROP_FILE_FORMAT, "value": { "type": "string", "value": fmt } }));
                            }
                            quals.push(json!({ "propertyId": PROP_URL, "value": { "type": "url", "value": u } }));
                            b.add_statement(&id, PROP_DOWNLOAD, json!({ "type": "entity", "id": fid }), &quals, &[])?;
                        }
                    }
                }
                if let Some(refs) = item.get("references").and_then(|v| v.as_array()) {
                    for r in refs {
                        if let Some(u) = val_opt_str(r, "url") {
                            let rlbl = val_opt_str(r, "label").or_else(|| val_opt_str(r, "title")).unwrap_or_else(|| u.clone());
                            let rkind = val_opt_str(r, "role").or_else(|| val_opt_str(r, "source")).unwrap_or_else(|| "source-reference".to_string());
                            let sid = b.get_generic_source(&rlbl, Some(&u), Some("source-reference"))?;
                            let quals = vec![
                                json!({ "propertyId": PROP_URL, "value": { "type": "url", "value": u } }),
                                json!({ "propertyId": PROP_SOURCE_KIND, "value": { "type": "string", "value": rkind } }),
                            ];
                            b.add_statement(&id, PROP_SOURCE, json!({ "type": "entity", "id": sid }), &quals, &[])?;
                        }
                    }
                }
            }
            Ok(())
        })?;

        // 2. Maps
        for_each_browse_chunk(browse_dir, "maps.json", |items| {
            for item in &items {
                let seed_key = val_opt_str(item, "slug")
                    .or_else(|| val_opt_str(item, "id"))
                    .or_else(|| val_opt_str(item, "title"))
                    .unwrap_or_default();
                let id = make_entity_id("map-layer", &seed_key);
                let label = val_opt_str(item, "title")
                    .or_else(|| val_opt_str(item, "id"))
                    .unwrap_or_else(|| "Map layer".to_string());
                let desc = val_opt_str(item, "description")
                    .or_else(|| val_opt_str(item, "subtitle"))
                    .unwrap_or_default();
                let bslug = val_opt_str(item, "slug").unwrap_or_else(|| slugify(&seed_key));
                let mut attrs = JsonMap::new();
                for k in ["category", "categoryId", "group", "date", "sourceMapId", "layerId"] {
                    if let Some(v) = val_opt_str(item, k) {
                        attrs.insert(k.to_string(), json!(v));
                    }
                }
                b.add_entity(&id, &[TYPE_MAP_LAYER], Some(&label), Some(&desc), None, Some("maps"), Some(&bslug), val_opt_str(item, "browseUrl").as_deref(), None, attrs)?;
                b.add_browse_mappings("maps", item, &id)?;
                for f in ["id", "slug", "sourceMapId", "layerId", "title"] {
                    if let Some(k) = val_opt_str(item, f) {
                        b.map_layer_by_key.entry(normalize_key(&k)).or_insert_with(|| id.clone());
                    }
                }
                if let Some(cat) = val_opt_str(item, "category") {
                    let val = match b.get_map_category(&cat)? {
                        Some(cid) => json!({ "type": "entity", "id": cid }),
                        None => json!({ "type": "string", "value": cat }),
                    };
                    b.add_statement(&id, PROP_MAP_CATEGORY, val, &[], &[])?;
                }
                if let Some(d) = val_opt_str(item, "date") {
                    b.add_date_statements(&id, &d, &[])?;
                }
                if let Some(iu) = val_opt_str(item, "interactiveUrl") {
                    b.add_statement(&id, PROP_INTERACTIVE_URL, json!({ "type": "url", "value": iu }), &[], &[])?;
                }
                if let Some(prov) = item.get("provider") {
                    let provs: Vec<String> = match prov {
                        JsonValue::Array(arr) => arr.iter().filter_map(|v| v.as_str().map(|s| s.to_string())).collect(),
                        JsonValue::String(s) => vec![s.clone()],
                        _ => Vec::new(),
                    };
                    for p in provs {
                        let pid = b.get_provider(&p)?;
                        b.add_statement(&id, PROP_PROVIDER, json!({ "type": "entity", "id": pid }), &[], &[])?;
                    }
                }
                if let Some(sfs) = item.get("sourceFiles").and_then(|v| v.as_array()) {
                    for sf in sfs {
                        if let Some(u) = val_opt_str(sf, "url") {
                            let lbl = val_str(sf, "label");
                            let fid = b.get_source_file(&u, &lbl, "", &label, "map-source-file")?;
                            let mut quals = Vec::new();
                            if !lbl.is_empty() {
                                quals.push(json!({ "propertyId": PROP_FILE_FORMAT, "value": { "type": "string", "value": lbl } }));
                            }
                            quals.push(json!({ "propertyId": PROP_URL, "value": { "type": "url", "value": u } }));
                            b.add_statement(&id, PROP_SOURCE_FILE, json!({ "type": "entity", "id": fid }), &quals, &[])?;
                        }
                    }
                }
            }
            Ok(())
        })?;

        // 3. Features
        for_each_browse_chunk(browse_dir, "features.json", |items| {
            for item in &items {
                let seed_key = val_opt_str(item, "slug")
                    .or_else(|| val_opt_str(item, "id"))
                    .or_else(|| val_opt_str(item, "sourceMapId"))
                    .or_else(|| val_opt_str(item, "title"))
                    .unwrap_or_default();
                let id = make_entity_id("feature-group", &seed_key);
                let label = val_opt_str(item, "title")
                    .or_else(|| val_opt_str(item, "id"))
                    .unwrap_or_else(|| "Feature group".to_string());
                let bslug = val_opt_str(item, "slug").unwrap_or_else(|| slugify(&seed_key));
                let map_key = val_opt_str(item, "sourceMapId")
                    .or_else(|| val_opt_str(item, "mapId"))
                    .or_else(|| val_opt_str(item, "id"));
                let map_layer_id = if let Some(mk) = map_key {
                    let nk = normalize_key(&mk);
                    if let Some(existing) = b.map_layer_by_key.get(&nk) {
                        Some(existing.clone())
                    } else {
                        let lid = make_entity_id("map-layer", &mk);
                        b.add_entity(&lid, &[TYPE_MAP_LAYER], Some(&mk), None, None, None, None, None, None, JsonMap::new())?;
                        b.map_layer_by_key.insert(nk, lid.clone());
                        Some(lid)
                    }
                } else {
                    None
                };
                let mut attrs = JsonMap::new();
                if let Some(fc) = item.get("featureCount") {
                    attrs.insert("featureCount".to_string(), fc.clone());
                }
                if let Some(sm) = val_opt_str(item, "sourceMapId") {
                    attrs.insert("sourceMapId".to_string(), json!(sm));
                }
                b.add_entity(&id, &[TYPE_FEATURE_GROUP], Some(&label), val_opt_str(item, "description").as_deref(), None, Some("features"), Some(&bslug), val_opt_str(item, "browseUrl").as_deref(), None, attrs)?;
                b.add_browse_mappings("features", item, &id)?;
                if let Some(ref mlid) = map_layer_id {
                    b.add_statement(&id, PROP_FEATURE_IN_LAYER, json!({ "type": "entity", "id": mlid }), &[], &[])?;
                }
                if let Some(fc) = item.get("featureCount").and_then(|v| v.as_f64()) {
                    b.add_statement(&id, PROP_FEATURE_COUNT, json!({ "type": "number", "value": fc }), &[], &[])?;
                }
                if let Some(si) = val_opt_str(item, "spatialIndexUrl") {
                    b.add_statement(&id, PROP_SPATIAL_INDEX, json!({ "type": "url", "value": si }), &[], &[])?;
                }
                if let Some(rels) = item.get("relatedElections").and_then(|v| v.as_array()) {
                    for rel in rels {
                        let eid = b.get_election(rel)?;
                        let mut quals = Vec::new();
                        if let Some(d) = val_opt_str(rel, "date") {
                            quals.push(json!({ "propertyId": PROP_DATE, "value": { "type": "date", "value": d } }));
                        }
                        b.add_statement(&id, PROP_RELATED_ELECTION, json!({ "type": "entity", "id": eid }), &quals, &[])?;
                    }
                }
                if let Some(samples) = item.get("sampleFeatures").and_then(|v| v.as_array()) {
                    for sf in samples {
                        let fname = val_opt_str(sf, "name").or_else(|| val_opt_str(sf, "label")).unwrap_or_else(|| "feature".to_string());
                        let bbox_str = json_to_js_string(sf.get("bbox").unwrap_or(&json!([])));
                        let fid = make_entity_id("geographic-feature", &format!("{seed_key}|{fname}|{bbox_str}"));
                        let mut fattrs = JsonMap::new();
                        fattrs.insert("featureGroupId".to_string(), json!(id));
                        b.add_entity(&fid, &[TYPE_GEOGRAPHIC_FEATURE], Some(&fname), Some(&label), None, None, None, None, None, fattrs)?;
                        b.add_statement(&id, PROP_HAS_FEATURE, json!({ "type": "entity", "id": fid }), &[], &[])?;
                        if let Some(ref mlid) = map_layer_id {
                            b.add_statement(&fid, PROP_FEATURE_IN_LAYER, json!({ "type": "entity", "id": mlid }), &[], &[])?;
                        }
                        if let Some(bbox) = sf.get("bbox").and_then(|v| v.as_array()) {
                            let joined: Vec<String> = bbox.iter().map(json_to_js_string).collect();
                            b.add_statement(&fid, PROP_BOUNDING_BOX, json!({ "type": "string", "value": joined.join(",") }), &[], &[])?;
                        }
                    }
                }
            }
            Ok(())
        })?;

        // 4. Parties
        for_each_browse_chunk(browse_dir, "parties.json", |items| {
            for item in &items {
                let seed_key = val_opt_str(item, "slug")
                    .or_else(|| val_opt_str(item, "id"))
                    .or_else(|| val_opt_str(item, "title"))
                    .unwrap_or_default();
                let id = make_entity_id("party", &seed_key);
                let label = val_opt_str(item, "title")
                    .or_else(|| val_opt_str(item, "canonicalName"))
                    .or_else(|| val_opt_str(item, "id"))
                    .unwrap_or_else(|| "Party / label".to_string());
                let bslug = val_opt_str(item, "slug").unwrap_or_else(|| slugify(&label));
                let mut attrs = JsonMap::new();
                for k in ["firstYear", "lastYear", "occurrenceCount", "fileCount", "relatedElectionCount", "colour"] {
                    if let Some(v) = item.get(k) {
                        attrs.insert(k.to_string(), v.clone());
                    }
                }
                b.add_entity(&id, &[TYPE_PARTY], Some(&label), val_opt_str(item, "subtitle").as_deref(), None, Some("parties"), Some(&bslug), val_opt_str(item, "browseUrl").as_deref(), None, attrs)?;
                b.add_browse_mappings("parties", item, &id)?;
                for f in ["title", "canonicalName", "id", "slug"] {
                    if let Some(alias) = val_opt_str(item, f) {
                        let nk = normalize_name(&alias);
                        if !nk.is_empty() {
                            b.party_by_name.entry(nk).or_insert_with(|| id.clone());
                        }
                    }
                }
                if let Some(obs) = item.get("observedNames").and_then(|v| v.as_array()) {
                    for a in obs {
                        if let Some(s) = a.as_str() {
                            let nk = normalize_name(s);
                            if !nk.is_empty() {
                                b.party_by_name.entry(nk).or_insert_with(|| id.clone());
                            }
                        }
                    }
                }
            }
            Ok(())
        })?;

        // 5. Elections
        let el_ref = vec![b.browse_reference(&browse_election_source)];
        for_each_browse_chunk(browse_dir, "elections.json", |items| {
            for item in &items {
                let key = val_opt_str(item, "key")
                    .or_else(|| val_opt_str(item, "id"))
                    .unwrap_or_else(|| format!("{}:{}", val_opt_str(item, "title").unwrap_or_else(|| "election".to_string()), val_str(item, "date")));
                let id = make_entity_id("election", &key);
                let label = val_opt_str(item, "title")
                    .or_else(|| val_opt_str(item, "resultName"))
                    .or_else(|| val_opt_str(item, "key"))
                    .unwrap_or_else(|| "Election".to_string());
                let bslug = val_opt_str(item, "slug").unwrap_or_else(|| slugify(&key));
                let body_id = match val_opt_str(item, "body") {
                    Some(body) => Some(b.get_body(&body)?),
                    None => None,
                };
                let mut attrs = JsonMap::new();
                for k in ["key", "entryKind", "body", "date", "year", "category", "contestType", "kind", "votingSystem", "contestStatus"] {
                    if let Some(v) = item.get(k) {
                        attrs.insert(k.to_string(), v.clone());
                    }
                }
                b.add_entity(&id, &[TYPE_ELECTION], Some(&label), val_opt_str(item, "subtitle").or_else(|| val_opt_str(item, "description")).as_deref(), None, Some("elections"), Some(&bslug), val_opt_str(item, "browseUrl").as_deref(), None, attrs)?;
                b.add_browse_mappings("elections", item, &id)?;
                if let Some(k) = val_opt_str(item, "key") { b.election_by_key.insert(normalize_key(&k), id.clone()); }
                if let Some(i) = val_opt_str(item, "id") { b.election_by_key.insert(normalize_key(&i), id.clone()); }
                if let Some(ref bid) = body_id {
                    b.add_statement(&id, PROP_ELECTED_BODY, json!({ "type": "entity", "id": bid }), &[], &el_ref)?;
                }
                let date_opt = val_opt_str(item, "date");
                if let Some(ref d) = date_opt {
                    b.add_date_statements(&id, d, &el_ref)?;
                }
                if let Some(entries) = item.get("resultEntries").and_then(|v| v.as_array()) {
                    for entry in entries {
                        let ckey = val_str(entry, "key");
                        let cname = val_opt_str(entry, "resultName").or_else(|| val_opt_str(entry, "title")).unwrap_or_else(|| ckey.clone());
                        let cid = b.get_contest(item, &ckey, &cname, val_opt_str(entry, "browseUrl").as_deref())?;
                        let mut quals = vec![json!({ "propertyId": PROP_CONSTITUENCY, "value": { "type": "string", "value": cname } })];
                        if let Some(ref d) = date_opt {
                            quals.push(json!({ "propertyId": PROP_DATE, "value": { "type": "date", "value": d } }));
                        }
                        b.add_statement(&id, PROP_HAS_CONTEST, json!({ "type": "entity", "id": cid }), &quals, &el_ref)?;
                        b.add_statement(&cid, PROP_CONTEST_IN_ELECTION, json!({ "type": "entity", "id": id }), &[], &el_ref)?;
                        if !cname.is_empty() {
                            b.add_statement(&cid, PROP_CONSTITUENCY, json!({ "type": "string", "value": cname }), &[], &el_ref)?;
                        }
                    }
                }
                if let Some(ps) = item.get("partySummary").and_then(|v| v.as_array()) {
                    for p in ps {
                        let plabel = val_opt_str(p, "party").or_else(|| val_opt_str(p, "name")).or_else(|| val_opt_str(p, "label")).unwrap_or_default();
                        if plabel.is_empty() || b.not_a_party.contains(&plabel) {
                            continue;
                        }
                        let pid = b.get_party(&plabel)?;
                        let mut quals = Vec::new();
                        if let Some(ref d) = date_opt {
                            quals.push(json!({ "propertyId": PROP_DATE, "value": { "type": "date", "value": d } }));
                        }
                        if let Some(ref bid) = body_id {
                            quals.push(json!({ "propertyId": PROP_ELECTED_BODY, "value": { "type": "entity", "id": bid } }));
                        }
                        for (field, prop) in [("stood", PROP_STOOD), ("seats", PROP_SEATS), ("votes", PROP_VOTES), ("share", PROP_VOTE_SHARE)] {
                            if let Some(n) = p.get(field).and_then(|v| v.as_f64()) {
                                quals.push(json!({ "propertyId": prop, "value": { "type": "number", "value": n } }));
                            }
                        }
                        b.add_statement(&pid, PROP_APPEARED_IN_ELECTION, json!({ "type": "entity", "id": id }), &quals, &el_ref)?;
                    }
                }
            }
            Ok(())
        })?;

        // 6. Persons (streamed 4 shards at a time!)
        let person_ref = vec![b.browse_reference(&browse_person_source)];
        static QID_RE: OnceLock<Regex> = OnceLock::new();
        let qid_re = QID_RE.get_or_init(|| Regex::new(r"^Q[1-9]\d*$").unwrap());

        for_each_browse_chunk(browse_dir, "persons.json", |items| {
            for item in &items {
                let seed_key = val_opt_str(item, "slug")
                    .or_else(|| val_opt_str(item, "id"))
                    .or_else(|| val_opt_str(item, "name"))
                    .or_else(|| val_opt_str(item, "title"))
                    .unwrap_or_default();
                let id = make_entity_id("person", &seed_key);
                let label = val_opt_str(item, "name")
                    .or_else(|| val_opt_str(item, "title"))
                    .or_else(|| val_opt_str(item, "id"))
                    .unwrap_or_else(|| "Person".to_string());
                let bslug = val_opt_str(item, "slug").unwrap_or_else(|| slugify(&label));
                let mut attrs = JsonMap::new();
                for k in ["firstYear", "lastYear", "relatedElectionCount"] {
                    if let Some(v) = item.get(k) { attrs.insert(k.to_string(), v.clone()); }
                }
                if let Some(totals) = item.get("totals") {
                    if let Some(v) = totals.get("stood") { attrs.insert("contestsStood".to_string(), v.clone()); }
                    if let Some(v) = totals.get("elected") { attrs.insert("contestsElected".to_string(), v.clone()); }
                    if let Some(v) = totals.get("firstPrefs") { attrs.insert("firstPreferenceVotes".to_string(), v.clone()); }
                }
                b.add_entity(&id, &[TYPE_PERSON], Some(&label), val_opt_str(item, "subtitle").as_deref(), None, Some("persons"), Some(&bslug), val_opt_str(item, "browseUrl").as_deref(), None, attrs)?;
                b.add_browse_mappings("persons", item, &id)?;
                let nk = normalize_name(&label);
                if !nk.is_empty() {
                    b.person_by_name.entry(nk).or_insert_with(|| id.clone());
                }

                if let Some(wd) = val_opt_str(item, "wikidata") {
                    if qid_re.is_match(&wd) {
                        let url = format!("https://www.wikidata.org/wiki/{wd}");
                        let sid = b.get_generic_source("Wikidata", Some("https://www.wikidata.org/"), Some("wikidata"))?;
                        let r = json!({ "sourceId": sid, "sourceTitle": "Wikidata", "sourceUrl": url });
                        b.add_statement(&id, PROP_SAME_AS, json!({ "type": "url", "value": url }), &[], &[r])?;
                    }
                }

                if let Some(plist) = item.get("parties").and_then(|v| v.as_array()) {
                    for p in plist {
                        let plabel = match p {
                            JsonValue::String(s) => s.clone(),
                            JsonValue::Object(_) => val_opt_str(p, "name").or_else(|| val_opt_str(p, "title")).unwrap_or_default(),
                            _ => String::new(),
                        };
                        if plabel.is_empty() || b.not_a_party.contains(&plabel) { continue; }
                        let pid = b.get_party(&plabel)?;
                        b.add_statement(
                            &id,
                            PROP_MEMBER_OF_PARTY,
                            json!({ "type": "entity", "id": pid }),
                            &[json!({ "propertyId": PROP_SOURCE_KIND, "value": { "type": "string", "value": "Browse person party summary" } })],
                            &person_ref,
                        )?;
                    }
                }

                if let Some(elist) = item.get("elections").and_then(|v| v.as_array()) {
                    for el in elist {
                        let eid = b.get_election(el)?;
                        let constituency = val_str(el, "constituency");
                        let cid = b.get_contest(el, &constituency, &constituency, None)?;
                        let party_raw = val_opt_str(el, "party");
                        let party_id = match party_raw.as_deref().filter(|p| !b.not_a_party.contains(*p)) {
                            Some(p) => Some(b.get_party(p)?),
                            None => None,
                        };
                        let status = val_str(el, "status");
                        let cand_seed = format!("{id}|{cid}|{}|{status}", party_id.as_deref().or(party_raw.as_deref()).unwrap_or(""));
                        let cand_id = make_entity_id("candidature", &cand_seed);
                        let cand_label = format!(
                            "{label} - {}",
                            if !constituency.is_empty() { constituency.as_str() } else { el.get("title").and_then(|v| v.as_str()).unwrap_or("") }
                        );
                        let mut cattrs = JsonMap::new();
                        cattrs.insert("personId".to_string(), json!(id));
                        cattrs.insert("electionId".to_string(), json!(eid));
                        cattrs.insert("contestId".to_string(), json!(cid));
                        if let Some(ref pid) = party_id { cattrs.insert("partyId".to_string(), json!(pid)); }
                        if let Some(ek) = val_opt_str(el, "key") { cattrs.insert("electionKey".to_string(), json!(ek)); }
                        if !constituency.is_empty() { cattrs.insert("constituency".to_string(), json!(constituency)); }
                        b.add_entity(&cand_id, &[TYPE_CANDIDATURE], Some(&cand_label), None, None, None, None, None, None, cattrs)?;

                        let mut quals = Vec::new();
                        if let Some(d) = val_opt_str(el, "date") { quals.push(json!({ "propertyId": PROP_DATE, "value": { "type": "date", "value": d } })); }
                        if !constituency.is_empty() { quals.push(json!({ "propertyId": PROP_CONSTITUENCY, "value": { "type": "string", "value": constituency } })); }
                        if !status.is_empty() { quals.push(json!({ "propertyId": PROP_CANDIDATURE_STATUS, "value": { "type": "string", "value": status } })); }
                        if let Some(eb) = el.get("elected").and_then(|v| v.as_bool()) { quals.push(json!({ "propertyId": PROP_ELECTED, "value": { "type": "boolean", "value": eb } })); }
                        if let Some(fp) = el.get("firstPrefs").and_then(|v| v.as_f64()) { quals.push(json!({ "propertyId": PROP_FIRST_PREF_VOTES, "value": { "type": "number", "value": fp } })); }
                        if let Some(ref pid) = party_id { quals.push(json!({ "propertyId": PROP_MEMBER_OF_PARTY, "value": { "type": "entity", "id": pid } })); }

                        b.add_statement(&id, PROP_STOOD_IN_ELECTION, json!({ "type": "entity", "id": eid }), &quals, &person_ref)?;
                        b.add_statement(&id, PROP_HAS_CANDIDATURE, json!({ "type": "entity", "id": cand_id }), &quals, &person_ref)?;
                        b.add_statement(&cand_id, PROP_CANDIDATE, json!({ "type": "entity", "id": id }), &[], &person_ref)?;
                        b.add_statement(&cand_id, PROP_CONTEST, json!({ "type": "entity", "id": cid }), &[], &person_ref)?;
                        b.add_statement(&cand_id, PROP_STOOD_IN_ELECTION, json!({ "type": "entity", "id": eid }), &[], &person_ref)?;
                        if let Some(ref pid) = party_id {
                            b.add_statement(&cand_id, PROP_MEMBER_OF_PARTY, json!({ "type": "entity", "id": pid }), &[], &person_ref)?;
                        }
                        if !status.is_empty() {
                            b.add_statement(&cand_id, PROP_CANDIDATURE_STATUS, json!({ "type": "string", "value": status }), &[], &person_ref)?;
                        }
                        if let Some(eb) = el.get("elected").and_then(|v| v.as_bool()) {
                            b.add_statement(&cand_id, PROP_ELECTED, json!({ "type": "boolean", "value": eb }), &[], &person_ref)?;
                        }
                        if let Some(fp) = el.get("firstPrefs").and_then(|v| v.as_f64()) {
                            b.add_statement(&cand_id, PROP_FIRST_PREF_VOTES, json!({ "type": "number", "value": fp }), &[], &person_ref)?;
                        }
                        if let Some(d) = val_opt_str(el, "date") {
                            b.add_date_statements(&cand_id, &d, &person_ref)?;
                        }
                    }
                }
            }
            Ok(())
        })?;

        // 7. Register of interests
        for_each_browse_chunk(browse_dir, "register-interests.json", |items| {
            for rec in &items {
                let member_name = val_str(rec, "memberName");
                let elected_body = val_opt_str(rec, "electedBody").or_else(|| val_opt_str(rec, "chamber")).unwrap_or_default();
                let date_str = val_str(rec, "date");
                let rec_seed = val_opt_str(rec, "id").unwrap_or_else(|| format!("{member_name}|{elected_body}|{date_str}"));
                let rec_id = make_entity_id("register-record", &rec_seed);
                let body_id = b.get_body(&elected_body)?;
                let office_id = b.get_office(&val_str(rec, "memberType"))?;
                let pnk = normalize_name(&member_name);
                let person_id = if let Some(existing) = b.person_by_name.get(&pnk) {
                    existing.clone()
                } else {
                    let lbl = if member_name.is_empty() { "Unnamed person" } else { member_name.as_str() };
                    let pid = make_entity_id("person", lbl);
                    b.add_entity(&pid, &[TYPE_PERSON], Some(lbl), None, None, None, None, None, None, JsonMap::new())?;
                    if !pnk.is_empty() { b.person_by_name.insert(pnk, pid.clone()); }
                    pid
                };

                let label = val_opt_str(rec, "title").unwrap_or_else(|| format!("{member_name} - {elected_body} - {date_str}"));
                let bslug = val_opt_str(rec, "slug").unwrap_or_else(|| slugify(&rec_seed));
                b.add_entity(&rec_id, &[TYPE_REGISTER_RECORD], Some(&label), val_opt_str(rec, "interestSummary").or_else(|| val_opt_str(rec, "description")).as_deref(), None, Some("register-interests"), Some(&bslug), val_opt_str(rec, "browseUrl").as_deref(), None, JsonMap::new())?;
                b.add_browse_mappings("register-interests", rec, &rec_id)?;
                b.add_statement(&person_id, PROP_REGISTER_RECORD, json!({ "type": "entity", "id": rec_id }), &[], &[])?;
                b.add_statement(&rec_id, PROP_ELECTED_BODY, json!({ "type": "entity", "id": body_id }), &[], &[])?;
                b.add_statement(&rec_id, PROP_POLITICAL_OFFICE, json!({ "type": "entity", "id": office_id }), &[], &[])?;
                if !date_str.is_empty() { b.add_date_statements(&rec_id, &date_str, &[])?; }
                if let Some(interests) = rec.get("interests").and_then(|v| v.as_array()) {
                    for intr in interests {
                        let cat = val_str(intr, "category");
                        let itext = val_opt_str(intr, "interestText").or_else(|| val_opt_str(intr, "interestSummary")).unwrap_or_default();
                        let iseed = val_opt_str(intr, "id").unwrap_or_else(|| format!("{rec_id}|{cat}|{itext}"));
                        let iid = make_entity_id("register-interest", &iseed);
                        b.add_entity(&iid, &[TYPE_REGISTER_INTEREST], Some(if cat.is_empty() { "Register interest" } else { &cat }), Some(&itext), None, None, None, None, None, JsonMap::new())?;
                        let mut quals = Vec::new();
                        if !cat.is_empty() { quals.push(json!({ "propertyId": PROP_INTEREST_CATEGORY, "value": { "type": "string", "value": cat } })); }
                        if let Some(sc) = intr.get("sourceCount").and_then(|v| v.as_f64()) { quals.push(json!({ "propertyId": PROP_SOURCE_ROW_COUNT, "value": { "type": "number", "value": sc } })); }
                        if let Some(ec) = val_opt_str(intr, "extractionConfidence") { quals.push(json!({ "propertyId": PROP_EXTRACTION_CONFIDENCE, "value": { "type": "string", "value": ec } })); }
                        b.add_statement(&rec_id, PROP_DECLARED_INTEREST, json!({ "type": "entity", "id": iid }), &quals, &[])?;
                        if !cat.is_empty() { b.add_statement(&iid, PROP_INTEREST_CATEGORY, json!({ "type": "string", "value": cat }), &[], &[])?; }
                        if !itext.is_empty() { b.add_statement(&iid, PROP_INTEREST_TEXT, json!({ "type": "string", "value": itext }), &[], &[])?; }
                        let is_none = intr.get("isNone").and_then(|v| v.as_bool()).unwrap_or(false);
                        b.add_statement(&iid, PROP_NIL_RETURN, json!({ "type": "boolean", "value": is_none }), &[], &[])?;
                    }
                }
            }
            Ok(())
        })?;

        // 8. Name statements for all entities
        let name_pairs: Vec<(String, String)> = b
            .entities
            .values()
            .filter(|e| !e.label.is_empty())
            .map(|e| (e.id.clone(), e.label.clone()))
            .collect();
        for (eid, lbl) in name_pairs {
            b.add_statement(&eid, PROP_NAME, json!({ "type": "string", "value": lbl }), &[], &[])?;
        }

        (b.entities, b.mapped_entity_ids, b.prop_labels)
    };

    // Index staging tables for fast ordered streaming!
    tx.execute_batch(
        "
        CREATE INDEX temp._stg_stmt_subj ON _stg_stmt(subject_id, property_id, stmt_id);
        CREATE INDEX temp._stg_stmt_val ON _stg_stmt(value_id) WHERE value_type = 'entity' AND value_id IS NOT NULL;
        CREATE INDEX temp._stg_src_sid ON _stg_src(source_id);
        ",
    )
    .map_err(|e| format!("failed indexing staging tables: {e}"))?;

    // Sort entities deterministically
    let mut sorted_entities: Vec<&CompactEntity> = entities_map.values().collect();
    sorted_entities.sort_by(|a, b| en_cmp(&a.id, &b.id));

    let public_ids = build_public_entity_id_set(&sorted_entities, &mapped_ids);
    drop(mapped_ids);

    // Compact public summaries (only slug, label, type_labels kept for reverse/source joins!)
    struct MiniSummary {
        slug: String,
        label: String,
        type_labels: Vec<String>,
    }
    let mut mini_summaries: HashMap<String, MiniSummary> = HashMap::with_capacity(public_ids.len());
    let mut by_slug: BTreeMap<String, String> = BTreeMap::new();

    // 9. Write graph_entities in chunks of 10,000 rows (parallel row_hash!)
    {
        let mut get_attr = tx
            .prepare("SELECT attrs_json FROM _stg_attr WHERE entity_id = ?")
            .map_err(|e| e.to_string())?;
        let mut stmt = tx
            .prepare(
                "INSERT INTO graph_entities (entity_id, shard, ord, slug, label, label_norm, entity, summary, search, row_hash, row_hash_n)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;

        for (chunk_idx, chunk) in sorted_entities.chunks(10_000).enumerate() {
            let base_idx = chunk_idx * 10_000;
            let mut chunk_attrs: Vec<Option<String>> = Vec::with_capacity(chunk.len());
            for e in chunk {
                let a: Option<String> = get_attr
                    .query_row([&e.id], |r| r.get::<_, String>(0))
                    .ok();
                chunk_attrs.push(a);
                if !public_ids.contains(&e.id) {
                    continue;
                }
                let slug = slugify(
                    e.browse_slug
                        .as_deref()
                        .filter(|s| !s.is_empty())
                        .unwrap_or(if e.label.is_empty() { &e.id } else { &e.label }),
                );
                let tlabels: Vec<String> = e
                    .type_ids
                    .iter()
                    .map(|tid| type_labels.get(tid).cloned().unwrap_or_else(|| tid.clone()))
                    .collect();
                by_slug.entry(slug.clone()).or_insert_with(|| e.id.clone());
                mini_summaries.insert(
                    e.id.clone(),
                    MiniSummary {
                        slug,
                        label: e.label.clone(),
                        type_labels: tlabels,
                    },
                );
            }

            let rows: Vec<Vec<SqlValue>> = chunk
                .par_iter()
                .enumerate()
                .map(|(offset, e)| {
                    let idx = base_idx + offset;
                    let shard = (idx / ENTITY_SHARD_SIZE) as i64;
                    let ord = (idx % ENTITY_SHARD_SIZE) as i64;
                    let sum = mini_summaries.get(&e.id);
                    let slug_val = sum.map(|s| SqlValue::Text(s.slug.clone())).unwrap_or(SqlValue::Null);
                    let label_val = if e.label.is_empty() { SqlValue::Null } else { SqlValue::Text(e.label.clone()) };
                    let label_norm = SqlValue::Text(fold_search_text(&e.label));
                    let entity_json = SqlValue::Text(e.to_json_string(chunk_attrs[offset].as_deref()));

                    let (summary_val, search_val) = if let Some(s) = sum {
                        let mut smap = JsonMap::new();
                        smap.insert("slug".to_string(), json!(s.slug));
                        smap.insert("label".to_string(), json!(s.label));
                        smap.insert("typeIds".to_string(), json!(e.type_ids));
                        smap.insert("typeLabels".to_string(), json!(s.type_labels));
                        if let Some(ref bt) = e.browse_type { smap.insert("browseType".to_string(), json!(bt)); }
                        if let Some(ref bs) = e.browse_slug { smap.insert("browseSlug".to_string(), json!(bs)); }
                        if let Some(ref bu) = e.browse_url { smap.insert("browseUrl".to_string(), json!(bu)); }

                        let mut search_map = JsonMap::new();
                        search_map.insert("entityId".to_string(), json!(e.id));
                        if e.browse_slug.as_deref() != Some(s.slug.as_str()) {
                            search_map.insert("slug".to_string(), json!(s.slug));
                        }
                        search_map.insert("label".to_string(), json!(s.label));
                        search_map.insert("types".to_string(), json!(s.type_labels));
                        if let Some(ref bt) = e.browse_type { search_map.insert("browseType".to_string(), json!(bt)); }
                        if let Some(ref bs) = e.browse_slug { search_map.insert("browseSlug".to_string(), json!(bs)); }

                        (
                            SqlValue::Text(json_to_js_string(&JsonValue::Object(compact_map(smap)))),
                            SqlValue::Text(json_to_js_string(&JsonValue::Object(compact_map(search_map)))),
                        )
                    } else {
                        (SqlValue::Null, SqlValue::Null)
                    };

                    let mut vals = vec![
                        SqlValue::Text(e.id.clone()),
                        SqlValue::Integer(shard),
                        SqlValue::Integer(ord),
                        slug_val,
                        label_val,
                        label_norm,
                        entity_json,
                        summary_val,
                        search_val,
                    ];
                    let (h, hn) = row_hash(&vals);
                    vals.push(SqlValue::Text(h));
                    vals.push(SqlValue::Integer(hn));
                    vals
                })
                .collect();

            for vals in rows {
                stmt.execute(rusqlite::params_from_iter(vals.iter()))
                    .map_err(|e| e.to_string())?;
                counts.graph_entities += 1;
            }
        }
    }
    tx.execute("DROP TABLE IF EXISTS temp._stg_attr", []).map_err(|e| e.to_string())?;

    // Keep lightweight label+desc lookup for compactValue, drop heavy CompactEntity structs!
    let entity_label_desc: HashMap<String, (String, String)> = entities_map
        .into_iter()
        .map(|(id, e)| {
            let desc = truncate_text(&e.description, COMPACT_DESCRIPTION_LIMIT);
            (id, (e.label, desc))
        })
        .collect();

    // 10. Stream _stg_bkey + slug:<slug> -> graph_browse_keys in bounded chunks!
    {
        {
            let mut ins_slug_bkey = tx
                .prepare("INSERT OR IGNORE INTO _stg_bkey (browse_key, entity_id) VALUES (?, ?)")
                .map_err(|e| e.to_string())?;
            for (slug, eid) in by_slug {
                ins_slug_bkey
                    .execute(rusqlite::params![format!("slug:{slug}"), eid])
                    .map_err(|e| e.to_string())?;
            }
        }
        let mut read_bkey = tx
            .prepare("SELECT browse_key, entity_id FROM _stg_bkey ORDER BY browse_key")
            .map_err(|e| e.to_string())?;
        let mut ins_bk = tx
            .prepare("INSERT INTO graph_browse_keys (browse_key, entity_id, row_hash, row_hash_n) VALUES (?, ?, ?, ?)")
            .map_err(|e| e.to_string())?;
        let mut iter = read_bkey.query([]).map_err(|e| e.to_string())?;
        let mut batch: Vec<(String, String)> = Vec::with_capacity(25_000);
        let flush_bk = |batch: &mut Vec<(String, String)>, ins: &mut rusqlite::Statement<'_>, total: &mut usize| -> Result<(), String> {
            if batch.is_empty() { return Ok(()); }
            let rows: Vec<(String, String, String, i64)> = batch
                .par_iter()
                .map(|(k, eid)| {
                    let (h, hn) = row_hash(&[SqlValue::Text(k.clone()), SqlValue::Text(eid.clone())]);
                    (k.clone(), eid.clone(), h, hn)
                })
                .collect();
            for (k, eid, h, hn) in rows {
                ins.execute(rusqlite::params![k, eid, h, hn]).map_err(|e| e.to_string())?;
                *total += 1;
            }
            batch.clear();
            Ok(())
        };
        while let Some(r) = iter.next().map_err(|e| e.to_string())? {
            batch.push((r.get(0).map_err(|e| e.to_string())?, r.get(1).map_err(|e| e.to_string())?));
            if batch.len() >= 25_000 {
                flush_bk(&mut batch, &mut ins_bk, &mut counts.graph_browse_keys)?;
            }
        }
        flush_bk(&mut batch, &mut ins_bk, &mut counts.graph_browse_keys)?;
    }
    tx.execute("DROP TABLE IF EXISTS temp._stg_bkey", []).map_err(|e| e.to_string())?;

    // 11. Stream _stg_stmt -> graph_statements in bounded batches of 25,000 rows!
    {
        let compact_val = |v: &JsonValue| -> (String, String, String) {
            match v.get("type").and_then(|t| t.as_str()) {
                Some("entity") => {
                    let eid = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
                    let ld = entity_label_desc.get(eid);
                    let lbl = v
                        .get("label")
                        .and_then(|x| x.as_str())
                        .or_else(|| ld.map(|(l, _)| l.as_str()))
                        .unwrap_or(eid)
                        .to_string();
                    let desc = ld.map(|(_, d)| d.clone()).unwrap_or_default();
                    (lbl.clone(), lbl, desc)
                }
                Some("boolean") => {
                    let b = v.get("value").and_then(|x| x.as_bool()).unwrap_or(false);
                    let s = if b { "Yes" } else { "No" }.to_string();
                    (s.clone(), s, String::new())
                }
                _ => {
                    let s = match v.get("value") {
                        Some(JsonValue::String(x)) => x.clone(),
                        Some(JsonValue::Null) | None => String::new(),
                        Some(other) => json_to_js_string(other),
                    };
                    (s.clone(), s, String::new())
                }
            }
        };

        let mut read_stmt = tx
            .prepare("SELECT subject_id, stmt_id, property_id, value_json, quals_json, refs_json FROM _stg_stmt ORDER BY subject_id, property_id, stmt_id")
            .map_err(|e| e.to_string())?;
        let mut ins_gs = tx
            .prepare(
                "INSERT INTO graph_statements (subject_id, ord, statement_id, property_id, statement, row_hash, row_hash_n)
                 VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .map_err(|e| e.to_string())?;

        let mut rows_iter = read_stmt.query([]).map_err(|e| e.to_string())?;
        let mut cur_subj = String::new();
        let mut cur_ord: i64 = 0;
        let mut batch: Vec<(String, i64, String, String, String, Option<String>, Option<String>)> =
            Vec::with_capacity(25_000);

        let flush_batch = |batch: &mut Vec<(String, i64, String, String, String, Option<String>, Option<String>)>,
                           ins: &mut rusqlite::Statement<'_>,
                           total: &mut usize|
         -> Result<(), String> {
            if batch.is_empty() {
                return Ok(());
            }
            let computed: Vec<Vec<SqlValue>> = batch
                .par_iter()
                .map(|(subj, ord, sid, pid, vjson, qjson, rjson)| {
                    let plbl = prop_labels_out.get(pid).map(|s| s.as_str()).unwrap_or(pid.as_str());
                    let val: JsonValue = serde_json::from_str(vjson).unwrap_or(JsonValue::Null);
                    let (vlbl, vtxt, vdesc) = compact_val(&val);
                    let mut cmap = JsonMap::new();
                    cmap.insert("id".to_string(), json!(sid));
                    cmap.insert("propertyId".to_string(), json!(pid));
                    cmap.insert("propertyLabel".to_string(), json!(plbl));
                    if let Some(vt) = val.get("type") { cmap.insert("valueType".to_string(), vt.clone()); }
                    if let Some(vid) = val.get("id") { cmap.insert("valueId".to_string(), vid.clone()); }
                    if !vlbl.is_empty() { cmap.insert("valueLabel".to_string(), json!(vlbl)); }
                    if !vtxt.is_empty() { cmap.insert("valueText".to_string(), json!(vtxt)); }
                    if !vdesc.is_empty() { cmap.insert("valueDescription".to_string(), json!(vdesc)); }

                    if let Some(ref qj) = qjson {
                        if let Ok(JsonValue::Array(qarr)) = serde_json::from_str::<JsonValue>(qj) {
                            let qs: Vec<JsonValue> = qarr
                                .iter()
                                .map(|q| {
                                    let qpid = q.get("propertyId").and_then(|x| x.as_str()).unwrap_or("");
                                    let qplbl = prop_labels_out.get(qpid).map(|s| s.as_str()).unwrap_or(qpid);
                                    let qv = q.get("value").unwrap_or(&JsonValue::Null);
                                    let (qlbl, qtxt, _) = compact_val(qv);
                                    let mut qm = JsonMap::new();
                                    qm.insert("propertyId".to_string(), json!(qpid));
                                    qm.insert("propertyLabel".to_string(), json!(qplbl));
                                    if let Some(vt) = qv.get("type") { qm.insert("valueType".to_string(), vt.clone()); }
                                    if let Some(vid) = qv.get("id") { qm.insert("valueId".to_string(), vid.clone()); }
                                    if !qlbl.is_empty() { qm.insert("valueLabel".to_string(), json!(qlbl)); }
                                    if !qtxt.is_empty() { qm.insert("valueText".to_string(), json!(qtxt)); }
                                    JsonValue::Object(compact_map(qm))
                                })
                                .collect();
                            if !qs.is_empty() {
                                cmap.insert("qualifiers".to_string(), JsonValue::Array(qs));
                            }
                        }
                    }

                    let refs: Vec<JsonValue> = rjson
                        .as_deref()
                        .and_then(|s| serde_json::from_str::<Vec<JsonValue>>(s).ok())
                        .unwrap_or_default();
                    cmap.insert("referenceCount".to_string(), json!(refs.len()));
                    if !refs.is_empty() {
                        cmap.insert("references".to_string(), JsonValue::Array(refs.into_iter().take(COMPACT_REFERENCE_LIMIT).collect()));
                    }

                    let compact_str = json_to_js_string(&JsonValue::Object(compact_map(cmap)));
                    let mut vals = vec![
                        SqlValue::Text(subj.clone()),
                        SqlValue::Integer(*ord),
                        SqlValue::Text(sid.clone()),
                        SqlValue::Text(pid.clone()),
                        SqlValue::Text(compact_str),
                    ];
                    let (h, hn) = row_hash(&vals);
                    vals.push(SqlValue::Text(h));
                    vals.push(SqlValue::Integer(hn));
                    vals
                })
                .collect();

            for vals in computed {
                ins.execute(rusqlite::params_from_iter(vals.iter())).map_err(|e| e.to_string())?;
                *total += 1;
            }
            batch.clear();
            Ok(())
        };

        while let Some(r) = rows_iter.next().map_err(|e| e.to_string())? {
            let subj: String = r.get(0).map_err(|e| e.to_string())?;
            if !public_ids.contains(&subj) {
                continue;
            }
            if subj != cur_subj {
                cur_subj = subj.clone();
                cur_ord = 0;
            }
            let sid: String = r.get(1).map_err(|e| e.to_string())?;
            let pid: String = r.get(2).map_err(|e| e.to_string())?;
            let vjson: String = r.get(3).map_err(|e| e.to_string())?;
            let qjson: Option<String> = r.get(4).map_err(|e| e.to_string())?;
            let rjson: Option<String> = r.get(5).map_err(|e| e.to_string())?;
            batch.push((subj, cur_ord, sid, pid, vjson, qjson, rjson));
            cur_ord += 1;
            if batch.len() >= 25_000 {
                flush_batch(&mut batch, &mut ins_gs, &mut counts.graph_statements)?;
            }
        }
        flush_batch(&mut batch, &mut ins_gs, &mut counts.graph_statements)?;
    }
    drop(entity_label_desc);

    // 12. Stream _stg_stmt -> graph_reverse ONE value_id group at a time (tiny memory!)
    {
        let mut read_rev = tx
            .prepare("SELECT value_id, stmt_id, subject_id, property_id FROM _stg_stmt WHERE value_type = 'entity' AND value_id IS NOT NULL ORDER BY value_id")
            .map_err(|e| e.to_string())?;
        let mut ins_rev = tx
            .prepare("INSERT INTO graph_reverse (entity_id, ord, item, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?)")
            .map_err(|e| e.to_string())?;

        let mut rows_iter = read_rev.query([]).map_err(|e| e.to_string())?;
        let mut cur_vid = String::new();
        let mut group: Vec<(String, String, String)> = Vec::new();

        let flush_rev = |vid: &str, group: &mut Vec<(String, String, String)>, ins: &mut rusqlite::Statement<'_>, total: &mut usize| -> Result<(), String> {
            if group.is_empty() || !mini_summaries.contains_key(vid) {
                group.clear();
                return Ok(());
            }
            let mut rels: Vec<(String, String, String, JsonValue)> = Vec::new();
            for (sid, subj, pid) in group.drain(..) {
                let Some(ssum) = mini_summaries.get(&subj) else { continue; };
                let plbl = prop_labels_out.get(&pid).map(|s| s.as_str()).unwrap_or(pid.as_str());
                let mut m = JsonMap::new();
                m.insert("statementId".to_string(), json!(sid));
                m.insert("subjectId".to_string(), json!(subj));
                m.insert("subjectSlug".to_string(), json!(ssum.slug));
                m.insert("subjectLabel".to_string(), json!(ssum.label));
                m.insert("subjectTypeLabels".to_string(), json!(ssum.type_labels));
                m.insert("propertyId".to_string(), json!(pid));
                m.insert("propertyLabel".to_string(), json!(plbl));
                rels.push((ssum.label.clone(), plbl.to_string(), sid, JsonValue::Object(compact_map(m))));
            }
            rels.sort_by(|a, b| en_cmp(&a.0, &b.0).then_with(|| en_cmp(&a.1, &b.1)).then_with(|| en_cmp(&a.2, &b.2)));
            rels.truncate(RELATED_CAP);

            for (ord, (_, _, _, item)) in rels.into_iter().enumerate() {
                let vals = vec![
                    SqlValue::Text(vid.to_string()),
                    SqlValue::Integer(ord as i64),
                    SqlValue::Text(json_to_js_string(&item)),
                ];
                let (h, hn) = row_hash(&vals);
                ins.execute(rusqlite::params![vid, ord as i64, match &vals[2] { SqlValue::Text(s) => s.as_str(), _ => "" }, h, hn])
                    .map_err(|e| e.to_string())?;
                *total += 1;
            }
            Ok(())
        };

        while let Some(r) = rows_iter.next().map_err(|e| e.to_string())? {
            let vid: String = r.get(0).map_err(|e| e.to_string())?;
            if vid != cur_vid {
                if !cur_vid.is_empty() {
                    flush_rev(&cur_vid, &mut group, &mut ins_rev, &mut counts.graph_reverse)?;
                }
                cur_vid = vid;
            }
            let sid: String = r.get(1).map_err(|e| e.to_string())?;
            let subj: String = r.get(2).map_err(|e| e.to_string())?;
            let pid: String = r.get(3).map_err(|e| e.to_string())?;
            group.push((sid, subj, pid));
        }
        if !cur_vid.is_empty() {
            flush_rev(&cur_vid, &mut group, &mut ins_rev, &mut counts.graph_reverse)?;
        }
    }

    // 13. Stream _stg_src -> graph_source_statements ONE source_id group at a time
    {
        let mut read_src = tx
            .prepare("SELECT source_id, stmt_id, subject_id, property_id, ref_json FROM _stg_src ORDER BY source_id")
            .map_err(|e| e.to_string())?;
        let mut ins_src = tx
            .prepare("INSERT INTO graph_source_statements (source_id, ord, item, row_hash, row_hash_n) VALUES (?, ?, ?, ?, ?)")
            .map_err(|e| e.to_string())?;

        let mut rows_iter = read_src.query([]).map_err(|e| e.to_string())?;
        let mut cur_sid = String::new();
        let mut group: Vec<(String, String, String, String)> = Vec::new();

        let flush_src = |src_id: &str, group: &mut Vec<(String, String, String, String)>, ins: &mut rusqlite::Statement<'_>, total: &mut usize| -> Result<(), String> {
            if group.is_empty() || !mini_summaries.contains_key(src_id) {
                group.clear();
                return Ok(());
            }
            let mut rels: Vec<(String, String, String, JsonValue)> = Vec::new();
            for (stmt_id, subj, pid, rjson) in group.drain(..) {
                let Some(ssum) = mini_summaries.get(&subj) else { continue; };
                let plbl = prop_labels_out.get(&pid).map(|s| s.as_str()).unwrap_or(pid.as_str());
                let rval: JsonValue = serde_json::from_str(&rjson).unwrap_or(JsonValue::Null);
                let mut m = JsonMap::new();
                m.insert("statementId".to_string(), json!(stmt_id));
                m.insert("subjectId".to_string(), json!(subj));
                m.insert("subjectSlug".to_string(), json!(ssum.slug));
                m.insert("subjectLabel".to_string(), json!(ssum.label));
                m.insert("subjectTypeLabels".to_string(), json!(ssum.type_labels));
                m.insert("propertyId".to_string(), json!(pid));
                m.insert("propertyLabel".to_string(), json!(plbl));
                for f in ["sourceKind", "sourceRowId", "date"] {
                    if let Some(v) = rval.get(f) { m.insert(f.to_string(), v.clone()); }
                }
                rels.push((ssum.label.clone(), plbl.to_string(), stmt_id, JsonValue::Object(compact_map(m))));
            }
            rels.sort_by(|a, b| en_cmp(&a.0, &b.0).then_with(|| en_cmp(&a.1, &b.1)).then_with(|| en_cmp(&a.2, &b.2)));
            rels.truncate(RELATED_CAP);

            for (ord, (_, _, _, item)) in rels.into_iter().enumerate() {
                let item_str = json_to_js_string(&item);
                let vals = vec![
                    SqlValue::Text(src_id.to_string()),
                    SqlValue::Integer(ord as i64),
                    SqlValue::Text(item_str.clone()),
                ];
                let (h, hn) = row_hash(&vals);
                ins.execute(rusqlite::params![src_id, ord as i64, item_str, h, hn]).map_err(|e| e.to_string())?;
                *total += 1;
            }
            Ok(())
        };

        while let Some(r) = rows_iter.next().map_err(|e| e.to_string())? {
            let src_id: String = r.get(0).map_err(|e| e.to_string())?;
            if src_id != cur_sid {
                if !cur_sid.is_empty() {
                    flush_src(&cur_sid, &mut group, &mut ins_src, &mut counts.graph_source_statements)?;
                }
                cur_sid = src_id;
            }
            let stmt_id: String = r.get(1).map_err(|e| e.to_string())?;
            let subj: String = r.get(2).map_err(|e| e.to_string())?;
            let pid: String = r.get(3).map_err(|e| e.to_string())?;
            let rjson: String = r.get(4).map_err(|e| e.to_string())?;
            group.push((stmt_id, subj, pid, rjson));
        }
        if !cur_sid.is_empty() {
            flush_src(&cur_sid, &mut group, &mut ins_src, &mut counts.graph_source_statements)?;
        }
    }

    tx.execute_batch("DROP TABLE IF EXISTS temp._stg_stmt; DROP TABLE IF EXISTS temp._stg_src;")
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;

    Ok(GraphBuildReport {
        mode: "from-browse".to_string(),
        counts,
    })
}

pub fn run(args: GraphBuildArgs) -> Result<(), String> {
    let report = if let Some(ref gdir) = args.from_graph_dir {
        run_from_graph_dir(gdir, &args.output_db, args.replace)?
    } else if let Some(ref bdir) = args.input {
        run_from_browse_dir(bdir, &args.output_db, &args)?
    } else {
        return Err("provide either --input <browse-dir> or --from-graph-dir <graph-dir>".to_string());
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
    fn slugify_and_fold_match_core_format_js() {
        assert_eq!(slugify("Dáil Éireann"), "dail-eireann");
        assert_eq!(slugify("Fermanagh & South Tyrone"), "fermanagh-and-south-tyrone");
        assert_eq!(slugify("   "), "entry");
        assert_eq!(fold_search_text("Micheál O’Neill Bye-Election"), "micheal o'neill by-election");
    }

    #[test]
    fn make_entity_id_truncates_and_hashes_long_slugs() {
        let short = make_entity_id("person", "Ian Paisley");
        assert_eq!(short, "cg:person:ian-paisley");
        let long_key = "a".repeat(120);
        let long_id = make_entity_id("contest", &long_key);
        assert!(long_id.starts_with("cg:contest:"));
        assert_eq!(long_id.len(), "cg:contest:".len() + 72 + 1 + 12);
    }

    #[test]
    fn graph_build_from_browse_is_deterministic() {
        let tmp = std::env::temp_dir().join(format!("civgraph-fast-test-{}", std::process::id()));
        let browse = tmp.join("browse");
        fs::create_dir_all(&browse).unwrap();
        fs::write(
            browse.join("parties.json"),
            r#"{"items":[{"id":"sf","slug":"sinn-fein","title":"Sinn Féin"}]}"#,
        )
        .unwrap();
        fs::write(
            browse.join("elections.json"),
            r#"{"items":[{"key":"ni-assembly-2022","slug":"ni-assembly-2022","title":"NI Assembly 2022","body":"Northern Ireland Assembly","date":"2022-05-05","partySummary":[{"party":"Sinn Féin","seats":27,"stood":34}]}]}"#,
        )
        .unwrap();
        fs::write(
            browse.join("persons.json"),
            r#"{"items":[{"id":"101","slug":"michelle-oneill-101","name":"Michelle O'Neill","parties":["Sinn Féin"],"elections":[{"key":"ni-assembly-2022","title":"NI Assembly 2022","date":"2022-05-05","constituency":"Mid Ulster","party":"Sinn Féin","elected":true,"firstPrefs":10845}]}]}"#,
        )
        .unwrap();

        let db1 = tmp.join("g1.sqlite");
        let db2 = tmp.join("g2.sqlite");
        let args1 = GraphBuildArgs {
            input: Some(browse.clone()),
            from_graph_dir: None,
            output_db: db1.clone(),
            registry_dir: None,
            exclude_sources: None,
            not_a_party: None,
            replace: true,
        };
        let args2 = GraphBuildArgs {
            input: Some(browse.clone()),
            from_graph_dir: None,
            output_db: db2.clone(),
            registry_dir: None,
            exclude_sources: None,
            not_a_party: None,
            replace: true,
        };
        let r1 = run_from_browse_dir(&browse, &db1, &args1).unwrap();
        let r2 = run_from_browse_dir(&browse, &db2, &args2).unwrap();
        assert!(r1.counts.graph_entities >= 6);
        assert!(r1.counts.graph_statements >= 10);
        assert_eq!(r1.counts.graph_entities, r2.counts.graph_entities);
        assert_eq!(r1.counts.graph_statements, r2.counts.graph_statements);
        assert_eq!(r1.counts.graph_reverse, r2.counts.graph_reverse);

        let c1 = Connection::open(&db1).unwrap();
        let c2 = Connection::open(&db2).unwrap();
        for tbl in [
            "graph_entities",
            "graph_browse_keys",
            "graph_statements",
            "graph_reverse",
            "graph_source_statements",
        ] {
            let s1: i64 = c1
                .query_row(&format!("SELECT COALESCE(SUM(row_hash_n),0) FROM {tbl}"), [], |r| r.get(0))
                .unwrap();
            let s2: i64 = c2
                .query_row(&format!("SELECT COALESCE(SUM(row_hash_n),0) FROM {tbl}"), [], |r| r.get(0))
                .unwrap();
            assert_eq!(s1, s2, "checksum mismatch on {tbl}");
        }
        drop(c1);
        drop(c2);
        let _ = fs::remove_dir_all(&tmp);
    }
}
