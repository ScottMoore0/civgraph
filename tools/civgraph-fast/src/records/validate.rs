use crate::records::hash::{apply_volatile_json, row_hash, SchemaSpecFile, TableSpec};
use clap::Args;
use rayon::prelude::*;
use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

#[derive(Args)]
pub struct ValidateArgs {
    /// Path to SQLite database to validate.
    #[arg(long)]
    pub db: PathBuf,

    /// Path to schema spec JSON exported from @civgraph/schema.
    #[arg(long)]
    pub spec: PathBuf,

    /// Recompute and verify every row's row_hash & row_hash_n in parallel.
    #[arg(long, default_value_t = false)]
    pub verify_hashes: bool,

    /// Skip PRAGMA quick_check (for speed when only checksums are needed).
    #[arg(long, default_value_t = false)]
    pub skip_integrity: bool,

    /// Optional comma-separated subset of table names to validate.
    #[arg(long)]
    pub tables: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct TableChecksum {
    pub n: i64,
    pub s: i64,
}

#[derive(Debug, Serialize)]
pub struct HashMismatch {
    pub table: String,
    pub rowid: i64,
    pub expected_hash: String,
    pub actual_hash: String,
    pub expected_n: i64,
    pub actual_n: i64,
}

#[derive(Debug, Serialize)]
pub struct ValidateReport {
    pub ok: bool,
    pub integrity: String,
    pub tables: HashMap<String, TableChecksum>,
    #[serde(rename = "datasetMismatches")]
    pub dataset_mismatches: Vec<String>,
    #[serde(rename = "hashMismatches")]
    pub hash_mismatches: Vec<HashMismatch>,
}

fn open_ro(path: &Path) -> Result<Connection, String> {
    Connection::open_with_flags(
        path,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("failed opening {}: {e}", path.display()))
}

fn validate_table(
    db_path: &Path,
    t: &TableSpec,
    verify_hashes: bool,
) -> Result<(String, TableChecksum, Vec<HashMismatch>), String> {
    let conn = open_ro(db_path)?;

    let sql = format!(
        "SELECT COUNT(*) AS n, COALESCE(SUM(row_hash_n), 0) AS s FROM {}",
        t.name
    );
    let (n, s): (i64, i64) = conn
        .query_row(&sql, [], |r| Ok((r.get(0)?, r.get(1)?)))
        .map_err(|e| format!("checksum query failed for {}: {e}", t.name))?;

    let mut mismatches = Vec::new();
    if verify_hashes {
        let value_cols = t.value_columns();
        let row_sql = format!(
            "SELECT rowid, {}, row_hash, row_hash_n FROM {}",
            value_cols.join(", "),
            t.name
        );
        let mut stmt = conn.prepare(&row_sql).map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        let vlen = value_cols.len();

        while let Some(r) = rows.next().map_err(|e| e.to_string())? {
            let rid: i64 = r.get(0).map_err(|e| e.to_string())?;
            let mut vals = Vec::with_capacity(vlen);
            for i in 0..vlen {
                vals.push(r.get::<_, SqlValue>(i + 1).map_err(|e| e.to_string())?);
            }
            let stored_hash: String = r.get(vlen + 1).map_err(|e| e.to_string())?;
            let stored_n: i64 = r.get(vlen + 2).map_err(|e| e.to_string())?;

            let hvals = apply_volatile_json(t, &value_cols, &vals);
            let (actual_hash, actual_n) = row_hash(&hvals);
            if actual_hash != stored_hash || actual_n != stored_n {
                mismatches.push(HashMismatch {
                    table: t.name.clone(),
                    rowid: rid,
                    expected_hash: stored_hash,
                    actual_hash,
                    expected_n: stored_n,
                    actual_n,
                });
                if mismatches.len() >= 100 {
                    break;
                }
            }
        }
    }

    Ok((t.name.clone(), TableChecksum { n, s }, mismatches))
}

pub fn run(args: ValidateArgs) -> Result<(), String> {
    let spec: SchemaSpecFile = serde_json::from_str(
        &fs::read_to_string(&args.spec)
            .map_err(|e| format!("failed reading spec {}: {e}", args.spec.display()))?,
    )
    .map_err(|e| format!("failed parsing spec JSON: {e}"))?;

    let only: HashSet<String> = args
        .tables
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let conn = open_ro(&args.db)?;
    let integrity = if args.skip_integrity {
        "skipped".to_string()
    } else {
        conn.query_row("PRAGMA quick_check", [], |r| r.get::<_, String>(0))
            .map_err(|e| format!("PRAGMA quick_check failed: {e}"))?
    };

    // Check which tables actually exist in this SQLite file (supports partial/fixture DBs).
    let existing_tables: HashSet<String> = {
        let mut stmt = conn
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        rows.filter_map(Result::ok).collect()
    };

    let recorded_checksums: Option<HashMap<String, TableChecksum>> = if existing_tables.contains("dataset") {
        conn.query_row(
            "SELECT value FROM dataset WHERE key = 'table_checksums'",
            [],
            |r| r.get::<_, Option<String>>(0),
        )
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok())
    } else {
        None
    };

    drop(conn);

    let target_tables: Vec<&TableSpec> = spec
        .tables
        .iter()
        .filter(|t| t.hashed)
        .filter(|t| only.is_empty() || only.contains(&t.name))
        .filter(|t| existing_tables.contains(&t.name))
        .collect();

    let per_table: Result<Vec<_>, String> = target_tables
        .par_iter()
        .map(|t| validate_table(&args.db, t, args.verify_hashes))
        .collect();
    let per_table = per_table?;

    let mut tables = HashMap::new();
    let mut hash_mismatches = Vec::new();
    for (name, cs, mm) in per_table {
        tables.insert(name, cs);
        hash_mismatches.extend(mm);
    }

    let mut dataset_mismatches = Vec::new();
    if let Some(ref rec) = recorded_checksums {
        for (name, actual) in &tables {
            if let Some(expected) = rec.get(name) {
                if expected != actual {
                    dataset_mismatches.push(format!(
                        "{name}: recorded {}/{}, actual {}/{}",
                        expected.n, expected.s, actual.n, actual.s
                    ));
                }
            }
        }
        dataset_mismatches.sort();
    }

    let ok = (integrity == "ok" || integrity == "skipped")
        && dataset_mismatches.is_empty()
        && hash_mismatches.is_empty();

    let report = ValidateReport {
        ok,
        integrity,
        tables,
        dataset_mismatches,
        hash_mismatches,
    };

    println!(
        "{}",
        serde_json::to_string(&report).map_err(|e| e.to_string())?
    );
    Ok(())
}
