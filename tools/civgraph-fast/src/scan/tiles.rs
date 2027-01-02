use clap::Args;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{BufReader, Read};
use std::path::{Path, PathBuf};

#[derive(Args)]
pub struct TilesArgs {
    /// Repository root directory.
    #[arg(long, default_value = ".")]
    pub root: PathBuf,

    /// Checkout holding local source files (defaults to --root).
    #[arg(long)]
    pub source_root: Option<PathBuf>,

    /// Path to render/metadata/maps-test.json.
    #[arg(long, default_value = "render/metadata/maps-test.json")]
    pub metadata: PathBuf,

    /// Path to data/database/tile-content-hash-baseline.json.
    #[arg(long, default_value = "data/database/tile-content-hash-baseline.json")]
    pub baseline: PathBuf,
}

#[derive(Deserialize)]
struct RenderDoc {
    #[serde(default)]
    layers: Vec<LayerEntry>,
}

#[derive(Deserialize)]
struct LayerEntry {
    id: Option<String>,
    #[serde(rename = "sourceType")]
    source_type: Option<String>,
    #[serde(rename = "sourceFile")]
    source_file: Option<String>,
    #[serde(rename = "aliasOf")]
    alias_of: Option<String>,
    #[serde(rename = "cloneOf")]
    clone_of: Option<String>,
    #[serde(rename = "tilePackage")]
    tile_package: Option<TilePackage>,
}

#[derive(Deserialize)]
struct TilePackage {
    #[serde(rename = "sourceSha256")]
    source_sha256: Option<String>,
}

#[derive(Deserialize)]
struct BaselineDoc {
    unrecorded: usize,
}

#[derive(Debug, Serialize)]
pub struct TileMismatch {
    pub id: String,
    pub recorded: String,
    pub actual: String,
    pub message: String,
}

#[derive(Debug, Serialize)]
pub struct TilesReport {
    pub checked: usize,
    pub skipped: usize,
    pub aliases: usize,
    pub unrecorded: Vec<String>,
    #[serde(rename = "baselineUnrecorded")]
    pub baseline_unrecorded: usize,
    pub mismatched: Vec<TileMismatch>,
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| e.to_string())?;
    let mut reader = BufReader::with_capacity(256 * 1024, file);
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 256 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

fn resolve_path(root: &Path, p: &Path) -> PathBuf {
    if p.is_absolute() {
        p.to_path_buf()
    } else {
        root.join(p)
    }
}

pub fn run(args: TilesArgs) -> Result<(), String> {
    let source_root = args.source_root.clone().unwrap_or_else(|| args.root.clone());
    let meta_path = resolve_path(&args.root, &args.metadata);
    let doc: RenderDoc = serde_json::from_str(
        &fs::read_to_string(&meta_path)
            .map_err(|e| format!("failed reading {}: {e}", meta_path.display()))?,
    )
    .map_err(|e| format!("failed parsing metadata: {e}"))?;

    let mut skipped = 0usize;
    let mut aliases = 0usize;
    let mut unrecorded = Vec::new();

    struct WorkItem {
        index: usize,
        id: String,
        path: PathBuf,
        recorded: String,
    }

    let mut work = Vec::new();
    for (index, layer) in doc.layers.iter().enumerate() {
        if layer.source_type.as_deref() != Some("pmtiles") {
            continue;
        }
        let Some(ref sf) = layer.source_file else {
            continue;
        };
        if sf.is_empty() {
            continue;
        }
        let id = layer.id.clone().unwrap_or_default();
        if layer.alias_of.is_some() || layer.clone_of.is_some() || id.ends_with("-alias") {
            aliases += 1;
            continue;
        }
        let full = resolve_path(&source_root, Path::new(sf));
        if !full.exists() {
            skipped += 1;
            continue;
        }
        let recorded = layer
            .tile_package
            .as_ref()
            .and_then(|tp| tp.source_sha256.as_ref())
            .filter(|s| !s.is_empty());
        let Some(recorded) = recorded else {
            unrecorded.push(id);
            continue;
        };
        work.push(WorkItem {
            index,
            id,
            path: full,
            recorded: recorded.clone(),
        });
    }

    let checked = work.len();

    let mut mismatched_indexed: Vec<(usize, TileMismatch)> = work
        .par_iter()
        .filter_map(|item| {
            let actual = match sha256_file(&item.path) {
                Ok(h) => h,
                Err(e) => format!("ERROR:{e}"),
            };
            if actual != item.recorded {
                let rec_short = &item.recorded[..item.recorded.len().min(16)];
                let act_short = &actual[..actual.len().min(16)];
                let message = format!(
                    "{}: source has changed since the archive was built\n      recorded {rec_short}…\n      actual   {act_short}…",
                    item.id
                );
                Some((
                    item.index,
                    TileMismatch {
                        id: item.id.clone(),
                        recorded: item.recorded.clone(),
                        actual,
                        message,
                    },
                ))
            } else {
                None
            }
        })
        .collect();

    mismatched_indexed.sort_by_key(|(idx, _)| *idx);
    let mismatched = mismatched_indexed.into_iter().map(|(_, m)| m).collect();

    let baseline_path = resolve_path(&args.root, &args.baseline);
    let baseline_unrecorded = if baseline_path.exists() {
        serde_json::from_str::<BaselineDoc>(
            &fs::read_to_string(&baseline_path)
                .map_err(|e| format!("failed reading baseline: {e}"))?,
        )
        .map_err(|e| format!("failed parsing baseline: {e}"))?
        .unrecorded
    } else {
        unrecorded.len()
    };

    let report = TilesReport {
        checked,
        skipped,
        aliases,
        unrecorded,
        baseline_unrecorded,
        mismatched,
    };
    let json = serde_json::to_string(&report).map_err(|e| e.to_string())?;
    println!("{json}");
    Ok(())
}
