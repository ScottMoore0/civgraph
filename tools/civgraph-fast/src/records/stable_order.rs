use crate::records::hash::{
    apply_volatile_json, f64_to_sql_value, id_of, row_hash, SchemaSpecFile, TableSpec,
};
use clap::Args;
use rayon::prelude::*;
use rusqlite::types::Value as SqlValue;
use rusqlite::{Connection, OpenFlags};
use serde::Serialize;
use std::cmp::Ordering;
use std::collections::{HashMap, HashSet, VecDeque};
use std::fs;
use std::path::PathBuf;

pub const GRID: f64 = 512.0;
const PARKED: f64 = -1e13;

#[derive(Args)]
pub struct StableOrderArgs {
    /// Target writable SQLite database to stabilise.
    #[arg(long)]
    pub db: PathBuf,

    /// Read-only seed SQLite database (previous build or last-loaded snapshot).
    #[arg(long)]
    pub seed: PathBuf,

    /// Path to schema spec JSON exported from @civgraph/schema (zero R2 schema duplication).
    #[arg(long)]
    pub spec: PathBuf,

    /// Optional comma-separated subset of table names to stabilise.
    #[arg(long)]
    pub tables: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct TableResult {
    pub changed: usize,
    pub seeded: bool,
}

#[derive(Debug, Serialize)]
pub struct StableOrderReport {
    pub results: HashMap<String, TableResult>,
}

pub type SortKey = Vec<f64>;

fn cmp_sort_keys(a: &[f64], b: &[f64]) -> Ordering {
    for (x, y) in a.iter().zip(b.iter()) {
        if x < y {
            return Ordering::Less;
        }
        if x > y {
            return Ordering::Greater;
        }
    }
    a.len().cmp(&b.len())
}

/// Exact port of `sqliteCompare` from `packages/loader/src/stable-order.mjs`:
/// NULL < numbers (Integer/Real) < UTF-8 Text (BINARY collation).
pub fn sqlite_compare(a: &SqlValue, b: &SqlValue) -> Ordering {
    fn rank(v: &SqlValue) -> u8 {
        match v {
            SqlValue::Null => 0,
            SqlValue::Integer(_) | SqlValue::Real(_) => 1,
            SqlValue::Text(_) => 2,
            SqlValue::Blob(_) => 3,
        }
    }
    let ra = rank(a);
    let rb = rank(b);
    if ra != rb {
        return ra.cmp(&rb);
    }
    match (a, b) {
        (SqlValue::Null, SqlValue::Null) => Ordering::Equal,
        (SqlValue::Integer(x), SqlValue::Integer(y)) => x.cmp(y),
        (SqlValue::Integer(x), SqlValue::Real(y)) => (*x as f64)
            .partial_cmp(y)
            .unwrap_or(Ordering::Equal),
        (SqlValue::Real(x), SqlValue::Integer(y)) => x
            .partial_cmp(&(*y as f64))
            .unwrap_or(Ordering::Equal),
        (SqlValue::Real(x), SqlValue::Real(y)) => x.partial_cmp(y).unwrap_or(Ordering::Equal),
        (SqlValue::Text(x), SqlValue::Text(y)) => x.as_bytes().cmp(y.as_bytes()),
        (SqlValue::Blob(x), SqlValue::Blob(y)) => x.cmp(y),
        _ => Ordering::Equal,
    }
}

pub fn compare_groups(a: &[SqlValue], b: &[SqlValue]) -> Ordering {
    for (x, y) in a.iter().zip(b.iter()) {
        let c = sqlite_compare(x, y);
        if c != Ordering::Equal {
            return c;
        }
    }
    a.len().cmp(&b.len())
}

/// Exact port of `longestIncreasing(keys)` from `packages/loader/src/stable-order.mjs`.
pub fn longest_increasing(keys: &[Option<SortKey>]) -> Vec<usize> {
    let mut tails: Vec<usize> = Vec::new();
    let mut prev: Vec<isize> = vec![-1; keys.len()];

    for i in 0..keys.len() {
        let Some(ref ki) = keys[i] else {
            continue;
        };
        let mut lo = 0usize;
        let mut hi = tails.len();
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let tail_key = keys[tails[mid]].as_ref().expect("tail is non-null");
            if cmp_sort_keys(tail_key, ki) == Ordering::Less {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        if lo > 0 {
            prev[i] = tails[lo - 1] as isize;
        }
        if lo == tails.len() {
            tails.push(i);
        } else {
            tails[lo] = i;
        }
    }

    let mut out = Vec::with_capacity(tails.len());
    let mut cur: isize = tails.last().map(|&idx| idx as isize).unwrap_or(-1);
    while cur >= 0 {
        out.push(cur as usize);
        cur = prev[cur as usize];
    }
    out.reverse();
    out
}

/// Exact port of `placeGroup(seedKeys)` from `packages/loader/src/stable-order.mjs`.
pub fn place_group(seed_keys: &[Option<SortKey>]) -> Option<Vec<SortKey>> {
    let anchors = longest_increasing(seed_keys);
    if anchors.is_empty() {
        return None;
    }

    let mut out: Vec<SortKey> = vec![Vec::new(); seed_keys.len()];
    for &i in &anchors {
        out[i] = seed_keys[i].clone().expect("anchor has key");
    }

    let last = |k: &SortKey| *k.last().expect("sort key non-empty");
    let with_last = |k: &SortKey, v: f64| -> SortKey {
        let mut next = k[..k.len() - 1].to_vec();
        next.push(v);
        next
    };

    // Before the first anchor: first - m, ..., first - 1
    let first_idx = anchors[0];
    let first = seed_keys[first_idx].as_ref().expect("first anchor");
    for (i, slot) in out.iter_mut().enumerate().take(first_idx) {
        *slot = with_last(first, last(first) - ((first_idx - i) as f64));
    }

    let mut a = 0usize;
    while a < anchors.len() {
        let left = anchors[a];
        let lk = seed_keys[left].as_ref().expect("left anchor");
        let mut b = a + 1;
        while b < anchors.len() {
            let rk = seed_keys[anchors[b]].as_ref().expect("right anchor");
            let m = anchors[b] - left - 1;
            if m == 0 {
                break;
            }
            let same_prefix = cmp_sort_keys(&lk[..lk.len() - 1], &rk[..rk.len() - 1]) == Ordering::Equal;
            if !same_prefix {
                break;
            }
            let lo = (last(lk) * GRID).floor();
            let hi = (last(rk) * GRID).ceil();
            if hi - lo - 1.0 >= (m as f64) {
                break;
            }
            b += 1;
        }
        let end = if b < anchors.len() {
            anchors[b]
        } else {
            seed_keys.len()
        };
        let m = end - left - 1;
        if m > 0 {
            let rk_opt = if b < anchors.len() {
                seed_keys[anchors[b]].as_ref()
            } else {
                None
            };
            let different_prefix = match rk_opt {
                None => true,
                Some(rk) => cmp_sort_keys(&lk[..lk.len() - 1], &rk[..rk.len() - 1]) != Ordering::Equal,
            };
            if different_prefix {
                for j in 0..m {
                    out[left + 1 + j] = with_last(lk, last(lk) + ((j + 1) as f64));
                }
            } else {
                let rk = rk_opt.expect("checked Some");
                let lo = (last(lk) * GRID).floor();
                let hi = (last(rk) * GRID).ceil();
                for j in 0..m {
                    let step = (((hi - lo) * ((j + 1) as f64)) / ((m + 1) as f64)).floor();
                    out[left + 1 + j] = with_last(lk, (lo + step) / GRID);
                }
            }
        }
        a = b;
    }

    Some(out)
}

fn sql_to_f64(v: &SqlValue) -> Result<f64, String> {
    match v {
        SqlValue::Integer(i) => Ok(*i as f64),
        SqlValue::Real(f) => Ok(*f),
        other => Err(format!("expected numeric sort key, got {other:?}")),
    }
}

fn columns_of(conn: &Connection, table: &str) -> HashSet<String> {
    let sql = format!("SELECT name FROM pragma_table_info('{table}')");
    let Ok(mut stmt) = conn.prepare(&sql) else {
        return HashSet::new();
    };
    let Ok(rows) = stmt.query_map([], |r| r.get::<_, String>(0)) else {
        return HashSet::new();
    };
    rows.filter_map(Result::ok).collect()
}

fn identity_columns(t: &TableSpec) -> Vec<String> {
    let so = t.stable_order.as_ref().expect("stableOrder set");
    let sort_set: HashSet<&str> = so.sort.iter().map(|s| s.as_str()).collect();
    if so.identity == "key" {
        t.pk.iter()
            .filter(|c| !sort_set.contains(c.as_str()))
            .cloned()
            .collect()
    } else {
        t.columns
            .iter()
            .map(|c| c.name.clone())
            .filter(|n| !sort_set.contains(n.as_str()) && n != "row_hash" && n != "row_hash_n")
            .collect()
    }
}

fn unique_ordered(lists: &[&[String]]) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    for list in lists {
        for item in *list {
            if seen.insert(item.clone()) {
                out.push(item.clone());
            }
        }
    }
    out
}

struct BuildRow {
    rid: i64,
    key: SortKey,
    id: String,
}

fn stabilise_table(
    db: &mut Connection,
    seed: &Connection,
    t: &TableSpec,
) -> Result<TableResult, String> {
    let so = t
        .stable_order
        .as_ref()
        .ok_or_else(|| format!("table {} has no stableOrder", t.name))?;

    // Skip single-column INTEGER PK where sort includes PK (SQLite rowid cannot be fractional).
    if t.pk.len() == 1
        && so.sort.contains(&t.pk[0])
        && t.columns
            .iter()
            .find(|c| c.name == t.pk[0])
            .map(|c| c.col_type == "INTEGER")
            .unwrap_or(false)
    {
        return Ok(TableResult {
            changed: 0,
            seeded: false,
        });
    }

    let id_cols = identity_columns(t);
    let need = unique_ordered(&[&so.group, &so.sort, &id_cols]);
    let have = columns_of(seed, &t.name);
    if !need.iter().all(|c| have.contains(c)) {
        return Ok(TableResult {
            changed: 0,
            seeded: false,
        });
    }

    let order_by_cols: Vec<String> = so.group.iter().chain(so.sort.iter()).cloned().collect();
    let order_by = order_by_cols.join(", ");

    let col_idx: HashMap<&str, usize> = need
        .iter()
        .enumerate()
        .map(|(i, c)| (c.as_str(), i))
        .collect();
    let group_idxs: Vec<usize> = so.group.iter().map(|c| col_idx[c.as_str()]).collect();
    let sort_idxs: Vec<usize> = so.sort.iter().map(|c| col_idx[c.as_str()]).collect();
    let id_idxs: Vec<usize> = id_cols.iter().map(|c| col_idx[c.as_str()]).collect();

    let mut changes: Vec<(i64, SortKey)> = Vec::new();

    if so.group.is_empty() {
        // Ungrouped table: load seed map once.
        let seed_cols = unique_ordered(&[&so.sort, &id_cols]);
        let seed_sql = format!(
            "SELECT {} FROM {} ORDER BY {}",
            seed_cols.join(", "),
            t.name,
            so.sort.join(", ")
        );
        let seed_col_idx: HashMap<&str, usize> = seed_cols
            .iter()
            .enumerate()
            .map(|(i, c)| (c.as_str(), i))
            .collect();
        let s_sort_idxs: Vec<usize> = so.sort.iter().map(|c| seed_col_idx[c.as_str()]).collect();
        let s_id_idxs: Vec<usize> = id_cols.iter().map(|c| seed_col_idx[c.as_str()]).collect();

        let mut by_id: HashMap<String, VecDeque<SortKey>> = HashMap::new();
        {
            let mut stmt = seed.prepare(&seed_sql).map_err(|e| e.to_string())?;
            let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
            while let Some(r) = rows.next().map_err(|e| e.to_string())? {
                let mut vals = Vec::with_capacity(seed_cols.len());
                for i in 0..seed_cols.len() {
                    vals.push(r.get::<_, SqlValue>(i).map_err(|e| e.to_string())?);
                }
                let id_vals: Vec<SqlValue> = s_id_idxs.iter().map(|&i| vals[i].clone()).collect();
                let id = id_of(&id_vals);
                let mut key = Vec::with_capacity(s_sort_idxs.len());
                for &i in &s_sort_idxs {
                    key.push(sql_to_f64(&vals[i])?);
                }
                by_id.entry(id).or_default().push_back(key);
            }
        }

        let build_sql = format!(
            "SELECT rowid AS _rid, {} FROM {} ORDER BY {}",
            need.join(", "),
            t.name,
            order_by
        );
        let mut build_rows = Vec::new();
        {
            let mut stmt = db.prepare(&build_sql).map_err(|e| e.to_string())?;
            let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
            while let Some(r) = rows.next().map_err(|e| e.to_string())? {
                let rid: i64 = r.get(0).map_err(|e| e.to_string())?;
                let mut vals = Vec::with_capacity(need.len());
                for i in 0..need.len() {
                    vals.push(r.get::<_, SqlValue>(i + 1).map_err(|e| e.to_string())?);
                }
                let id_vals: Vec<SqlValue> = id_idxs.iter().map(|&i| vals[i].clone()).collect();
                let mut key = Vec::with_capacity(sort_idxs.len());
                for &i in &sort_idxs {
                    key.push(sql_to_f64(&vals[i])?);
                }
                build_rows.push(BuildRow {
                    rid,
                    key,
                    id: id_of(&id_vals),
                });
            }
        }

        if !build_rows.is_empty() {
            let seed_keys: Vec<Option<SortKey>> = build_rows
                .iter()
                .map(|r| by_id.get_mut(&r.id).and_then(|q| q.pop_front()))
                .collect();
            if let Some(placed) = place_group(&seed_keys) {
                for (r, p) in build_rows.iter().zip(placed.into_iter()) {
                    if cmp_sort_keys(&r.key, &p) != Ordering::Equal {
                        changes.push((r.rid, p));
                    }
                }
            }
        }
    } else {
        // Grouped table: stream seed beside build in one pass (low memory!).
        let seed_sql = format!(
            "SELECT {} FROM {} ORDER BY {}",
            need.join(", "),
            t.name,
            order_by
        );
        let mut seed_stmt = seed.prepare(&seed_sql).map_err(|e| e.to_string())?;
        let mut seed_rows = seed_stmt.query([]).map_err(|e| e.to_string())?;

        // Pull next seed row helper
        let read_seed_row =
            |rows: &mut rusqlite::Rows<'_>| -> Result<Option<(Vec<SqlValue>, SortKey, String)>, String> {
                let Some(r) = rows.next().map_err(|e| e.to_string())? else {
                    return Ok(None);
                };
                let mut vals = Vec::with_capacity(need.len());
                for i in 0..need.len() {
                    vals.push(r.get::<_, SqlValue>(i).map_err(|e| e.to_string())?);
                }
                let gv: Vec<SqlValue> = group_idxs.iter().map(|&i| vals[i].clone()).collect();
                let id_vals: Vec<SqlValue> = id_idxs.iter().map(|&i| vals[i].clone()).collect();
                let mut key = Vec::with_capacity(sort_idxs.len());
                for &i in &sort_idxs {
                    key.push(sql_to_f64(&vals[i])?);
                }
                Ok(Some((gv, key, id_of(&id_vals))))
            };

        let mut cur_seed = read_seed_row(&mut seed_rows)?;

        let mut flush = |wanted: &[SqlValue], rows: &mut Vec<BuildRow>| -> Result<(), String> {
            if rows.is_empty() {
                return Ok(());
            }
            let mut by_id: HashMap<String, VecDeque<SortKey>> = HashMap::new();
            let has_nulls = wanted.iter().any(|v| matches!(v, SqlValue::Null));
            while let Some((ref sgv, _, _)) = cur_seed {
                let c = compare_groups(sgv, wanted);
                if c == Ordering::Greater {
                    break;
                }
                let (_, skey, sid) = cur_seed.take().unwrap();
                if c == Ordering::Equal && !has_nulls {
                    by_id.entry(sid).or_default().push_back(skey);
                }
                cur_seed = read_seed_row(&mut seed_rows)?;
            }

            let seed_keys: Vec<Option<SortKey>> = rows
                .iter()
                .map(|r| by_id.get_mut(&r.id).and_then(|q| q.pop_front()))
                .collect();
            if let Some(placed) = place_group(&seed_keys) {
                for (r, p) in rows.iter().zip(placed.into_iter()) {
                    if cmp_sort_keys(&r.key, &p) != Ordering::Equal {
                        changes.push((r.rid, p));
                    }
                }
            }
            rows.clear();
            Ok(())
        };

        let build_sql = format!(
            "SELECT rowid AS _rid, {} FROM {} ORDER BY {}",
            need.join(", "),
            t.name,
            order_by
        );
        let mut build_stmt = db.prepare(&build_sql).map_err(|e| e.to_string())?;
        let mut build_iter = build_stmt.query([]).map_err(|e| e.to_string())?;

        let mut group_rows: Vec<BuildRow> = Vec::new();
        let mut cur_group: Option<Vec<SqlValue>> = None;

        while let Some(r) = build_iter.next().map_err(|e| e.to_string())? {
            let rid: i64 = r.get(0).map_err(|e| e.to_string())?;
            let mut vals = Vec::with_capacity(need.len());
            for i in 0..need.len() {
                vals.push(r.get::<_, SqlValue>(i + 1).map_err(|e| e.to_string())?);
            }
            let gv: Vec<SqlValue> = group_idxs.iter().map(|&i| vals[i].clone()).collect();
            if let Some(ref prev_gv) = cur_group {
                if compare_groups(&gv, prev_gv) != Ordering::Equal {
                    flush(prev_gv, &mut group_rows)?;
                }
            }
            cur_group = Some(gv);
            let id_vals: Vec<SqlValue> = id_idxs.iter().map(|&i| vals[i].clone()).collect();
            let mut key = Vec::with_capacity(sort_idxs.len());
            for &i in &sort_idxs {
                key.push(sql_to_f64(&vals[i])?);
            }
            group_rows.push(BuildRow {
                rid,
                key,
                id: id_of(&id_vals),
            });
        }
        if let Some(ref last_gv) = cur_group {
            flush(last_gv, &mut group_rows)?;
        }
    }

    let changed = changes.len();
    apply_keys(db, t, &changes)?;
    Ok(TableResult {
        changed,
        seeded: true,
    })
}

/// Read changed rows, compute new `row_hash`/`row_hash_n` in parallel with rayon, and bulk-update in one tx.
fn apply_keys(
    db: &mut Connection,
    t: &TableSpec,
    changes: &[(i64, SortKey)],
) -> Result<(), String> {
    if changes.is_empty() {
        return Ok(());
    }
    let so = t.stable_order.as_ref().expect("stableOrder set");
    let value_cols = t.value_columns();
    let sort_val_idxs: Vec<usize> = so
        .sort
        .iter()
        .map(|s| {
            value_cols
                .iter()
                .position(|c| c == s)
                .expect("sort col in value_cols")
        })
        .collect();
    let key_in_pk = so.sort.iter().any(|c| t.pk.contains(c));

    // Step 1: Read current row values for all changed rowids (in batches to bound memory).
    const CHUNK_SIZE: usize = 50_000;
    let read_sql = format!(
        "SELECT {} FROM {} WHERE rowid = ?",
        value_cols.join(", "),
        t.name
    );
    let park_sql = format!(
        "UPDATE {} SET {} = ? WHERE rowid = ?",
        t.name,
        so.sort.last().expect("sort non-empty")
    );
    let set_clauses: Vec<String> = so.sort.iter().map(|c| format!("{c} = ?")).collect();
    let write_sql = format!(
        "UPDATE {} SET {}, row_hash = ?, row_hash_n = ? WHERE rowid = ?",
        t.name,
        set_clauses.join(", ")
    );

    let tx = db.transaction().map_err(|e| e.to_string())?;

    if key_in_pk {
        let mut park_stmt = tx.prepare(&park_sql).map_err(|e| e.to_string())?;
        for (i, (rid, _)) in changes.iter().enumerate() {
            let parked = f64_to_sql_value(PARKED - (i as f64));
            park_stmt
                .execute(rusqlite::params![parked, rid])
                .map_err(|e| e.to_string())?;
        }
    }

    {
        let mut read_stmt = tx.prepare(&read_sql).map_err(|e| e.to_string())?;
        let mut write_stmt = tx.prepare(&write_sql).map_err(|e| e.to_string())?;

        for chunk in changes.chunks(CHUNK_SIZE) {
            let mut rows_data: Vec<(i64, Vec<SqlValue>, Vec<SqlValue>)> =
                Vec::with_capacity(chunk.len());

            for (rid, key) in chunk {
                let mut vals: Vec<SqlValue> = read_stmt
                    .query_row([rid], |r| {
                        let mut v = Vec::with_capacity(value_cols.len());
                        for i in 0..value_cols.len() {
                            v.push(r.get::<_, SqlValue>(i)?);
                        }
                        Ok(v)
                    })
                    .map_err(|e| e.to_string())?;

                let key_sql: Vec<SqlValue> = key.iter().map(|&k| f64_to_sql_value(k)).collect();
                for (&col_i, k_val) in sort_val_idxs.iter().zip(key_sql.iter()) {
                    vals[col_i] = k_val.clone();
                }
                rows_data.push((*rid, key_sql, vals));
            }

            // Compute row hashes in parallel with rayon.
            let hashed: Vec<(i64, Vec<SqlValue>, String, i64)> = rows_data
                .into_par_iter()
                .map(|(rid, key_sql, vals)| {
                    let hvals = apply_volatile_json(t, &value_cols, &vals);
                    let (h, hn) = row_hash(&hvals);
                    (rid, key_sql, h, hn)
                })
                .collect();

            for (rid, key_sql, h, hn) in hashed {
                let mut params: Vec<SqlValue> = Vec::with_capacity(key_sql.len() + 3);
                params.extend(key_sql);
                params.push(SqlValue::Text(h));
                params.push(SqlValue::Integer(hn));
                params.push(SqlValue::Integer(rid));
                write_stmt
                    .execute(rusqlite::params_from_iter(params.iter()))
                    .map_err(|e| e.to_string())?;
            }
        }
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

pub fn run(args: StableOrderArgs) -> Result<(), String> {
    if !args.seed.exists() {
        let report = StableOrderReport {
            results: HashMap::new(),
        };
        println!("{}", serde_json::to_string(&report).map_err(|e| e.to_string())?);
        return Ok(());
    }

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

    let mut db = Connection::open(&args.db)
        .map_err(|e| format!("failed opening db {}: {e}", args.db.display()))?;
    let seed = Connection::open_with_flags(
        &args.seed,
        OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX,
    )
    .map_err(|e| format!("failed opening seed {}: {e}", args.seed.display()))?;

    let mut results = HashMap::new();
    for t in &spec.tables {
        if t.stable_order.is_none() {
            continue;
        }
        if !only.is_empty() && !only.contains(&t.name) {
            continue;
        }
        let res = stabilise_table(&mut db, &seed, t)?;
        results.insert(t.name.clone(), res);
    }

    let report = StableOrderReport { results };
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
    fn lis_skips_nulls_and_finds_strictly_increasing() {
        let keys = vec![
            Some(vec![10.0]),
            None,
            Some(vec![2.0]),
            Some(vec![5.0]),
            Some(vec![3.0]),
            Some(vec![7.0]),
        ];
        assert_eq!(longest_increasing(&keys), vec![2, 4, 5]);
    }

    #[test]
    fn place_group_inserts_between_anchors_on_grid() {
        let keys = vec![None, Some(vec![10.0]), None, Some(vec![11.0]), None];
        let placed = place_group(&keys).unwrap();
        assert_eq!(placed[0], vec![9.0]);
        assert_eq!(placed[1], vec![10.0]);
        assert_eq!(placed[2], vec![10.5]);
        assert_eq!(placed[3], vec![11.0]);
        assert_eq!(placed[4], vec![12.0]);
    }

    #[test]
    fn place_group_handles_multi_column_prefix_change() {
        let keys = vec![Some(vec![0.0, 5.0]), None, Some(vec![1.0, 0.0])];
        let placed = place_group(&keys).unwrap();
        assert_eq!(placed[0], vec![0.0, 5.0]);
        assert_eq!(placed[1], vec![0.0, 6.0]);
        assert_eq!(placed[2], vec![1.0, 0.0]);
    }
}
