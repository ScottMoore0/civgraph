use clap::Args;
use md5::{Digest as Md5Digest, Md5};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use std::collections::{HashMap, HashSet};
use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};

const MIB: usize = 1024 * 1024;
const PRIMARY_PART_MIB: &[usize] = &[8, 5, 10, 16, 15, 20, 25, 32, 50, 64, 100, 128];

#[derive(Args)]
pub struct SourceCacheArgs {
    /// Repository root directory.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,

    /// Checkout holding the local working-copy files (defaults to --root).
    #[arg(long)]
    pub source_root: Option<PathBuf>,

    /// Comma-separated layer or map IDs to restrict checking to.
    #[arg(long)]
    pub ids: Option<String>,

    /// Data origin URL (e.g. https://data.civgraph.net) passed from @civgraph/config.
    #[arg(long)]
    pub data_origin: String,

    /// Path to maps catalogue JSON.
    #[arg(long, default_value = "data/database/maps.json")]
    pub maps: PathBuf,

    /// Path to recorded download checksums JSON.
    #[arg(long, default_value = "data/database/download-checksums.json")]
    pub checksums: PathBuf,

    /// Path to written tile-source-differences JSON.
    #[arg(long, default_value = "config/tile-source-differences.json")]
    pub differences: PathBuf,

    /// Path to render metadata JSON.
    #[arg(long, default_value = "render/metadata/maps-test.json")]
    pub render: PathBuf,
}

#[derive(Deserialize)]
struct CatalogueDoc {
    maps: Vec<CatalogueEntry>,
}

#[derive(Deserialize)]
struct CatalogueEntry {
    id: String,
    files: Option<CatalogueFiles>,
    #[serde(default)]
    variants: Vec<CatalogueEntry>,
}

#[derive(Deserialize)]
struct CatalogueFiles {
    fgb: Option<serde_json::Value>,
}

#[derive(Deserialize)]
struct ChecksumsDoc {
    downloads: HashMap<String, DownloadChecksum>,
}

#[derive(Deserialize, Clone)]
pub struct DownloadChecksum {
    pub bytes: Option<u64>,
    pub etag: Option<String>,
}

#[derive(Deserialize)]
struct DifferencesDoc {
    #[serde(default)]
    layers: HashMap<String, WrittenDifference>,
    #[serde(default)]
    stale: HashMap<String, String>,
}

#[derive(Deserialize, Clone)]
pub struct WrittenDifference {
    pub source: String,
    pub why: String,
}

#[derive(Deserialize)]
struct RenderDoc {
    #[serde(default)]
    layers: Vec<DrawnLayer>,
}

#[derive(Deserialize)]
struct DrawnLayer {
    id: String,
    #[serde(rename = "sourceMapId")]
    source_map_id: Option<String>,
    #[serde(rename = "sourceFile")]
    source_file: Option<String>,
    #[serde(rename = "aliasOf")]
    alias_of: Option<String>,
    #[serde(rename = "cloneOf")]
    clone_of: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SourceCacheReport {
    pub same: usize,
    #[serde(rename = "writtenDown")]
    pub written_down: usize,
    #[serde(rename = "noLocal")]
    pub no_local: usize,
    pub known: Vec<String>,
    pub faults: Vec<String>,
}

fn all_part_sizes() -> Vec<usize> {
    let mut out: Vec<usize> = PRIMARY_PART_MIB.iter().map(|n| n * MIB).collect();
    for mib in 5..=128 {
        if !PRIMARY_PART_MIB.contains(&mib) {
            out.push(mib * MIB);
        }
    }
    out
}

pub fn parse_etag(raw: &str) -> Option<(String, Option<usize>)> {
    let s = raw.trim();
    let s = s.strip_prefix("W/").unwrap_or(s);
    let s = s.trim_matches('"');
    let (hex_part, parts) = match s.split_once('-') {
        Some((h, p)) => {
            let n: usize = p.parse().ok()?;
            (h, Some(n))
        }
        None => (s, None),
    };
    if hex_part.len() != 32 || !hex_part.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some((hex_part.to_ascii_lowercase(), parts))
}

fn candidate_part_sizes(size: u64, parts: usize, sizes: &[usize]) -> Vec<usize> {
    sizes
        .iter()
        .copied()
        .filter(|&p| {
            let p64 = p as u64;
            size.div_ceil(p64) as usize == parts
        })
        .collect()
}

struct PartCut {
    size: usize,
    filled: usize,
    part: Md5,
    parts: Vec<[u8; 16]>,
}

fn multipart_etag_matches(path: &Path, file_size: u64, wanted: &str, part_sizes: &[usize]) -> Result<bool, String> {
    if part_sizes.is_empty() {
        return Ok(false);
    }
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::with_capacity(256 * 1024, file);
    let mut cuts: Vec<PartCut> = part_sizes
        .iter()
        .map(|&size| PartCut {
            size,
            filled: 0,
            part: Md5::new(),
            parts: Vec::with_capacity((file_size as usize / size) + 1),
        })
        .collect();

    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        let chunk = &buf[..n];
        for cut in &mut cuts {
            let mut offset = 0usize;
            while offset < chunk.len() {
                let take = (cut.size - cut.filled).min(chunk.len() - offset);
                cut.part.update(&chunk[offset..offset + take]);
                cut.filled += take;
                offset += take;
                if cut.filled == cut.size {
                    let digest: [u8; 16] = cut.part.finalize_reset().into();
                    cut.parts.push(digest);
                    cut.filled = 0;
                }
            }
        }
    }

    for cut in &mut cuts {
        if cut.filled > 0 {
            let digest: [u8; 16] = cut.part.finalize_reset().into();
            cut.parts.push(digest);
        }
        let mut outer = Md5::new();
        for p in &cut.parts {
            outer.update(p);
        }
        let candidate = format!("{}-{}", hex::encode(outer.finalize()), cut.parts.len());
        if candidate == wanted {
            return Ok(true);
        }
    }
    Ok(false)
}

/// Streams a file once to compute both MD5 and SHA-256.
fn hash_file_md5_sha256(path: &Path) -> Result<(u64, String, String), String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::with_capacity(256 * 1024, file);
    let mut md5 = Md5::new();
    let mut sha = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    let mut total = 0u64;
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        md5.update(&buf[..n]);
        sha.update(&buf[..n]);
        total += n as u64;
    }
    Ok((total, hex::encode(md5.finalize()), hex::encode(sha.finalize())))
}

/// Checks if a local file matches an R2 ETag & byte size (returns `(is_same, file_len, sha256)`).
pub fn check_file_against_checksum(
    path: &Path,
    checksum: Option<&DownloadChecksum>,
) -> Result<(bool, u64, String), String> {
    let (file_len, md5_hex, sha256_hex) = hash_file_md5_sha256(path)?;
    let Some(cs) = checksum else {
        return Ok((false, file_len, sha256_hex));
    };
    if let Some(expected_bytes) = cs.bytes {
        if expected_bytes != file_len {
            return Ok((false, file_len, sha256_hex));
        }
    }
    let Some(ref etag_raw) = cs.etag else {
        return Ok((false, file_len, sha256_hex));
    };
    let Some((etag_md5, parts_opt)) = parse_etag(etag_raw) else {
        return Ok((false, file_len, sha256_hex));
    };
    match parts_opt {
        None => Ok((md5_hex == etag_md5, file_len, sha256_hex)),
        Some(parts) => {
            let wanted = format!("{etag_md5}-{parts}");
            let primary: Vec<usize> = PRIMARY_PART_MIB.iter().map(|n| n * MIB).collect();
            let cand1 = candidate_part_sizes(file_len, parts, &primary);
            if !cand1.is_empty() && multipart_etag_matches(path, file_len, &wanted, &cand1)? {
                return Ok((true, file_len, sha256_hex));
            }
            let all = all_part_sizes();
            let cand2 = candidate_part_sizes(file_len, parts, &all[primary.len()..]);
            if !cand2.is_empty() && multipart_etag_matches(path, file_len, &wanted, &cand2)? {
                return Ok((true, file_len, sha256_hex));
            }
            Ok((false, file_len, sha256_hex))
        }
    }
}

fn resolve_path(root: &Path, p: &Path) -> PathBuf {
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        root.join(p)
    }
}

fn fgb_downloads(catalogue: &CatalogueDoc, data_origin: &str) -> HashMap<String, String> {
    let mut out = HashMap::new();
    let origin = data_origin.trim_end_matches('/');
    let mut visit = |entry: &CatalogueEntry| {
        if let Some(ref files) = entry.files {
            if let Some(fgb) = files.fgb.as_ref().and_then(|v| v.as_str()) {
                let url = if fgb.starts_with("http:") || fgb.starts_with("https:") {
                    fgb.to_string()
                } else {
                    format!("{}/{}", origin, fgb.trim_start_matches('/'))
                };
                out.insert(entry.id.clone(), url);
            }
        }
    };
    for map in &catalogue.maps {
        visit(map);
        for v in &map.variants {
            visit(v);
        }
    }
    out
}

pub fn run(args: SourceCacheArgs) -> Result<(), String> {
    let source_root = args.source_root.clone().unwrap_or_else(|| args.root.clone());

    let only: HashSet<String> = args
        .ids
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let catalogue: CatalogueDoc = serde_json::from_str(
        &fs::read_to_string(resolve_path(&args.root, &args.maps))
            .map_err(|e| format!("failed reading maps.json: {e}"))?,
    )
    .map_err(|e| format!("failed parsing maps.json: {e}"))?;

    let checksums_doc: ChecksumsDoc = serde_json::from_str(
        &fs::read_to_string(resolve_path(&args.root, &args.checksums))
            .map_err(|e| format!("failed reading download-checksums.json: {e}"))?,
    )
    .map_err(|e| format!("failed parsing download-checksums.json: {e}"))?;

    let diffs_doc: DifferencesDoc = serde_json::from_str(
        &fs::read_to_string(resolve_path(&args.root, &args.differences))
            .map_err(|e| format!("failed reading tile-source-differences.json: {e}"))?,
    )
    .map_err(|e| format!("failed parsing tile-source-differences.json: {e}"))?;

    let render_doc: RenderDoc = serde_json::from_str(
        &fs::read_to_string(resolve_path(&args.root, &args.render))
            .map_err(|e| format!("failed reading maps-test.json: {e}"))?,
    )
    .map_err(|e| format!("failed parsing maps-test.json: {e}"))?;

    let downloads = fgb_downloads(&catalogue, &args.data_origin);

    struct WorkItem {
        id: String,
        download: String,
        local: PathBuf,
    }

    let work: Vec<WorkItem> = render_doc
        .layers
        .iter()
        .filter_map(|layer| {
            let map_key = layer.source_map_id.as_deref().unwrap_or(&layer.id);
            let download = downloads.get(map_key)?;
            let sf = layer.source_file.as_deref()?;
            if sf.is_empty() || layer.alias_of.is_some() || layer.clone_of.is_some() {
                return None;
            }
            if !only.is_empty()
                && !only.contains(&layer.id)
                && !layer
                    .source_map_id
                    .as_deref()
                    .map(|s| only.contains(s))
                    .unwrap_or(false)
            {
                return None;
            }
            let local = resolve_path(&source_root, Path::new(sf));
            Some(WorkItem {
                id: layer.id.clone(),
                download: download.clone(),
                local,
            })
        })
        .collect();

    enum Verdict {
        NoLocal,
        Same,
        WrittenDown,
        Known(String),
        Fault(String),
    }

    let verdicts: Vec<Verdict> = work
        .par_iter()
        .map(|item| {
            if !item.local.exists() {
                return Verdict::NoLocal;
            }
            let checksum = checksums_doc.downloads.get(&item.download);
            let written = diffs_doc.layers.get(&item.id);
            let is_stale = diffs_doc.stale.contains_key(&item.id);

            let (is_same, file_len, sha256) = match check_file_against_checksum(&item.local, checksum)
            {
                Ok(v) => v,
                Err(err) => {
                    return Verdict::Fault(format!("{}: {} could not be read: {err}", item.id, item.download));
                }
            };

            let (state, why) = if is_same {
                ("same", format!("the source is the download {}", item.download))
            } else if let Some(w) = written.filter(|w| w.source == sha256) {
                ("written-down", w.why.clone())
            } else if checksum.is_none() && written.is_none() {
                (
                    "refused",
                    format!(
                        "no checksum is recorded for {}: node scripts/publish/download-checksums.mjs --write",
                        item.download
                    ),
                )
            } else {
                let line = format!("\"{}\": {{ \"source\": \"{}\", \"why\": \"...\" }}", item.id, sha256);
                let expected_desc = match checksum.and_then(|c| c.bytes) {
                    Some(b) => format!("{b} bytes"),
                    None => "no checksum recorded".to_string(),
                };
                let written_clause = if written.is_some() {
                    ", nor the file its written difference names"
                } else {
                    ""
                };
                (
                    "refused",
                    format!(
                        "the source file ({file_len} bytes) is not the map's download, {} ({expected_desc}){written_clause}. Build from the download, or, if the source is meant to differ, say why in config/tile-source-differences.json: {line}",
                        item.download
                    ),
                )
            };

            if state == "refused" && is_stale {
                return Verdict::Known(item.id.clone());
            }
            if state == "refused" {
                return Verdict::Fault(format!("{}: {why}", item.id));
            }
            if is_stale {
                return Verdict::Fault(format!(
                    "{}: its working copy is no longer out of date. Take it off \"stale\" in config/tile-source-differences.json",
                    item.id
                ));
            }
            if state == "same" {
                Verdict::Same
            } else {
                Verdict::WrittenDown
            }
        })
        .collect();

    let mut same = 0usize;
    let mut written_down = 0usize;
    let mut no_local = 0usize;
    let mut known = Vec::new();
    let mut faults = Vec::new();

    for v in verdicts {
        match v {
            Verdict::NoLocal => no_local += 1,
            Verdict::Same => same += 1,
            Verdict::WrittenDown => written_down += 1,
            Verdict::Known(id) => known.push(id),
            Verdict::Fault(msg) => faults.push(msg),
        }
    }
    known.sort();
    faults.sort();

    let report = SourceCacheReport {
        same,
        written_down,
        no_local,
        known,
        faults,
    };
    let json = serde_json::to_string(&report).map_err(|e| e.to_string())?;
    println!("{json}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_single_and_multipart_etags() {
        assert_eq!(
            parse_etag("\"d41d8cd98f00b204e9800998ecf8427e\""),
            Some(("d41d8cd98f00b204e9800998ecf8427e".to_string(), None))
        );
        assert_eq!(
            parse_etag("W/\"d41d8cd98f00b204e9800998ecf8427e-3\""),
            Some(("d41d8cd98f00b204e9800998ecf8427e".to_string(), Some(3)))
        );
        assert_eq!(parse_etag("not-an-etag"), None);
    }
}
