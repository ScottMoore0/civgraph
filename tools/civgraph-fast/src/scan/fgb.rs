use clap::Args;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

#[derive(Args)]
pub struct FgbPromoteIdArgs {
    /// Path to render/metadata/maps-test.json (or test fixture JSON).
    #[arg(long, default_value = "render/metadata/maps-test.json")]
    pub metadata: PathBuf,

    /// Root directory for resolving relative sourceFile paths.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,

    /// Number of features to sample per FGB file.
    #[arg(long, default_value_t = 500)]
    pub sample: usize,
}

#[derive(Deserialize)]
struct RenderDoc {
    #[serde(default)]
    layers: Vec<LayerEntry>,
}

#[derive(Deserialize)]
struct LayerEntry {
    id: String,
    #[serde(rename = "sourceType")]
    source_type: Option<String>,
    #[serde(rename = "geometryType")]
    geometry_type: Option<String>,
    #[serde(rename = "promoteId")]
    promote_id: Option<String>,
    #[serde(rename = "sourceFile")]
    source_file: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FgbPromoteIdReport {
    pub checked: usize,
    pub sampled: usize,
    pub no_local_source: usize,
    pub offenders: Vec<String>,
    pub unpopulated: Vec<String>,
    pub known_unpopulated: Vec<String>,
}

const KNOWN_UNPOPULATED: &[&str] = &[
    "dcc-journey-times-across-dublin-city-from-dublin-city-council-traffic-departments-trips-system-vector",
    "dcc-noise-maps-from-traffic-sources-in-dublin-city-council-vector",
    "settlements-2015-craigavon-vector",
    "tii-national-road-network-vector",
];

fn is_splittable(geom: &str) -> bool {
    matches!(
        geom.to_ascii_lowercase().as_str(),
        "polygon" | "multipolygon" | "line" | "linestring" | "multilinestring"
    )
}

// ------------------------------------------------------------------ FlatGeobuf v3 binary parser
// Reads Header columns + skips packed Hilbert R-tree + reads ONLY Feature.properties (skipping
// geometry decoding completely!). Exact parity with flatgeobuf/lib/mjs/geojson.js.

#[derive(Debug, Clone)]
struct FgbColumn {
    name: String,
    col_type: u8,
}

const COL_BYTE: u8 = 0;
const COL_UBYTE: u8 = 1;
const COL_BOOL: u8 = 2;
const COL_SHORT: u8 = 3;
const COL_USHORT: u8 = 4;
const COL_INT: u8 = 5;
const COL_UINT: u8 = 6;
const COL_LONG: u8 = 7;
const COL_ULONG: u8 = 8;
const COL_FLOAT: u8 = 9;
const COL_DOUBLE: u8 = 10;
const COL_STRING: u8 = 11;
const COL_JSON: u8 = 12;
const COL_DATETIME: u8 = 13;
const COL_BINARY: u8 = 14;

fn read_u16_le(buf: &[u8], off: usize) -> Result<u16, String> {
    let slice = buf
        .get(off..off + 2)
        .ok_or_else(|| "unexpected EOF reading u16".to_string())?;
    Ok(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_i32_le(buf: &[u8], off: usize) -> Result<i32, String> {
    let slice = buf
        .get(off..off + 4)
        .ok_or_else(|| "unexpected EOF reading i32".to_string())?;
    Ok(i32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u32_le(buf: &[u8], off: usize) -> Result<u32, String> {
    let slice = buf
        .get(off..off + 4)
        .ok_or_else(|| "unexpected EOF reading u32".to_string())?;
    Ok(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

fn read_u64_le(buf: &[u8], off: usize) -> Result<u64, String> {
    let slice = buf
        .get(off..off + 8)
        .ok_or_else(|| "unexpected EOF reading u64".to_string())?;
    Ok(u64::from_le_bytes([
        slice[0], slice[1], slice[2], slice[3], slice[4], slice[5], slice[6], slice[7],
    ]))
}

/// Returns the byte offset of field `field_idx` inside a FlatBuffer table at `table_pos`, or None.
fn fb_field_pos(buf: &[u8], table_pos: usize, field_idx: usize) -> Result<Option<usize>, String> {
    let vtable_rel = read_i32_le(buf, table_pos)?;
    let vtable_pos = (table_pos as isize - vtable_rel as isize) as usize;
    let vtable_len = read_u16_le(buf, vtable_pos)? as usize;
    let slot = 4 + field_idx * 2;
    if slot + 2 > vtable_len {
        return Ok(None);
    }
    let field_off = read_u16_le(buf, vtable_pos + slot)? as usize;
    if field_off == 0 {
        return Ok(None);
    }
    Ok(Some(table_pos + field_off))
}

fn fb_string(buf: &[u8], field_pos: usize) -> Result<String, String> {
    let rel = read_u32_le(buf, field_pos)? as usize;
    let str_pos = field_pos + rel;
    let len = read_u32_le(buf, str_pos)? as usize;
    let bytes = buf
        .get(str_pos + 4..str_pos + 4 + len)
        .ok_or_else(|| "FlatBuffer string out of bounds".to_string())?;
    Ok(String::from_utf8_lossy(bytes).into_owned())
}

fn fb_columns(buf: &[u8], table_pos: usize, field_idx: usize) -> Result<Vec<FgbColumn>, String> {
    let Some(fpos) = fb_field_pos(buf, table_pos, field_idx)? else {
        return Ok(Vec::new());
    };
    let vec_rel = read_u32_le(buf, fpos)? as usize;
    let vec_pos = fpos + vec_rel;
    let len = read_u32_le(buf, vec_pos)? as usize;
    let mut cols = Vec::with_capacity(len);
    for i in 0..len {
        let elem_slot = vec_pos + 4 + i * 4;
        let elem_rel = read_u32_le(buf, elem_slot)? as usize;
        let col_table = elem_slot + elem_rel;
        let name = match fb_field_pos(buf, col_table, 0)? {
            Some(npos) => fb_string(buf, npos)?,
            None => String::new(),
        };
        let col_type = match fb_field_pos(buf, col_table, 1)? {
            Some(tpos) => *buf.get(tpos).ok_or_else(|| "column type OOB".to_string())?,
            None => 0,
        };
        cols.push(FgbColumn { name, col_type });
    }
    Ok(cols)
}

/// Exact packed Hilbert R-tree byte size (40 bytes per node: 4*f64 + u64).
fn calc_tree_size(num_items: u64, node_size: u16) -> u64 {
    if num_items == 0 || node_size == 0 {
        return 0;
    }
    let ns = (node_size as u64).clamp(2, 65535);
    let mut n = num_items;
    let mut num_nodes = n;
    loop {
        n = n.div_ceil(ns);
        num_nodes += n;
        if n <= 1 {
            break;
        }
    }
    num_nodes * 40
}

fn check_properties_for_promote_id(
    props: &[u8],
    columns: &[FgbColumn],
    target_col_idx: Option<usize>,
) -> Result<bool, String> {
    let Some(target) = target_col_idx else {
        // Column not even declared in schema -> always missing/empty.
        return Ok(false);
    };
    let mut off = 0usize;
    while off < props.len() {
        let col_idx = read_u16_le(props, off)? as usize;
        off += 2;
        let col = columns
            .get(col_idx)
            .ok_or_else(|| format!("property column index {col_idx} out of range"))?;
        match col.col_type {
            COL_BYTE | COL_UBYTE | COL_BOOL => {
                if off + 1 > props.len() {
                    return Err("truncated 1-byte property".to_string());
                }
                off += 1;
                if col_idx == target {
                    return Ok(true);
                }
            }
            COL_SHORT | COL_USHORT => {
                if off + 2 > props.len() {
                    return Err("truncated 2-byte property".to_string());
                }
                off += 2;
                if col_idx == target {
                    return Ok(true);
                }
            }
            COL_INT | COL_UINT | COL_FLOAT => {
                if off + 4 > props.len() {
                    return Err("truncated 4-byte property".to_string());
                }
                off += 4;
                if col_idx == target {
                    return Ok(true);
                }
            }
            COL_LONG | COL_ULONG | COL_DOUBLE => {
                if off + 8 > props.len() {
                    return Err("truncated 8-byte property".to_string());
                }
                off += 8;
                if col_idx == target {
                    return Ok(true);
                }
            }
            COL_STRING | COL_DATETIME => {
                let len = read_u32_le(props, off)? as usize;
                off += 4;
                if off + len > props.len() {
                    return Err("truncated string property".to_string());
                }
                if col_idx == target {
                    return Ok(len > 0);
                }
                off += len;
            }
            COL_JSON => {
                let len = read_u32_le(props, off)? as usize;
                off += 4;
                let slice = props
                    .get(off..off + len)
                    .ok_or_else(|| "truncated json property".to_string())?;
                if col_idx == target {
                    if len == 0 {
                        return Ok(false);
                    }
                    let s = std::str::from_utf8(slice).unwrap_or("");
                    return match serde_json::from_str::<serde_json::Value>(s) {
                        Ok(serde_json::Value::Null) => Ok(false),
                        Ok(serde_json::Value::String(ref inner)) => Ok(!inner.is_empty()),
                        Ok(_) => Ok(true),
                        Err(_) => Ok(!s.is_empty()),
                    };
                }
                off += len;
            }
            COL_BINARY => {
                let len = read_u32_le(props, off)? as usize;
                off += 4;
                if off + len > props.len() {
                    return Err("truncated binary property".to_string());
                }
                if col_idx == target {
                    return Ok(true);
                }
                off += len;
            }
            other => return Err(format!("unknown FlatGeobuf column type {other}")),
        }
    }
    Ok(false)
}

/// Inspects the first `sample` features of a FlatGeobuf file and returns `(seen, empty)`.
pub fn sample_fgb_promote_id(
    path: &Path,
    promote_id: &str,
    sample: usize,
) -> Result<(usize, usize), String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);

    // 1. Magic bytes: fgb\x03fgb\x00 (or patch 1)
    let mut magic = [0u8; 8];
    reader
        .read_exact(&mut magic)
        .map_err(|e| format!("failed reading magic bytes: {e}"))?;
    if &magic[0..3] != b"fgb" || magic[3] != 3 || &magic[4..7] != b"fgb" {
        return Err("not a FlatGeobuf v3 file".to_string());
    }

    // 2. Size-prefixed Header FlatBuffer
    let mut len_buf = [0u8; 4];
    reader
        .read_exact(&mut len_buf)
        .map_err(|e| format!("failed reading header length: {e}"))?;
    let header_len = u32::from_le_bytes(len_buf) as usize;
    let mut header_buf = vec![0u8; header_len];
    reader
        .read_exact(&mut header_buf)
        .map_err(|e| format!("failed reading header: {e}"))?;

    let root_off = read_u32_le(&header_buf, 0)? as usize;
    let header_cols = fb_columns(&header_buf, root_off, 7)?;
    let features_count = match fb_field_pos(&header_buf, root_off, 8)? {
        Some(pos) => read_u64_le(&header_buf, pos)?,
        None => 0,
    };
    let index_node_size = match fb_field_pos(&header_buf, root_off, 9)? {
        Some(pos) => read_u16_le(&header_buf, pos)?,
        None => 16, // FlatGeobuf schema default
    };

    // 3. Skip packed Hilbert R-tree spatial index if present.
    if index_node_size > 0 && features_count > 0 {
        let tree_bytes = calc_tree_size(features_count, index_node_size);
        reader
            .seek(SeekFrom::Current(tree_bytes as i64))
            .map_err(|e| format!("failed seeking past spatial index: {e}"))?;
    }

    let header_target_idx = header_cols.iter().position(|c| c.name == promote_id);

    // 4. Stream first `sample` features and inspect ONLY their properties byte vector.
    let mut seen = 0usize;
    let mut empty = 0usize;
    let mut feat_buf = Vec::new();

    while seen < sample {
        match reader.read_exact(&mut len_buf) {
            Ok(()) => {}
            Err(e) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(e) => return Err(format!("failed reading feature length: {e}")),
        }
        let feat_len = u32::from_le_bytes(len_buf) as usize;
        if feat_len == 0 {
            break;
        }
        feat_buf.resize(feat_len, 0);
        reader
            .read_exact(&mut feat_buf)
            .map_err(|e| format!("failed reading feature payload: {e}"))?;

        let froot = read_u32_le(&feat_buf, 0)? as usize;

        // Feature field 2: optional per-feature columns override
        let local_cols = fb_columns(&feat_buf, froot, 2)?;
        let (cols, target_idx) = if local_cols.is_empty() {
            (&header_cols[..], header_target_idx)
        } else {
            let idx = local_cols.iter().position(|c| c.name == promote_id);
            (&local_cols[..], idx)
        };

        // Feature field 1: properties byte vector ([ubyte])
        let populated = match fb_field_pos(&feat_buf, froot, 1)? {
            Some(ppos) => {
                let rel = read_u32_le(&feat_buf, ppos)? as usize;
                let vec_pos = ppos + rel;
                let plen = read_u32_le(&feat_buf, vec_pos)? as usize;
                let pslice = feat_buf
                    .get(vec_pos + 4..vec_pos + 4 + plen)
                    .ok_or_else(|| "feature properties out of bounds".to_string())?;
                check_properties_for_promote_id(pslice, cols, target_idx)?
            }
            None => false,
        };

        if !populated {
            empty += 1;
        }
        seen += 1;
    }

    Ok((seen, empty))
}

pub fn run(args: FgbPromoteIdArgs) -> Result<(), String> {
    let raw = fs::read_to_string(&args.metadata)
        .map_err(|e| format!("failed reading {}: {e}", args.metadata.display()))?;
    let doc: RenderDoc =
        serde_json::from_str(&raw).map_err(|e| format!("failed parsing metadata JSON: {e}"))?;

    let known_set: HashSet<&str> = KNOWN_UNPOPULATED.iter().copied().collect();

    let mut offenders = Vec::new();
    let mut checked = 0usize;
    let mut no_local_source = 0usize;

    struct WorkItem {
        index: usize,
        id: String,
        promote_id: String,
        source_file_display: String,
        source_path: PathBuf,
    }

    let mut work: Vec<WorkItem> = Vec::new();

    for (index, layer) in doc.layers.iter().enumerate() {
        let st = layer.source_type.as_deref().unwrap_or("");
        if st != "pmtiles" && st != "mvt" {
            continue;
        }
        let gt = layer.geometry_type.as_deref().unwrap_or("");
        if !is_splittable(gt) {
            continue;
        }
        checked += 1;
        let Some(ref promote_id) = layer.promote_id else {
            offenders.push(layer.id.clone());
            continue;
        };
        if promote_id.is_empty() {
            offenders.push(layer.id.clone());
            continue;
        }
        if promote_id == "civ_fid" {
            continue;
        }
        let Some(ref sf) = layer.source_file else {
            no_local_source += 1;
            continue;
        };
        if !sf.to_ascii_lowercase().ends_with(".fgb") {
            no_local_source += 1;
            continue;
        }
        let full = if Path::new(sf).is_absolute() {
            PathBuf::from(sf)
        } else {
            args.root.join(sf)
        };
        if !full.exists() {
            no_local_source += 1;
            continue;
        }
        work.push(WorkItem {
            index,
            id: layer.id.clone(),
            promote_id: promote_id.clone(),
            source_file_display: sf.clone(),
            source_path: full,
        });
    }

    let sampled = work.len();
    let sample_limit = args.sample;

    enum Outcome {
        Ok,
        Unpopulated(String),
        KnownUnpopulated(String),
    }

    let mut outcomes: Vec<(usize, Outcome)> = work
        .par_iter()
        .map(|item| {
            let outcome = match sample_fgb_promote_id(&item.source_path, &item.promote_id, sample_limit)
            {
                Ok((seen, empty)) if seen > 0 && empty > 0 => {
                    let msg = format!(
                        "{}: promoteId {} is empty on {} of the first {} source features",
                        item.id, item.promote_id, empty, seen
                    );
                    if known_set.contains(item.id.as_str()) {
                        Outcome::KnownUnpopulated(msg)
                    } else {
                        Outcome::Unpopulated(msg)
                    }
                }
                Ok(_) => Outcome::Ok,
                Err(err) => Outcome::Unpopulated(format!(
                    "{}: could not read {} ({})",
                    item.id, item.source_file_display, err
                )),
            };
            (item.index, outcome)
        })
        .collect();

    // Preserve exact layer order from maps-test.json.
    outcomes.sort_by_key(|(idx, _)| *idx);

    let mut unpopulated = Vec::new();
    let mut known_unpopulated = Vec::new();
    for (_, outcome) in outcomes {
        match outcome {
            Outcome::Ok => {}
            Outcome::Unpopulated(msg) => unpopulated.push(msg),
            Outcome::KnownUnpopulated(msg) => known_unpopulated.push(msg),
        }
    }

    let report = FgbPromoteIdReport {
        checked,
        sampled,
        no_local_source,
        offenders,
        unpopulated,
        known_unpopulated,
    };
    let json = serde_json::to_string(&report).map_err(|e| e.to_string())?;
    println!("{json}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tree_size_matches_flatgeobuf_spec() {
        assert_eq!(calc_tree_size(0, 16), 0);
        assert_eq!(calc_tree_size(1, 16), 2 * 40);
        assert_eq!(calc_tree_size(16, 16), 17 * 40);
        assert_eq!(calc_tree_size(17, 16), (17 + 2 + 1) * 40);
    }

    #[test]
    fn property_decoder_handles_types_and_empty_strings() {
        let cols = vec![
            FgbColumn {
                name: "OBJECTID".to_string(),
                col_type: COL_INT,
            },
            FgbColumn {
                name: "CODE".to_string(),
                col_type: COL_STRING,
            },
        ];
        // col 0 = 42i32, col 1 = "" (empty string)
        let mut props = Vec::new();
        props.extend_from_slice(&0u16.to_le_bytes());
        props.extend_from_slice(&42i32.to_le_bytes());
        props.extend_from_slice(&1u16.to_le_bytes());
        props.extend_from_slice(&0u32.to_le_bytes());

        assert!(check_properties_for_promote_id(&props, &cols, Some(0)).unwrap());
        assert!(!check_properties_for_promote_id(&props, &cols, Some(1)).unwrap());
        assert!(!check_properties_for_promote_id(&props, &cols, None).unwrap());
    }
}
