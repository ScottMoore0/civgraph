use clap::Args;
use ignore::WalkBuilder;
use rayon::prelude::*;
use serde::de::{Deserializer, IgnoredAny};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use unicode_normalization::UnicodeNormalization;

const REQUIRED_ENTITY_IDS: [&str; 4] = [
    "cg:body:house-of-commons",
    "cg:body:northern-ireland-assembly",
    "cg:office:mp",
    "cg:office:mla",
];

const GRAPH_EXCLUDED_SOURCE_ID_PREFIXES: [&str; 4] = [
    "approved-publication:cso-pxstat-",
    "approved-publication:opendata-ie-",
    "approved-publication:nisra-pub-",
    "approved-publication:opendata-ni-",
];

fn is_register_ref_property(prop: &str) -> bool {
    matches!(
        prop,
        "cg:property:register-record"
            | "cg:property:declared-interest"
            | "cg:property:interest-category"
            | "cg:property:interest-text"
            | "cg:property:nil-return"
            | "cg:property:source"
    )
}

fn is_graph_excluded_source_id(id: &str) -> bool {
    GRAPH_EXCLUDED_SOURCE_ID_PREFIXES
        .iter()
        .any(|p| id.starts_with(p))
}

#[derive(Args)]
pub struct SemanticGraphArgs {
    /// Repository root directory.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,

    /// Semantic graph directory (defaults to <root>/data/graph).
    #[arg(long)]
    pub graph_dir: Option<PathBuf>,

    /// Browse directory (defaults to <root>/data/browse).
    #[arg(long)]
    pub browse_dir: Option<PathBuf>,

    /// Maximum allowed file size in bytes under graph_dir.
    #[arg(long, default_value_t = 25 * 1024 * 1024)]
    pub max_file_bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OversizedFile {
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SemanticGraphReport {
    pub missing_manifest: bool,
    pub entity_count: usize,
    pub statement_count: usize,
    pub reference_count: usize,
    pub register_record_count: usize,
    pub declared_interest_count: usize,
    pub carla_id: Option<String>,
    pub carla_statement_shard_url: Option<String>,
    pub errors_before_exports: Vec<String>,
    pub oversized_files: Vec<OversizedFile>,
}

struct PathResolver {
    root: PathBuf,
    graph_dir: PathBuf,
    browse_dir: PathBuf,
}

impl PathResolver {
    fn site_url_to_path(&self, url: Option<&str>) -> Result<PathBuf, String> {
        let raw = url
            .filter(|s| !s.is_empty())
            .ok_or_else(|| "Missing graph URL in manifest.".to_string())?;
        let no_query = raw.split('?').next().unwrap_or(raw);
        let decoded = percent_decode(no_query);
        let clean = decoded.trim_start_matches('/');
        if let Some(rest) = clean.strip_prefix("data/graph/") {
            let mut p = self.graph_dir.clone();
            for seg in rest.split('/') {
                p.push(seg);
            }
            return Ok(p);
        }
        if clean == "data/graph" {
            return Ok(self.graph_dir.clone());
        }
        if let Some(rest) = clean.strip_prefix("data/browse/") {
            let mut p = self.browse_dir.clone();
            for seg in rest.split('/') {
                p.push(seg);
            }
            return Ok(p);
        }
        if clean == "data/browse" {
            return Ok(self.browse_dir.clone());
        }
        let mut p = self.root.clone();
        for seg in clean.split('/') {
            p.push(seg);
        }
        Ok(p)
    }
}

fn percent_decode(s: &str) -> String {
    if !s.as_bytes().contains(&b'%') {
        return s.to_string();
    }
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8(out).unwrap_or_else(|_| s.to_string())
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn read_json_value(path: &Path) -> Result<Value, String> {
    let bytes = fs::read(path).map_err(|e| format!("failed reading {}: {e}", path.display()))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("failed parsing {}: {e}", path.display()))
}

fn read_json_typed<T: for<'de> Deserialize<'de>>(path: &Path) -> Result<T, String> {
    let bytes = fs::read(path).map_err(|e| format!("failed reading {}: {e}", path.display()))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("failed parsing {}: {e}", path.display()))
}

fn normalize_key(value: Option<&str>) -> String {
    let s = value.unwrap_or("");
    let mut out = String::with_capacity(s.len());
    let mut first = true;
    for part in s.split_whitespace() {
        if !first {
            out.push(' ');
        }
        first = false;
        for ch in part.chars() {
            for lc in ch.to_lowercase() {
                out.push(lc);
            }
        }
    }
    out
}

fn slugify(value: &str) -> String {
    let nfkd: String = value
        .nfkd()
        .filter(|&c| !('\u{0300}'..='\u{036f}').contains(&c))
        .collect();
    let lower = nfkd.to_lowercase().replace('&', " and ");
    let mut out = String::with_capacity(lower.len());
    let mut prev_dash = true;
    for c in lower.chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            out.push(c);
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

fn js_val_to_str(v: Option<&Value>) -> String {
    match v {
        None | Some(Value::Null) => String::new(),
        Some(Value::String(s)) => s.clone(),
        Some(Value::Number(n)) => n.to_string(),
        Some(Value::Bool(b)) => b.to_string(),
        Some(other) => other.to_string(),
    }
}

fn non_empty_str<'a>(v: Option<&'a str>) -> Option<&'a str> {
    v.filter(|s| !s.is_empty())
}

fn fnv1a_utf16_bucket(key: &str, count: usize) -> usize {
    let mut hash: u32 = 0x811c9dc5;
    for u in key.encode_utf16() {
        hash ^= u as u32;
        hash = hash.wrapping_mul(0x01000193);
    }
    (hash as usize) % count
}

fn is_likely_url(value: &str) -> bool {
    let t = value.trim();
    if t.starts_with('/') {
        return true;
    }
    let bytes = t.as_bytes();
    if bytes.len() >= 7 && bytes[..7].eq_ignore_ascii_case(b"http://") {
        return true;
    }
    if bytes.len() >= 8 && bytes[..8].eq_ignore_ascii_case(b"https://") {
        return true;
    }
    false
}

/// Deserialize a field's presence as `bool`: true iff key exists AND value is not JSON `null`.
fn deserialize_present_non_null<'de, D>(deserializer: D) -> Result<bool, D::Error>
where
    D: Deserializer<'de>,
{
    let opt = Option::<IgnoredAny>::deserialize(deserializer)?;
    Ok(opt.is_some())
}

/// Deserialize either a single `T`, an array of `T`, or `null` -> `Vec<T>`.
fn deserialize_one_or_many<'de, D, T>(deserializer: D) -> Result<Vec<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum OneOrMany<U> {
        Many(Vec<U>),
        One(U),
    }
    let opt = Option::<OneOrMany<T>>::deserialize(deserializer)?;
    Ok(match opt {
        None => Vec::new(),
        Some(OneOrMany::Many(v)) => v,
        Some(OneOrMany::One(x)) => vec![x],
    })
}

/// Coerce any JSON primitive (string/number/bool) or null into Option<String>, matching JS String(x).
fn deserialize_opt_stringish<'de, D>(deserializer: D) -> Result<Option<String>, D::Error>
where
    D: Deserializer<'de>,
{
    let v = Option::<Value>::deserialize(deserializer)?;
    Ok(match v {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) => Some(s),
        Some(Value::Number(n)) => Some(n.to_string()),
        Some(Value::Bool(b)) => Some(b.to_string()),
        Some(other) => Some(other.to_string()),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShardRef {
    url: String,
    count: Option<usize>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EntityAttrs {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EntityLean {
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    label: Option<String>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    type_ids: Vec<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    source_url: Option<String>,
    attributes: Option<EntityAttrs>,
}

#[derive(Deserialize)]
struct EntityShardRaw {
    items: Value,
}

#[derive(Deserialize)]
struct ValueLean {
    #[serde(rename = "type")]
    kind: Option<String>,
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_present_non_null")]
    value: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct QualifierLean {
    property_id: Option<String>,
    value: Option<ValueLean>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReferenceLean {
    source_id: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct StatementLean {
    id: Option<String>,
    subject_id: Option<String>,
    property_id: Option<String>,
    value: Option<ValueLean>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    qualifiers: Vec<QualifierLean>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    references: Vec<ReferenceLean>,
}

#[derive(Deserialize)]
struct StatementShardLean {
    items: Option<Vec<StatementLean>>,
}

struct StatementShardResult {
    count: usize,
    ids: Vec<Option<String>>,
    /// (statement_idx_within_shard, message, is_register_ref_failure)
    errors: Vec<(usize, String, bool)>,
    property_counts: HashMap<String, usize>,
    reference_count: usize,
    declared_interest_count: usize,
    declared_interest_ref_count: usize,
}

fn validate_value_lean(
    stmt_id: &str,
    value: Option<&ValueLean>,
    entity_ids: &HashSet<String>,
    errors: &mut Vec<(usize, String, bool)>,
    stmt_idx: usize,
    label: &str,
) {
    let Some(v) = value else {
        errors.push((
            stmt_idx,
            format!("Statement {stmt_id} has missing {label} type"),
            false,
        ));
        return;
    };
    let kind = match v.kind.as_deref() {
        Some(k) if !k.is_empty() => k,
        _ => {
            errors.push((
                stmt_idx,
                format!("Statement {stmt_id} has missing {label} type"),
                false,
            ));
            return;
        }
    };
    if kind == "entity" {
        let vid = v.id.as_deref();
        if !vid.map(|id| entity_ids.contains(id)).unwrap_or(false) {
            let vid_disp = vid.unwrap_or("undefined");
            errors.push((
                stmt_idx,
                format!("Statement {stmt_id} has missing entity {label} {vid_disp}"),
                false,
            ));
        }
    } else if !v.value {
        errors.push((
            stmt_idx,
            format!("Statement {stmt_id} has empty {label}"),
            false,
        ));
    }
}

fn parse_entity_shard(path: &Path, shard: &ShardRef) -> Result<(Vec<EntityLean>, Vec<Option<String>>), String> {
    let bytes = fs::read(path).map_err(|e| format!("failed reading {}: {e}", path.display()))?;
    // Fast path: deserialize lean structs directly; only fall back to Value if an item is missing `id`
    #[derive(Deserialize)]
    struct LeanShard {
        items: Option<Vec<EntityLean>>,
    }
    let parsed: LeanShard =
        serde_json::from_slice(&bytes).map_err(|e| format!("failed parsing {}: {e}", path.display()))?;
    let Some(items) = parsed.items else {
        return Err(format!("{} must be an array.", shard.url));
    };
    if let Some(expected) = shard.count {
        if expected != items.len() {
            return Err(format!(
                "{} manifest count {} does not match {}",
                shard.url,
                expected,
                items.len()
            ));
        }
    }
    let any_missing_id = items
        .iter()
        .any(|e| e.id.as_deref().map(|s| s.is_empty()).unwrap_or(true));
    let mut raw_missing: Vec<Option<String>> = vec![None; items.len()];
    if any_missing_id {
        let raw: EntityShardRaw = serde_json::from_slice(&bytes)
            .map_err(|e| format!("failed parsing {}: {e}", path.display()))?;
        if let Some(arr) = raw.items.as_array() {
            for (i, item) in arr.iter().enumerate() {
                if items[i].id.as_deref().map(|s| s.is_empty()).unwrap_or(true) {
                    let s = serde_json::to_string(item).unwrap_or_default();
                    let sliced: String = s.chars().take(240).collect();
                    raw_missing[i] = Some(sliced);
                }
            }
        }
    }
    Ok((items, raw_missing))
}

fn process_statement_shard(
    path: &Path,
    shard: &ShardRef,
    entity_ids: &HashSet<String>,
    property_ids: &HashSet<String>,
    register_entity_ids: &HashSet<String>,
) -> Result<StatementShardResult, String> {
    let bytes = fs::read(path).map_err(|e| format!("failed reading {}: {e}", path.display()))?;
    let parsed: StatementShardLean =
        serde_json::from_slice(&bytes).map_err(|e| format!("failed parsing {}: {e}", path.display()))?;
    let Some(items) = parsed.items else {
        return Err(format!("{} must be an array.", shard.url));
    };
    if let Some(expected) = shard.count {
        if expected != items.len() {
            return Err(format!(
                "{} manifest count {} does not match {}",
                shard.url,
                expected,
                items.len()
            ));
        }
    }
    let any_missing_id = items
        .iter()
        .any(|s| s.id.as_deref().map(|v| v.is_empty()).unwrap_or(true));
    let raw_items_opt: Option<Vec<Value>> = if any_missing_id {
        let raw: EntityShardRaw = serde_json::from_slice(&bytes)
            .map_err(|e| format!("failed parsing {}: {e}", path.display()))?;
        raw.items.as_array().cloned()
    } else {
        None
    };

    let count = items.len();
    let mut ids: Vec<Option<String>> = Vec::with_capacity(count);
    let mut errors: Vec<(usize, String, bool)> = Vec::new();
    let mut property_counts: HashMap<String, usize> = HashMap::new();
    let mut reference_count = 0usize;
    let mut declared_interest_count = 0usize;
    let mut declared_interest_ref_count = 0usize;

    for (idx, stmt) in items.iter().enumerate() {
        let id_str = stmt.id.as_deref().unwrap_or("");
        let id_disp = if stmt.id.is_some() { id_str } else { "undefined" };
        if id_str.is_empty() {
            let snippet = raw_items_opt
                .as_ref()
                .and_then(|arr| arr.get(idx))
                .map(|v| {
                    serde_json::to_string(v)
                        .unwrap_or_default()
                        .chars()
                        .take(240)
                        .collect::<String>()
                })
                .unwrap_or_default();
            errors.push((idx, format!("Statement is missing id: {snippet}"), false));
        }
        ids.push(stmt.id.clone());

        let subj = stmt.subject_id.as_deref();
        if !subj.map(|s| entity_ids.contains(s)).unwrap_or(false) {
            errors.push((
                idx,
                format!(
                    "Statement {id_disp} has missing subject {}",
                    subj.unwrap_or("undefined")
                ),
                false,
            ));
        }
        let prop = stmt.property_id.as_deref();
        if !prop.map(|p| property_ids.contains(p)).unwrap_or(false) {
            errors.push((
                idx,
                format!(
                    "Statement {id_disp} has unknown property {}",
                    prop.unwrap_or("undefined")
                ),
                false,
            ));
        }
        let prop_key = prop.unwrap_or("undefined");
        *property_counts.entry(prop_key.to_string()).or_insert(0) += 1;

        validate_value_lean(id_disp, stmt.value.as_ref(), entity_ids, &mut errors, idx, "value");

        for q in &stmt.qualifiers {
            let qprop = q.property_id.as_deref();
            if !qprop.map(|p| property_ids.contains(p)).unwrap_or(false) {
                errors.push((
                    idx,
                    format!(
                        "Statement {id_disp} has unknown qualifier property {}",
                        qprop.unwrap_or("undefined")
                    ),
                    false,
                ));
            }
            validate_value_lean(id_disp, q.value.as_ref(), entity_ids, &mut errors, idx, "qualifier");
        }

        for r in &stmt.references {
            reference_count += 1;
            if let Some(src_id) = non_empty_str(r.source_id.as_deref()) {
                if !entity_ids.contains(src_id) {
                    errors.push((
                        idx,
                        format!("Statement {id_disp} references missing source {src_id}"),
                        false,
                    ));
                }
            }
        }

        let subj_is_reg = subj.map(|s| register_entity_ids.contains(s)).unwrap_or(false);
        let val_is_reg = stmt
            .value
            .as_ref()
            .filter(|v| v.kind.as_deref() == Some("entity"))
            .and_then(|v| v.id.as_deref())
            .map(|id| register_entity_ids.contains(id))
            .unwrap_or(false);
        let is_register_stmt = subj_is_reg || val_is_reg;

        if prop == Some("cg:property:declared-interest") {
            declared_interest_count += 1;
            declared_interest_ref_count += stmt.references.len();
        }
        if is_register_stmt
            && prop.map(is_register_ref_property).unwrap_or(false)
            && stmt.references.is_empty()
        {
            errors.push((
                idx,
                format!("Statement_REG_REF_PLACEHOLDER:{id_disp}"),
                true,
            ));
        }
    }

    Ok(StatementShardResult {
        count,
        ids,
        errors,
        property_counts,
        reference_count,
        declared_interest_count,
        declared_interest_ref_count,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BrowseKeyItem {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    key: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    name: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersonElectionLean {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    key: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    constituency: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    party: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    status: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PersonBrowseItem {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    key: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    elections: Vec<PersonElectionLean>,
}

#[derive(Deserialize, Clone)]
struct DownloadRowLean {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    label: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    url: Option<String>,
}

#[derive(Deserialize)]
struct SourceFileRowLean {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct MapBrowseItem {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    key: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    source_files: Vec<SourceFileRowLean>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    downloads: Vec<DownloadRowLean>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourceBrowseItem {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    key: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    detail_url: Option<String>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    downloads: Vec<DownloadRowLean>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SourceDetailRow {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default)]
    downloads: Option<Value>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterIndexItem {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    title: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    detail_url: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterInterestEntry {
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    source_refs: Vec<IgnoredAny>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RegisterDetailRow {
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    slug: Option<String>,
    #[serde(default, deserialize_with = "deserialize_opt_stringish")]
    id: Option<String>,
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    interests: Vec<RegisterInterestEntry>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FeatureBrowseItem {
    #[serde(default, deserialize_with = "deserialize_one_or_many")]
    sample_features: Vec<IgnoredAny>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ShardedOrFlat<T> {
    index_layout: Option<String>,
    shards: Option<Vec<ShardRef>>,
    items: Option<Vec<T>>,
}

#[derive(Deserialize)]
struct ItemsWrapper<T> {
    items: Option<Vec<T>>,
}

fn load_browse_typed<T: for<'de> Deserialize<'de> + Send>(
    resolver: &PathResolver,
    file_name: &str,
) -> Result<Vec<T>, String> {
    let payload: ShardedOrFlat<T> = read_json_typed(&resolver.browse_dir.join(file_name))?;
    if payload.index_layout.as_deref() == Some("sharded") {
        if let Some(shards) = payload.shards {
            let shard_vecs: Result<Vec<Vec<T>>, String> = shards
                .par_iter()
                .map(|shard| {
                    let p = resolver.site_url_to_path(Some(&shard.url))?;
                    let w: ItemsWrapper<T> = read_json_typed(&p)?;
                    let items = w
                        .items
                        .ok_or_else(|| format!("{} must be an array.", shard.url))?;
                    if let Some(expected) = shard.count {
                        if expected != items.len() {
                            return Err(format!(
                                "{} manifest count {} does not match {}",
                                shard.url,
                                expected,
                                items.len()
                            ));
                        }
                    }
                    Ok(items)
                })
                .collect();
            let shard_vecs = shard_vecs?;
            let total: usize = shard_vecs.iter().map(|v| v.len()).sum();
            let mut out = Vec::with_capacity(total);
            for v in shard_vecs {
                out.extend(v);
            }
            return Ok(out);
        }
    }
    Ok(payload.items.unwrap_or_default())
}

fn browse_mapping_keys(
    kind: &str,
    slug: Option<&str>,
    id: Option<&str>,
    key: Option<&str>,
    title: Option<&str>,
    name: Option<&str>,
) -> Vec<String> {
    let mut keys = Vec::new();
    let mut seen = HashSet::new();
    for val in [slug, id, key, title, name].into_iter().flatten() {
        if val.is_empty() {
            continue;
        }
        let k1 = format!("{kind}:{val}");
        if seen.insert(k1.clone()) {
            keys.push(k1);
        }
        let k2 = format!("{kind}:{}", slugify(val));
        if seen.insert(k2.clone()) {
            keys.push(k2);
        }
    }
    keys
}

fn first_identifier<'a>(
    slug: Option<&'a str>,
    id: Option<&'a str>,
    key: Option<&'a str>,
    title: Option<&'a str>,
    name: Option<&'a str>,
) -> &'a str {
    [slug, id, key, title, name]
        .into_iter()
        .flatten()
        .find(|s| !s.is_empty())
        .unwrap_or("")
}

fn normalize_download_urls(rows: &[DownloadRowLean]) -> Vec<String> {
    let mut urls: Vec<String> = Vec::new();
    let mut seen: HashSet<String> = HashSet::new();
    let mut i = 0;
    while i < rows.len() {
        let row = &rows[i];
        let next = rows.get(i + 1);
        let row_label_lc = row.label.as_deref().unwrap_or("").to_lowercase();
        let next_label_lc = next
            .and_then(|n| n.label.as_deref())
            .unwrap_or("")
            .to_lowercase();
        if row_label_lc == "label"
            && next_label_lc == "file"
            && next
                .and_then(|n| n.url.as_deref())
                .map(is_likely_url)
                .unwrap_or(false)
        {
            let u = next.unwrap().url.as_deref().unwrap_or("").trim().to_string();
            if !u.is_empty() && seen.insert(u.clone()) {
                urls.push(u);
            }
            i += 2;
            continue;
        }
        if let Some(u) = row.url.as_deref() {
            if is_likely_url(u) {
                let norm = u.trim().to_string();
                if !norm.is_empty() && seen.insert(norm.clone()) {
                    urls.push(norm);
                }
            }
        }
        i += 1;
    }
    urls
}

fn parse_download_rows_from_value(v: &Value) -> Vec<DownloadRowLean> {
    match v {
        Value::Null => Vec::new(),
        Value::Array(arr) => arr
            .iter()
            .filter_map(|x| serde_json::from_value::<DownloadRowLean>(x.clone()).ok())
            .collect(),
        other => serde_json::from_value::<DownloadRowLean>(other.clone())
            .map(|r| vec![r])
            .unwrap_or_default(),
    }
}

fn check_browse_mapping_list<F>(
    kind: &str,
    len: usize,
    mut get: F,
    mapping_items: &serde_json::Map<String, Value>,
    errors: &mut Vec<String>,
) where
    F: FnMut(usize) -> (bool, Option<String>, Option<String>, Option<String>, Option<String>, Option<String>),
{
    let mut missing: Vec<String> = Vec::new();
    for i in 0..len {
        let (skip, slug, id, key, title, name) = get(i);
        if skip {
            continue;
        }
        let keys = browse_mapping_keys(
            kind,
            slug.as_deref(),
            id.as_deref(),
            key.as_deref(),
            title.as_deref(),
            name.as_deref(),
        );
        let found = keys.iter().any(|k| {
            mapping_items
                .get(k)
                .map(|v| match v {
                    Value::Null => false,
                    Value::Bool(b) => *b,
                    Value::String(s) => !s.is_empty(),
                    Value::Number(n) => n.as_f64().map(|f| f != 0.0).unwrap_or(true),
                    _ => true,
                })
                .unwrap_or(false)
        });
        if !found {
            let disp = first_identifier(
                slug.as_deref(),
                id.as_deref(),
                key.as_deref(),
                title.as_deref(),
                name.as_deref(),
            );
            missing.push(disp.to_string());
        }
    }
    if !missing.is_empty() {
        let sample = missing
            .iter()
            .take(5)
            .cloned()
            .collect::<Vec<_>>()
            .join(", ");
        errors.push(format!(
            "Missing graph mapping for {} {} Browse records. First missing: {}",
            missing.len(),
            kind,
            sample
        ));
    }
}

fn find_oversized_files(root: &Path, graph_dir: &Path, max_bytes: u64) -> Vec<OversizedFile> {
    let mut files: Vec<PathBuf> = Vec::new();
    let walker = WalkBuilder::new(graph_dir)
        .standard_filters(false)
        .follow_links(false)
        .build();
    for entry in walker.flatten() {
        if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            files.push(entry.into_path());
        }
    }
    let mut oversized: Vec<OversizedFile> = files
        .par_iter()
        .filter_map(|p| {
            let meta = fs::metadata(p).ok()?;
            let bytes = meta.len();
            if bytes > max_bytes {
                let rel = p
                    .strip_prefix(root)
                    .unwrap_or(p)
                    .to_string_lossy()
                    .to_string();
                Some(OversizedFile { path: rel, bytes })
            } else {
                None
            }
        })
        .collect();
    oversized.sort_by(|a, b| a.path.cmp(&b.path));
    oversized
}

fn read_bucket_items(path: &Path) -> Result<HashMap<String, Value>, String> {
    #[derive(Deserialize)]
    struct BucketDoc {
        items: Option<HashMap<String, Value>>,
    }
    let doc: BucketDoc = read_json_typed(path)?;
    Ok(doc.items.unwrap_or_default())
}

pub fn run(args: SemanticGraphArgs) -> Result<(), String> {
    let root = args.root;
    let graph_dir = args
        .graph_dir
        .unwrap_or_else(|| root.join("data").join("graph"));
    let browse_dir = args
        .browse_dir
        .unwrap_or_else(|| root.join("data").join("browse"));

    let manifest_path = graph_dir.join("manifest.json");
    if !manifest_path.exists() {
        let report = SemanticGraphReport {
            missing_manifest: true,
            entity_count: 0,
            statement_count: 0,
            reference_count: 0,
            register_record_count: 0,
            declared_interest_count: 0,
            carla_id: None,
            carla_statement_shard_url: None,
            errors_before_exports: Vec::new(),
            oversized_files: Vec::new(),
        };
        let json = serde_json::to_string(&report).map_err(|e| e.to_string())?;
        println!("{json}");
        return Ok(());
    }

    let resolver = PathResolver {
        root: root.clone(),
        graph_dir: graph_dir.clone(),
        browse_dir: browse_dir.clone(),
    };
    let manifest = read_json_value(&manifest_path)?;
    let mut errors: Vec<String> = Vec::new();

    // 1. Freshness against Browse inputs
    let recorded_inputs = manifest.get("inputs").and_then(|v| v.as_object());
    match recorded_inputs {
        None => {
            errors.push("manifest.json records no inputs, so the graph cannot be shown to be current. Rebuild with scripts/build/graph/build-semantic-graph.mjs.".to_string());
        }
        Some(inputs) if inputs.is_empty() => {
            errors.push("manifest.json records no inputs, so the graph cannot be shown to be current. Rebuild with scripts/build/graph/build-semantic-graph.mjs.".to_string());
        }
        Some(inputs) => {
            for (file_name, built_from_val) in inputs {
                let input_path = browse_dir.join(file_name);
                if !input_path.exists() {
                    errors.push(format!(
                        "Graph was built from {file_name}, which no longer exists."
                    ));
                    continue;
                }
                #[derive(Deserialize)]
                #[serde(rename_all = "camelCase")]
                struct GenAtOnly {
                    generated_at: Option<Value>,
                }
                let current = read_json_typed::<GenAtOnly>(&input_path)?.generated_at;
                if let Some(cur) = current {
                    let cur_truthy = match &cur {
                        Value::Null => false,
                        Value::String(s) => !s.is_empty(),
                        Value::Bool(b) => *b,
                        _ => true,
                    };
                    if cur_truthy && &cur != built_from_val {
                        errors.push(format!(
                            "Graph is stale against {file_name}: built from {}, on disk {}. Re-run scripts/build/graph/build-semantic-graph.mjs.",
                            js_val_to_str(Some(built_from_val)),
                            js_val_to_str(Some(&cur))
                        ));
                    }
                }
            }
        }
    }

    // 2. Registries
    let entity_types_url = manifest
        .get("registries")
        .and_then(|r| r.get("entityTypes"))
        .and_then(|v| v.as_str());
    let properties_url = manifest
        .get("registries")
        .and_then(|r| r.get("properties"))
        .and_then(|v| v.as_str());
    let entity_types_payload = read_json_value(&resolver.site_url_to_path(entity_types_url)?)?;
    let properties_payload = read_json_value(&resolver.site_url_to_path(properties_url)?)?;

    let entity_types = entity_types_payload
        .get("types")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "entity type registry must be an array.".to_string())?;
    let properties = properties_payload
        .get("properties")
        .and_then(|v| v.as_array())
        .ok_or_else(|| "property registry must be an array.".to_string())?;

    let mut entity_type_ids: HashSet<String> = HashSet::with_capacity(entity_types.len());
    for et in entity_types {
        let id = et.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let label = et.get("label").and_then(|v| v.as_str()).unwrap_or("");
        if !id.is_empty() {
            entity_type_ids.insert(id.to_string());
        }
        if id.is_empty() || label.is_empty() {
            errors.push(format!(
                "Entity type is missing id/label: {}",
                serde_json::to_string(et).unwrap_or_default()
            ));
        }
    }

    let mut property_ids: HashSet<String> = HashSet::with_capacity(properties.len());
    for prop in properties {
        let id = prop.get("id").and_then(|v| v.as_str()).unwrap_or("");
        let label = prop.get("label").and_then(|v| v.as_str()).unwrap_or("");
        let vt = prop.get("valueType").and_then(|v| v.as_str()).unwrap_or("");
        if !id.is_empty() {
            property_ids.insert(id.to_string());
        }
        if id.is_empty() || label.is_empty() || vt.is_empty() {
            errors.push(format!(
                "Property is missing id/label/valueType: {}",
                serde_json::to_string(prop).unwrap_or_default()
            ));
        }
    }

    // 3. Entity shards (parallel parse, sequential order-preserving index build)
    let entity_shards: Vec<ShardRef> = manifest
        .get("entities")
        .and_then(|e| e.get("shards"))
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .ok_or_else(|| "entities shards must be an array.".to_string())?;

    let entity_shard_paths: Vec<PathBuf> = entity_shards
        .iter()
        .map(|s| resolver.site_url_to_path(Some(&s.url)))
        .collect::<Result<Vec<_>, _>>()?;

    let parsed_entity_shards: Result<Vec<(Vec<EntityLean>, Vec<Option<String>>)>, String> =
        entity_shards
            .par_iter()
            .zip(entity_shard_paths.par_iter())
            .map(|(shard, p)| parse_entity_shard(p, shard))
            .collect();
    let parsed_entity_shards = parsed_entity_shards?;

    let total_entities: usize = parsed_entity_shards.iter().map(|(v, _)| v.len()).sum();
    let mut entity_ids: HashSet<String> = HashSet::with_capacity(total_entities);
    let mut register_entity_ids: HashSet<String> = HashSet::new();
    let mut entity_type_counts: HashMap<String, usize> = HashMap::new();
    // Track source-file url by entity_id (last write wins, matching JS entityById.set)
    let mut source_file_url_by_entity_id: HashMap<String, Option<String>> = HashMap::new();
    let mut carla_id: Option<String> = None;
    let mut register_record_count = 0usize;

    for (items, raw_missing) in &parsed_entity_shards {
        for (idx, entity) in items.iter().enumerate() {
            let Some(id) = non_empty_str(entity.id.as_deref()) else {
                let snippet = raw_missing[idx].as_deref().unwrap_or("");
                errors.push(format!("Entity is missing id: {snippet}"));
                continue;
            };
            if entity_ids.contains(id) {
                errors.push(format!("Duplicate entity id: {id}"));
            }
            entity_ids.insert(id.to_string());

            let mut is_reg_record = false;
            let mut is_reg_interest = false;
            let mut is_source_file = false;
            for type_id in &entity.type_ids {
                *entity_type_counts.entry(type_id.clone()).or_insert(0) += 1;
                if !entity_ids.contains(type_id) && !entity_type_ids.contains(type_id) {
                    errors.push(format!("Entity {id} has unknown type id {type_id}"));
                }
                if type_id == "cg:entity-type:register-record" {
                    is_reg_record = true;
                } else if type_id == "cg:entity-type:register-interest" {
                    is_reg_interest = true;
                } else if type_id == "cg:entity-type:source-file" {
                    is_source_file = true;
                }
            }
            if is_reg_record {
                register_record_count += 1;
            }
            if is_reg_record || is_reg_interest {
                register_entity_ids.insert(id.to_string());
            } else {
                register_entity_ids.remove(id);
            }
            if is_source_file {
                let raw_url = entity
                    .attributes
                    .as_ref()
                    .and_then(|a| non_empty_str(a.url.as_deref()))
                    .or_else(|| non_empty_str(entity.source_url.as_deref()))
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());
                source_file_url_by_entity_id.insert(id.to_string(), raw_url);
            } else {
                source_file_url_by_entity_id.remove(id);
            }
            if carla_id.is_none()
                && entity
                    .label
                    .as_deref()
                    .unwrap_or("")
                    .to_lowercase()
                    == "carla lockhart"
            {
                carla_id = Some(id.to_string());
            }
        }
    }
    drop(parsed_entity_shards);

    for required_id in REQUIRED_ENTITY_IDS {
        if !entity_ids.contains(required_id) {
            errors.push(format!("Required entity is missing: {required_id}"));
        }
    }
    if carla_id.is_none() {
        errors.push("Required smoke-check person entity is missing: Carla Lockhart".to_string());
    }

    // 4. Statement shards (streaming parallel validation across all cores!)
    let statement_shards: Vec<ShardRef> = manifest
        .get("statements")
        .and_then(|e| e.get("shards"))
        .and_then(|v| serde_json::from_value(v.clone()).ok())
        .ok_or_else(|| "statements shards must be an array.".to_string())?;

    let statement_shard_paths: Vec<PathBuf> = statement_shards
        .iter()
        .map(|s| resolver.site_url_to_path(Some(&s.url)))
        .collect::<Result<Vec<_>, _>>()?;

    let stmt_results: Result<Vec<StatementShardResult>, String> = statement_shards
        .par_iter()
        .zip(statement_shard_paths.par_iter())
        .map(|(shard, p)| {
            process_statement_shard(p, shard, &entity_ids, &property_ids, &register_entity_ids)
        })
        .collect();
    let stmt_results = stmt_results?;

    let total_statements: usize = stmt_results.iter().map(|r| r.count).sum();
    let mut statement_ids: HashSet<String> = HashSet::with_capacity(total_statements);
    let mut seen_missing_stmt_id = false;
    let mut statement_property_counts: HashMap<String, usize> = HashMap::new();
    let mut statement_reference_count = 0usize;
    let mut declared_interest_count = 0usize;
    let mut declared_interest_reference_count = 0usize;
    let mut register_stmt_ref_failures = 0usize;

    for shard_res in stmt_results {
        statement_reference_count += shard_res.reference_count;
        declared_interest_count += shard_res.declared_interest_count;
        declared_interest_reference_count += shard_res.declared_interest_ref_count;
        for (k, v) in shard_res.property_counts {
            *statement_property_counts.entry(k).or_insert(0) += v;
        }
        // Merge duplicate-id checks and per-statement errors in exact statement order!
        let mut err_iter = shard_res.errors.into_iter().peekable();
        for (stmt_idx, id_opt) in shard_res.ids.into_iter().enumerate() {
            // Emit missing-id error first if present at stmt_idx (it's always first in shard_res.errors for stmt_idx)
            while let Some((eidx, msg, _)) = err_iter.peek() {
                if *eidx == stmt_idx && msg.starts_with("Statement is missing id:") {
                    let (_, m, _) = err_iter.next().unwrap();
                    errors.push(m);
                } else {
                    break;
                }
            }
            // Duplicate check (matches JS: statementIds.has(statement.id); statementIds.add(statement.id))
            match id_opt {
                Some(id) => {
                    if !statement_ids.insert(id.clone()) {
                        errors.push(format!("Duplicate statement id: {id}"));
                    }
                }
                None => {
                    if seen_missing_stmt_id {
                        errors.push("Duplicate statement id: undefined".to_string());
                    }
                    seen_missing_stmt_id = true;
                }
            }
            // Remaining errors for this stmt_idx
            while let Some((eidx, _, _)) = err_iter.peek() {
                if *eidx != stmt_idx {
                    break;
                }
                let (_, msg, is_reg_ref) = err_iter.next().unwrap();
                if is_reg_ref {
                    register_stmt_ref_failures += 1;
                    if register_stmt_ref_failures <= 20 {
                        let sid = msg
                            .strip_prefix("Statement_REG_REF_PLACEHOLDER:")
                            .unwrap_or(&msg);
                        errors.push(format!("Register statement {sid} has no source references"));
                    }
                } else {
                    errors.push(msg);
                }
            }
        }
    }
    drop(statement_ids);
    drop(entity_ids);

    if register_record_count == 0 {
        errors.push("No register record entities were generated.".to_string());
    }
    if declared_interest_count == 0 {
        errors.push("No declared-interest statements were generated.".to_string());
    }

    // 5. Browse record -> entity mapping
    let mapping_url = manifest
        .get("indexes")
        .and_then(|i| i.get("browseRecordToEntity"))
        .and_then(|v| v.as_str());
    let mapping_payload = read_json_value(&resolver.site_url_to_path(mapping_url)?)?;
    let mut mapping_items = mapping_payload
        .get("items")
        .and_then(|v| v.as_object())
        .cloned()
        .unwrap_or_default();

    let by_type_obj = mapping_payload.get("byType").and_then(|v| v.as_object());
    if let Some(by_type) = by_type_obj {
        let urls: Vec<String> = by_type
            .values()
            .filter_map(|v| v.as_str().map(|s| s.to_string()))
            .collect();
        let part_maps: Result<Vec<serde_json::Map<String, Value>>, String> = urls
            .par_iter()
            .map(|u| {
                let p = resolver.site_url_to_path(Some(u))?;
                let v = read_json_value(&p)?;
                Ok(v.get("items")
                    .and_then(|m| m.as_object())
                    .cloned()
                    .unwrap_or_default())
            })
            .collect();
        for part in part_maps? {
            for (k, v) in part {
                mapping_items.insert(k, v);
            }
        }
        let expected_total = mapping_payload.get("total").and_then(|v| v.as_u64());
        if expected_total != Some(mapping_items.len() as u64) {
            let total_disp = js_val_to_str(mapping_payload.get("total"));
            errors.push(format!(
                "Browse mapping parts hold {} keys; the index says {}.",
                mapping_items.len(),
                total_disp
            ));
        }
    }

    // 6. Load Browse datasets ONCE (reused across browse mappings, person elections, map/source coverage!)
    let maps_items: Vec<MapBrowseItem> = load_browse_typed(&resolver, "maps.json")?;
    let persons_items: Vec<PersonBrowseItem> = load_browse_typed(&resolver, "persons.json")?;
    let parties_items: Vec<BrowseKeyItem> = load_browse_typed(&resolver, "parties.json")?;
    let elections_items: Vec<BrowseKeyItem> = load_browse_typed(&resolver, "elections.json")?;
    let sources_items: Vec<SourceBrowseItem> = load_browse_typed(&resolver, "sources.json")?;

    check_browse_mapping_list(
        "maps",
        maps_items.len(),
        |i| {
            let x = &maps_items[i];
            (false, x.slug.clone(), x.id.clone(), x.key.clone(), x.title.clone(), x.name.clone())
        },
        &mapping_items,
        &mut errors,
    );
    check_browse_mapping_list(
        "persons",
        persons_items.len(),
        |i| {
            let x = &persons_items[i];
            (false, x.slug.clone(), x.id.clone(), x.key.clone(), x.title.clone(), x.name.clone())
        },
        &mapping_items,
        &mut errors,
    );
    check_browse_mapping_list(
        "parties",
        parties_items.len(),
        |i| {
            let x = &parties_items[i];
            (false, x.slug.clone(), x.id.clone(), x.key.clone(), x.title.clone(), x.name.clone())
        },
        &mapping_items,
        &mut errors,
    );
    check_browse_mapping_list(
        "elections",
        elections_items.len(),
        |i| {
            let x = &elections_items[i];
            (false, x.slug.clone(), x.id.clone(), x.key.clone(), x.title.clone(), x.name.clone())
        },
        &mapping_items,
        &mut errors,
    );
    check_browse_mapping_list(
        "sources",
        sources_items.len(),
        |i| {
            let x = &sources_items[i];
            let skip = is_graph_excluded_source_id(x.id.as_deref().unwrap_or(""));
            (skip, x.slug.clone(), x.id.clone(), x.key.clone(), x.title.clone(), x.name.clone())
        },
        &mapping_items,
        &mut errors,
    );

    // 7. validateLookupIndex + statementsBySubjectMap (parallel bucket reads!)
    let mut carla_statement_shard_url: Option<String> = None;
    let subject_map_url = manifest
        .get("indexes")
        .and_then(|i| i.get("statementsBySubjectMap"))
        .and_then(|v| v.as_str());
    let lookup_url = manifest
        .get("indexes")
        .and_then(|i| i.get("lookup"))
        .and_then(|v| v.as_str());

    if lookup_url.map(|s| s.is_empty()).unwrap_or(true) {
        errors.push("Graph manifest has no indexes.lookup; Browse record pages would fall back to the whole maps (about 56 MB).".to_string());
        if let Some(cid) = carla_id.as_deref() {
            if let Some(sm_url) = subject_map_url {
                let sm = read_json_value(&resolver.site_url_to_path(Some(sm_url))?)?;
                carla_statement_shard_url = sm
                    .get("items")
                    .and_then(|m| m.get(cid))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
            }
        }
    } else {
        let head = read_json_value(&resolver.site_url_to_path(lookup_url)?)?;
        let bucket_pad = head
            .get("bucketPad")
            .and_then(|v| v.as_u64())
            .unwrap_or(4) as usize;
        let browse_bucket_count = head
            .get("buckets")
            .and_then(|b| b.get("browse"))
            .and_then(|v| v.as_u64())
            .ok_or_else(|| "lookup.json missing buckets.browse".to_string())?
            as usize;
        let browse_url_tpl = head
            .get("urls")
            .and_then(|u| u.get("browse"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| "lookup.json missing urls.browse".to_string())?;

        // Determine distinct needed browse buckets and load them in parallel
        let mut needed_browse_buckets: HashSet<usize> = HashSet::new();
        for key in mapping_items.keys() {
            needed_browse_buckets.insert(fnv1a_utf16_bucket(key, browse_bucket_count));
        }
        let browse_bucket_list: Vec<usize> = needed_browse_buckets.into_iter().collect();
        let loaded_browse_buckets: Result<HashMap<usize, HashMap<String, Value>>, String> =
            browse_bucket_list
                .par_iter()
                .map(|&b| {
                    let name = format!("{b:0width$}", width = bucket_pad);
                    let url = browse_url_tpl.replace("{bucket}", &name);
                    let p = resolver.site_url_to_path(Some(&url))?;
                    Ok((b, read_bucket_items(&p)?))
                })
                .collect();
        let loaded_browse_buckets = loaded_browse_buckets?;

        let mut missing_lookup = 0usize;
        for (key, entity_id) in &mapping_items {
            let b = fnv1a_utf16_bucket(key, browse_bucket_count);
            let matched = loaded_browse_buckets
                .get(&b)
                .and_then(|m| m.get(key))
                .map(|v| v == entity_id)
                .unwrap_or(false);
            if !matched {
                missing_lookup += 1;
                if missing_lookup <= 5 {
                    errors.push(format!(
                        "Lookup: Browse key {key} does not resolve to {}",
                        js_val_to_str(Some(entity_id))
                    ));
                }
            }
        }
        if missing_lookup > 5 {
            errors.push(format!(
                "Lookup: {missing_lookup} Browse keys in all do not resolve."
            ));
        }
        drop(loaded_browse_buckets);

        // Subject map + entity buckets in parallel
        let subject_map = read_json_value(&resolver.site_url_to_path(subject_map_url)?)?;
        let subject_items = subject_map.get("items").and_then(|v| v.as_object());
        if let (Some(cid), Some(sm_items)) = (carla_id.as_deref(), subject_items) {
            carla_statement_shard_url = sm_items
                .get(cid)
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
        }

        let entity_bucket_count = head
            .get("buckets")
            .and_then(|b| b.get("entity"))
            .and_then(|v| v.as_u64())
            .ok_or_else(|| "lookup.json missing buckets.entity".to_string())?
            as usize;
        let entity_url_tpl = head
            .get("urls")
            .and_then(|u| u.get("entity"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| "lookup.json missing urls.entity".to_string())?;
        let stmt_pattern_url = head
            .get("shards")
            .and_then(|s| s.get("statements"))
            .and_then(|s| s.get("url"))
            .and_then(|v| v.as_str());
        let stmt_pattern_pad = head
            .get("shards")
            .and_then(|s| s.get("statements"))
            .and_then(|s| s.get("pad"))
            .and_then(|v| v.as_u64())
            .unwrap_or(3) as usize;

        if let Some(sm_items) = subject_items {
            let mut needed_entity_buckets: HashSet<usize> = HashSet::new();
            for subject_id in sm_items.keys() {
                needed_entity_buckets.insert(fnv1a_utf16_bucket(subject_id, entity_bucket_count));
            }
            let entity_bucket_list: Vec<usize> = needed_entity_buckets.into_iter().collect();
            let loaded_entity_buckets: Result<HashMap<usize, HashMap<String, Value>>, String> =
                entity_bucket_list
                    .par_iter()
                    .map(|&b| {
                        let name = format!("{b:0width$}", width = bucket_pad);
                        let url = entity_url_tpl.replace("{bucket}", &name);
                        let p = resolver.site_url_to_path(Some(&url))?;
                        Ok((b, read_bucket_items(&p)?))
                    })
                    .collect();
            let loaded_entity_buckets = loaded_entity_buckets?;

            let mut wrong_shard = 0usize;
            for (subject_id, shard_url_val) in sm_items {
                let b = fnv1a_utf16_bucket(subject_id, entity_bucket_count);
                let entry = loaded_entity_buckets.get(&b).and_then(|m| m.get(subject_id));
                let expected: Option<String> = match (entry, stmt_pattern_url) {
                    (Some(e), Some(tpl)) => {
                        let st_str = match e.get("st") {
                            Some(Value::Number(n)) => n.to_string(),
                            Some(Value::String(s)) => s.clone(),
                            _ => "undefined".to_string(),
                        };
                        let padded = if st_str.len() < stmt_pattern_pad {
                            format!("{}{}", "0".repeat(stmt_pattern_pad - st_str.len()), st_str)
                        } else {
                            st_str
                        };
                        Some(tpl.replace("{n}", &padded))
                    }
                    _ => None,
                };
                let matches = match (&expected, shard_url_val) {
                    (Some(exp), Value::String(actual)) => exp == actual,
                    (None, Value::Null) => true,
                    _ => false,
                };
                if !matches {
                    wrong_shard += 1;
                    if wrong_shard <= 5 {
                        errors.push(format!(
                            "Lookup: entity {subject_id} points to {}, the subject map to {}",
                            expected.as_deref().unwrap_or("null"),
                            js_val_to_str(Some(shard_url_val))
                        ));
                    }
                }
            }
            if wrong_shard > 5 {
                errors.push(format!(
                    "Lookup: {wrong_shard} subjects in all point at the wrong statement shard."
                ));
            }
        }
    }

    // 8. Register interest mappings + detail coverage (load index ONCE, detail shards in parallel!)
    let register_index_items: Vec<RegisterIndexItem> =
        load_browse_typed(&resolver, "register-interests.json")?;
    let mut missing_reg_mappings: Vec<String> = Vec::new();
    for item in &register_index_items {
        let mut keys = Vec::with_capacity(3);
        keys.push(format!(
            "register-interests:{}",
            item.slug.as_deref().unwrap_or("undefined")
        ));
        keys.push(format!(
            "register-interests:{}",
            item.id.as_deref().unwrap_or("undefined")
        ));
        keys.push(format!(
            "register-interests:{}",
            slugify(item.title.as_deref().unwrap_or(""))
        ));
        let found = keys.iter().any(|k| {
            mapping_items
                .get(k)
                .map(|v| match v {
                    Value::Null => false,
                    Value::Bool(b) => *b,
                    Value::String(s) => !s.is_empty(),
                    _ => true,
                })
                .unwrap_or(false)
        });
        if !found {
            let disp = first_identifier(
                item.slug.as_deref(),
                item.id.as_deref(),
                None,
                item.title.as_deref(),
                None,
            );
            missing_reg_mappings.push(disp.to_string());
        }
    }
    if !missing_reg_mappings.is_empty() {
        let sample = missing_reg_mappings
            .iter()
            .take(5)
            .cloned()
            .collect::<Vec<_>>()
            .join(", ");
        errors.push(format!(
            "Missing graph mapping for {} register-interest Browse records. First missing: {}",
            missing_reg_mappings.len(),
            sample
        ));
    }
    drop(mapping_items);

    // Load register detail shards in parallel
    let reg_detail_urls: Vec<String> = {
        let mut set = HashSet::new();
        let mut list = Vec::new();
        for item in &register_index_items {
            if let Some(u) = non_empty_str(item.detail_url.as_deref()) {
                if set.insert(u.to_string()) {
                    list.push(u.to_string());
                }
            }
        }
        list
    };

    struct IndexedRegisterDetail {
        /// (interest_count, interest_source_ref_count) per detail row
        counts: Vec<(usize, usize)>,
        by_slug: HashMap<String, usize>,
        by_id: HashMap<String, usize>,
    }

    let reg_details: Result<HashMap<String, IndexedRegisterDetail>, String> = reg_detail_urls
        .par_iter()
        .map(|u| {
            #[derive(Deserialize)]
            struct RegDetailShard {
                items: Option<Vec<RegisterDetailRow>>,
                interests: Option<Vec<RegisterDetailRow>>,
            }
            let p = resolver.site_url_to_path(Some(u))?;
            let shard: RegDetailShard = read_json_typed(&p)?;
            let rows = shard.items.or(shard.interests).unwrap_or_default();
            let mut counts = Vec::with_capacity(rows.len());
            let mut by_slug: HashMap<String, usize> = HashMap::with_capacity(rows.len());
            let mut by_id: HashMap<String, usize> = HashMap::with_capacity(rows.len());
            for (i, row) in rows.iter().enumerate() {
                let ic = row.interests.len();
                let rc: usize = row.interests.iter().map(|x| x.source_refs.len()).sum();
                counts.push((ic, rc));
                by_slug
                    .entry(normalize_key(row.slug.as_deref()))
                    .or_insert(i);
                by_id.entry(normalize_key(row.id.as_deref())).or_insert(i);
            }
            Ok((u.clone(), IndexedRegisterDetail { counts, by_slug, by_id }))
        })
        .collect();
    let reg_details = reg_details?;

    let mut reg_detail_interest_count = 0usize;
    let mut reg_detail_ref_count = 0usize;
    for item in &register_index_items {
        let Some(u) = non_empty_str(item.detail_url.as_deref()) else {
            continue;
        };
        let shard = &reg_details[u];
        let slug_k = normalize_key(item.slug.as_deref());
        let id_k = normalize_key(item.id.as_deref());
        // Preserve JS `.find((c) => norm(c.slug) === norm(item.slug) || norm(c.id) === norm(item.id))` earliest index!
        let m_slug = shard.by_slug.get(&slug_k).copied();
        let m_id = shard.by_id.get(&id_k).copied();
        let idx = match (m_slug, m_id) {
            (Some(a), Some(b)) => Some(a.min(b)),
            (Some(a), None) => Some(a),
            (None, Some(b)) => Some(b),
            (None, None) => None,
        };
        let Some(i) = idx else {
            let disp = first_identifier(item.slug.as_deref(), item.id.as_deref(), None, None, None);
            return Err(format!("Register detail row missing for {disp} in {u}"));
        };
        let (ic, rc) = shard.counts[i];
        reg_detail_interest_count += ic;
        reg_detail_ref_count += rc;
    }

    if register_record_count != register_index_items.len() {
        errors.push(format!(
            "Register record entity count {register_record_count} does not match Browse register index count {}",
            register_index_items.len()
        ));
    }
    if declared_interest_count != reg_detail_interest_count {
        errors.push(format!(
            "Declared-interest statement count {declared_interest_count} does not match grouped detail interest count {reg_detail_interest_count}"
        ));
    }
    if declared_interest_reference_count != reg_detail_ref_count {
        errors.push(format!(
            "Declared-interest reference count {declared_interest_reference_count} does not match grouped detail source reference count {reg_detail_ref_count}"
        ));
    }

    // 9. Person election appearances (reusing already-loaded persons_items!)
    let mut unique_appearances: HashSet<String> = HashSet::new();
    for person in &persons_items {
        let p_id = first_identifier(
            person.slug.as_deref(),
            person.id.as_deref(),
            None,
            person.name.as_deref(),
            person.title.as_deref(),
        );
        // Note: JS order is person.slug || person.id || person.name || person.title
        let p_key = normalize_key(Some(p_id));
        for el in &person.elections {
            let el_key = non_empty_str(el.key.as_deref()).or(non_empty_str(el.title.as_deref()));
            let composite = format!(
                "{}|{}|{}|{}|{}",
                p_key,
                normalize_key(el_key),
                normalize_key(el.constituency.as_deref()),
                normalize_key(el.party.as_deref()),
                normalize_key(el.status.as_deref()),
            );
            unique_appearances.insert(composite);
        }
    }
    let unique_count = unique_appearances.len();
    drop(unique_appearances);
    drop(persons_items);

    let candidature_count = *entity_type_counts
        .get("cg:entity-type:candidature")
        .unwrap_or(&0);
    let has_candidature_count = *statement_property_counts
        .get("cg:property:has-candidature")
        .unwrap_or(&0);
    let contest_count = *entity_type_counts
        .get("cg:entity-type:contest")
        .unwrap_or(&0);
    let min_expected = (unique_count as f64 * 0.98).floor() as usize;
    if candidature_count < min_expected {
        errors.push(format!(
            "Candidature entity count {candidature_count} is too low for {unique_count} unique person-election appearances"
        ));
    }
    if has_candidature_count < min_expected {
        errors.push(format!(
            "has-candidature statement count {has_candidature_count} is too low for {unique_count} unique person-election appearances"
        ));
    }
    if contest_count == 0 {
        errors.push("No election contest entities were generated.".to_string());
    }
    if *statement_property_counts
        .get("cg:property:appeared-in-election")
        .unwrap_or(&0)
        == 0
    {
        errors.push("No party appeared-in-election statements were generated.".to_string());
    }

    // 10. Map & source file coverage + feature coverage
    let map_layer_count = *entity_type_counts
        .get("cg:entity-type:map-layer")
        .unwrap_or(&0);
    if map_layer_count < maps_items.len() {
        errors.push(format!(
            "Map-layer entity count {map_layer_count} is lower than Browse map count {}",
            maps_items.len()
        ));
    }

    let file_urls: HashSet<String> = source_file_url_by_entity_id
        .into_values()
        .flatten()
        .collect();

    // Load unique source detail shards in parallel
    let source_detail_urls: Vec<String> = {
        let mut set = HashSet::new();
        let mut list = Vec::new();
        for item in &sources_items {
            if let Some(u) = non_empty_str(item.detail_url.as_deref()) {
                if set.insert(u.to_string()) {
                    list.push(u.to_string());
                }
            }
        }
        list
    };

    struct IndexedSourceDetail {
        rows: Vec<SourceDetailRow>,
        by_slug: HashMap<String, usize>,
        by_id: HashMap<String, usize>,
    }

    let source_details: Result<HashMap<String, IndexedSourceDetail>, String> = source_detail_urls
        .par_iter()
        .map(|u| {
            let p = resolver.site_url_to_path(Some(u))?;
            let w: ItemsWrapper<SourceDetailRow> = read_json_typed(&p)?;
            let rows = w.items.unwrap_or_default();
            let mut by_slug = HashMap::with_capacity(rows.len());
            let mut by_id = HashMap::with_capacity(rows.len());
            for (i, row) in rows.iter().enumerate() {
                by_slug
                    .entry(normalize_key(row.slug.as_deref()))
                    .or_insert(i);
                by_id.entry(normalize_key(row.id.as_deref())).or_insert(i);
            }
            Ok((u.clone(), IndexedSourceDetail { rows, by_slug, by_id }))
        })
        .collect();
    let source_details = source_details?;

    let mut expected_file_urls: Vec<String> = Vec::new();
    let mut expected_file_urls_set: HashSet<String> = HashSet::new();
    let mut expected_map_source_file_links: HashSet<String> = HashSet::new();
    let mut expected_download_links: HashSet<String> = HashSet::new();

    for map in &maps_items {
        let map_key = first_identifier(map.slug.as_deref(), map.id.as_deref(), None, map.title.as_deref(), None);
        for f in &map.source_files {
            if let Some(u) = non_empty_str(f.url.as_deref()) {
                let norm = u.trim().to_string();
                if expected_file_urls_set.insert(norm.clone()) {
                    expected_file_urls.push(norm.clone());
                }
                expected_map_source_file_links.insert(format!("{map_key}|{norm}"));
            }
        }
        for u in normalize_download_urls(&map.downloads) {
            if expected_file_urls_set.insert(u.clone()) {
                expected_file_urls.push(u.clone());
            }
            expected_download_links.insert(format!("{map_key}|{u}"));
        }
    }

    for source in &sources_items {
        let matched_detail: Option<&SourceDetailRow> =
            non_empty_str(source.detail_url.as_deref()).and_then(|u| {
                let shard = source_details.get(u)?;
                let slug_k = normalize_key(source.slug.as_deref());
                let id_k = normalize_key(source.id.as_deref());
                let m_slug = shard.by_slug.get(&slug_k).copied();
                let m_id = shard.by_id.get(&id_k).copied();
                let idx = match (m_slug, m_id) {
                    (Some(a), Some(b)) => Some(a.min(b)),
                    (Some(a), None) => Some(a),
                    (None, Some(b)) => Some(b),
                    (None, None) => None,
                }?;
                shard.rows.get(idx)
            });

        // Emulate `{ ...item, ...match }` for id, slug, title, downloads
        let effective_id = matched_detail
            .and_then(|m| m.id.as_deref())
            .or(source.id.as_deref())
            .unwrap_or("");
        if is_graph_excluded_source_id(effective_id) {
            continue;
        }
        let effective_slug = matched_detail
            .and_then(|m| m.slug.as_deref())
            .or(source.slug.as_deref());
        let effective_title = matched_detail
            .and_then(|m| m.title.as_deref())
            .or(source.title.as_deref());
        let source_key = first_identifier(
            effective_slug,
            non_empty_str(Some(effective_id)),
            None,
            effective_title,
            None,
        );
        let dl_urls = match matched_detail.and_then(|m| m.downloads.as_ref()) {
            Some(v) => normalize_download_urls(&parse_download_rows_from_value(v)),
            None => normalize_download_urls(&source.downloads),
        };
        for u in dl_urls {
            if expected_file_urls_set.insert(u.clone()) {
                expected_file_urls.push(u.clone());
            }
            expected_download_links.insert(format!("{source_key}|{u}"));
        }
    }

    let missing_urls: Vec<&String> = expected_file_urls
        .iter()
        .filter(|u| !u.is_empty() && !file_urls.contains(*u))
        .collect();
    if !missing_urls.is_empty() {
        let sample = missing_urls
            .iter()
            .take(5)
            .map(|s| s.as_str())
            .collect::<Vec<_>>()
            .join(", ");
        errors.push(format!(
            "Missing source-file entities for {} map/source file URLs. First missing: {}",
            missing_urls.len(),
            sample
        ));
    }

    let source_file_stmt_count = *statement_property_counts
        .get("cg:property:source-file")
        .unwrap_or(&0);
    let download_stmt_count = *statement_property_counts
        .get("cg:property:download")
        .unwrap_or(&0);
    if source_file_stmt_count < expected_map_source_file_links.len() {
        errors.push(format!(
            "source-file statement count {source_file_stmt_count} is lower than expected map source file links {}",
            expected_map_source_file_links.len()
        ));
    }
    if download_stmt_count < expected_download_links.len() {
        errors.push(format!(
            "download statement count {download_stmt_count} is lower than expected map/source download links {}",
            expected_download_links.len()
        ));
    }
    if *statement_property_counts
        .get("cg:property:provider")
        .unwrap_or(&0)
        == 0
    {
        errors.push("No provider statements were generated.".to_string());
    }

    // Feature coverage
    let features: Vec<FeatureBrowseItem> = load_browse_typed(&resolver, "features.json")?;
    let feature_group_count = *entity_type_counts
        .get("cg:entity-type:feature-group")
        .unwrap_or(&0);
    let geographic_feature_count = *entity_type_counts
        .get("cg:entity-type:geographic-feature")
        .unwrap_or(&0);
    let sample_feature_count: usize = features.iter().map(|f| f.sample_features.len()).sum();
    if feature_group_count != features.len() {
        errors.push(format!(
            "Feature-group entity count {feature_group_count} does not match Browse feature group count {}",
            features.len()
        ));
    }
    if geographic_feature_count != sample_feature_count {
        errors.push(format!(
            "Geographic feature entity count {geographic_feature_count} does not match bounded sample feature count {sample_feature_count}"
        ));
    }
    let feature_in_layer_count = *statement_property_counts
        .get("cg:property:feature-in-layer")
        .unwrap_or(&0);
    let has_feature_count = *statement_property_counts
        .get("cg:property:has-feature")
        .unwrap_or(&0);
    if feature_in_layer_count < feature_group_count {
        errors.push(format!(
            "feature-in-layer statement count {feature_in_layer_count} is lower than feature group count {feature_group_count}"
        ));
    }
    if has_feature_count != sample_feature_count {
        errors.push(format!(
            "has-feature statement count {has_feature_count} does not match bounded sample feature count {sample_feature_count}"
        ));
    }

    // 11. Oversized files scan (parallel stat!)
    let oversized_files = find_oversized_files(&root, &graph_dir, args.max_file_bytes);

    let report = SemanticGraphReport {
        missing_manifest: false,
        entity_count: total_entities,
        statement_count: total_statements,
        reference_count: statement_reference_count,
        register_record_count,
        declared_interest_count,
        carla_id,
        carla_statement_shard_url,
        errors_before_exports: errors,
        oversized_files,
    };

    let json = serde_json::to_string(&report).map_err(|e| e.to_string())?;
    println!("{json}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn slugify_matches_js_semantic_graph() {
        assert_eq!(slugify("Sinn Féin & Friends"), "sinn-fein-and-friends");
        assert_eq!(slugify("  ---  "), "entry");
        assert_eq!(slugify("Dáil Éireann 2024"), "dail-eireann-2024");
    }

    #[test]
    fn fnv1a_utf16_matches_js() {
        // Basic ASCII check
        let b = fnv1a_utf16_bucket("persons:carla-lockhart", 1024);
        assert!(b < 1024);
        // Deterministic value check against JS FNV-1a:
        // "a": (0x811c9dc5 ^ 97) * 0x01000193 >>> 0 = 0xe40c292c = 3826002220; % 1024 = 300
        assert_eq!(fnv1a_utf16_bucket("a", 1024), 300);
    }

    #[test]
    fn normalize_key_collapses_whitespace_and_lowercases() {
        assert_eq!(normalize_key(Some("  Carla\t\nLockhart  ")), "carla lockhart");
        assert_eq!(normalize_key(None), "");
    }
}
