use aho_corasick::{AhoCorasick, AhoCorasickBuilder};
use clap::Args;
use ignore::WalkBuilder;
use memchr::memchr_iter;
use rayon::prelude::*;
use regex::Regex;
use serde::Serialize;
use std::fs;
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::OnceLock;

#[derive(Args)]
pub struct PlacesArgs {
    /// Repository root directory (for resolving relative paths).
    #[arg(long, default_value = ".")]
    pub root: PathBuf,

    /// Directories to walk recursively for text files (ignored if --files-from is provided).
    #[arg(long = "dir")]
    pub dirs: Vec<PathBuf>,

    /// Explicit file paths (relative to --root or absolute) to scan.
    #[arg(long = "file")]
    pub files: Vec<PathBuf>,

    /// Read NUL-separated or newline-separated file list from a file (use "-" for stdin).
    #[arg(long)]
    pub files_from: Option<PathBuf>,

    /// Treat --files-from input as NUL-separated (e.g. `git ls-files -z`).
    #[arg(long, default_value_t = false)]
    pub nul_delimited: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LocalPlaceHit {
    pub what: String,
    pub at: usize,
    pub line: usize,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FilePlaceFindings {
    pub file: String,
    pub problems: Vec<String>,
    pub hits: Vec<LocalPlaceHit>,
}

#[derive(Debug, Serialize)]
pub struct PlacesReport {
    pub files_scanned: usize,
    pub files_with_problems: usize,
    pub problem_count: usize,
    pub findings: Vec<FilePlaceFindings>,
}

struct Matchers {
    prefilter_words: AhoCorasick,
    drive_word: Regex,
    letter_drive: Regex,
    drive_audit: Regex,
    user_folder: Regex,
    local_folder: Regex,
    not_ours: Regex,
}

fn matchers() -> &'static Matchers {
    static MATCHERS: OnceLock<Matchers> = OnceLock::new();
    MATCHERS.get_or_init(|| Matchers {
        prefilter_words: AhoCorasickBuilder::new()
            .ascii_case_insensitive(true)
            .build([
                "drive",
                "disk",
                "staging review",
                "users/",
                "onedrive",
                "my drive",
                "civgraph-",
            ])
            .expect("valid prefilter patterns"),
        // 1. (?<![A-Za-z0-9%])[A-Za-z]:\s*drive\b (case-insensitive)
        drive_word: Regex::new(r"(?i-u)[A-Za-z]:\s*drive\b").expect("valid regex"),
        // 2. (?<![A-Za-z0-9])(?:[A-Z] |[A-Za-z]-)drive\b (case-sensitive)
        letter_drive: Regex::new(r"(?-u)(?:[A-Z] |[A-Za-z]-)drive\b").expect("valid regex"),
        // 3. \b(?:drive audit|staging review|(?:local|external|hard|usb) (?:drive|disk))s?\b (case-insensitive)
        drive_audit: Regex::new(
            r"(?i-u)\b(?:drive audit|staging review|(?:local|external|hard|usb) (?:drive|disk))s?\b",
        )
        .expect("valid regex"),
        // 4. (?<![\w./:-])/(?:[a-z]/)?Users/\w (case-sensitive)
        user_folder: Regex::new(r"(?-u)/(?:[a-z]/)?Users/[A-Za-z0-9_]").expect("valid regex"),
        // 5. \bOneDrive\b|\bMy Drive\b|\bcivgraph-(?:intake|sources|work)\b (case-sensitive)
        local_folder: Regex::new(r"(?-u)\bOneDrive\b|\bMy Drive\b|\bcivgraph-(?:intake|sources|work)\b")
            .expect("valid regex"),
        // NOT_OURS: /^.:\\{1,2}Program Files/
        not_ours: Regex::new(r"^[^\n]:\\{1,2}Program Files").expect("valid regex"),
    })
}

fn is_text_path(path: &Path) -> bool {
    let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
        return false;
    };
    matches!(
        ext,
        "json" | "jsonl" | "ndjson" | "geojson" | "csv" | "tsv" | "txt" | "md" | "html" | "xml" | "svg"
    )
}

pub fn is_json_path(path: &str) -> bool {
    path.ends_with(".json")
        || path.ends_with(".jsonl")
        || path.ends_with(".ndjson")
        || path.ends_with(".geojson")
}

fn is_not_ours(text: &str, byte_start: usize) -> bool {
    let tail = &text[byte_start..];
    // Take up to 40 chars (matches JS text.slice(m.index, m.index + 40)).
    let slice: String = tail.chars().take(40).collect();
    matchers().not_ours.is_match(&slice)
}

fn utf16_offset(text: &str, byte_pos: usize) -> usize {
    if text[..byte_pos].is_ascii() {
        byte_pos
    } else {
        text[..byte_pos].encode_utf16().count()
    }
}

fn line_number(bytes: &[u8], byte_pos: usize) -> usize {
    memchr_iter(b'\n', &bytes[..byte_pos]).count() + 1
}

fn has_drive_path_candidate(bytes: &[u8], is_json: bool) -> bool {
    for colon in memchr_iter(b':', bytes) {
        if colon < 1 {
            continue;
        }
        let start = colon - 1;
        if !bytes[start].is_ascii_alphabetic() {
            continue;
        }
        if start > 0 && matches!(bytes[start - 1], b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'%') {
            continue;
        }
        let next1 = bytes.get(colon + 1);
        let next2 = bytes.get(colon + 2);
        let matched = if is_json {
            (next1 == Some(&b'\\') && next2 == Some(&b'\\'))
                || (next1 == Some(&b'/') && next2 != Some(&b'/'))
        } else {
            next1 == Some(&b'\\') || (next1 == Some(&b'/') && next2 != Some(&b'/'))
        };
        if matched {
            return true;
        }
    }
    false
}

/// Fast raw-byte prefilter: returns false only when `local_places_in` is guaranteed to return empty.
pub fn may_contain_local_place(bytes: &[u8], is_json: bool) -> bool {
    matchers().prefilter_words.is_match(bytes) || has_drive_path_candidate(bytes, is_json)
}

/// Exact Rust port of `localPlacesIn(text, { json })` from `scripts/lib/local-places.mjs`.
pub fn local_places_in(text: &str, is_json: bool) -> Vec<LocalPlaceHit> {
    let m = matchers();
    let bytes = text.as_bytes();
    let mut out = Vec::new();

    // Only run the 5 word/path regexes when at least one keyword is present (skips 99% of files!).
    if m.prefilter_words.is_match(bytes) {
        // Pattern 1: (?<![A-Za-z0-9%])[A-Za-z]:\s*drive\b (gi)
        for mat in m.drive_word.find_iter(text) {
            let s = mat.start();
            if s > 0 && matches!(bytes[s - 1], b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'%') {
                continue;
            }
            if is_not_ours(text, s) {
                continue;
            }
            out.push(LocalPlaceHit {
                what: "a drive".to_string(),
                at: utf16_offset(text, s),
                line: line_number(bytes, s),
                text: mat.as_str().to_string(),
            });
        }

        // Pattern 2: (?<![A-Za-z0-9])(?:[A-Z] |[A-Za-z]-)drive\b (g)
        for mat in m.letter_drive.find_iter(text) {
            let s = mat.start();
            if s > 0 && matches!(bytes[s - 1], b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9') {
                continue;
            }
            if is_not_ours(text, s) {
                continue;
            }
            out.push(LocalPlaceHit {
                what: "a drive".to_string(),
                at: utf16_offset(text, s),
                line: line_number(bytes, s),
                text: mat.as_str().to_string(),
            });
        }

        // Pattern 3: \b(?:drive audit|staging review|(?:local|external|hard|usb) (?:drive|disk))s?\b (gi)
        for mat in m.drive_audit.find_iter(text) {
            let s = mat.start();
            if is_not_ours(text, s) {
                continue;
            }
            out.push(LocalPlaceHit {
                what: "a drive or its audit".to_string(),
                at: utf16_offset(text, s),
                line: line_number(bytes, s),
                text: mat.as_str().to_string(),
            });
        }

        // Pattern 4: (?<![\w./:-])/(?:[a-z]/)?Users/\w (g)
        for mat in m.user_folder.find_iter(text) {
            let s = mat.start();
            if s > 0
                && matches!(
                    bytes[s - 1],
                    b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'_' | b'.' | b'/' | b':' | b'-'
                )
            {
                continue;
            }
            if is_not_ours(text, s) {
                continue;
            }
            out.push(LocalPlaceHit {
                what: "a user folder".to_string(),
                at: utf16_offset(text, s),
                line: line_number(bytes, s),
                text: mat.as_str().to_string(),
            });
        }

        // Pattern 5: \bOneDrive\b|\bMy Drive\b|\bcivgraph-(?:intake|sources|work)\b (g)
        for mat in m.local_folder.find_iter(text) {
            let s = mat.start();
            if is_not_ours(text, s) {
                continue;
            }
            out.push(LocalPlaceHit {
                what: "a local folder".to_string(),
                at: utf16_offset(text, s),
                line: line_number(bytes, s),
                text: mat.as_str().to_string(),
            });
        }
    }

    // Pattern 6: IN_JSON / IN_TEXT: (?<![A-Za-z0-9%])[A-Za-z]:(?:\\|/(?!/)) (or \\\\ in JSON)
    let mut next_allowed = 0usize;
    for colon in memchr_iter(b':', bytes) {
        if colon < 1 {
            continue;
        }
        let start = colon - 1;
        if start < next_allowed {
            continue;
        }
        if !bytes[start].is_ascii_alphabetic() {
            continue;
        }
        if start > 0 && matches!(bytes[start - 1], b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'%') {
            continue;
        }
        let end = if is_json {
            if bytes.get(colon + 1) == Some(&b'\\') && bytes.get(colon + 2) == Some(&b'\\') {
                colon + 3
            } else if bytes.get(colon + 1) == Some(&b'/') && bytes.get(colon + 2) != Some(&b'/') {
                colon + 2
            } else {
                continue;
            }
        } else if bytes.get(colon + 1) == Some(&b'\\') {
            colon + 2
        } else if bytes.get(colon + 1) == Some(&b'/') && bytes.get(colon + 2) != Some(&b'/') {
            colon + 2
        } else {
            continue;
        };

        next_allowed = end;
        if is_not_ours(text, start) {
            continue;
        }
        out.push(LocalPlaceHit {
            what: "a drive path".to_string(),
            at: utf16_offset(text, start),
            line: line_number(bytes, start),
            text: text[start..end].to_string(),
        });
    }

    out
}

pub fn place_problems(display_path: &str, text: &str) -> FilePlaceFindings {
    let hits = local_places_in(text, is_json_path(display_path));
    let problems = hits
        .iter()
        .map(|h| format!("{}:{}: names {} (\"{}\")", display_path, h.line, h.what, h.text))
        .collect();
    FilePlaceFindings {
        file: display_path.to_string(),
        problems,
        hits,
    }
}

fn normalize_display_path(root: &Path, path: &Path) -> String {
    let rel = path.strip_prefix(root).unwrap_or(path);
    rel.to_string_lossy().replace('\\', "/")
}

fn collect_targets(args: &PlacesArgs) -> Result<Vec<(String, PathBuf)>, String> {
    let mut targets: Vec<(String, PathBuf)> = Vec::new();

    if let Some(ref list_path) = args.files_from {
        let raw = if list_path.as_os_str() == "-" {
            let mut buf = String::new();
            io::stdin()
                .read_to_string(&mut buf)
                .map_err(|e| format!("failed reading stdin: {e}"))?;
            buf
        } else {
            fs::read_to_string(list_path)
                .map_err(|e| format!("failed reading {}: {e}", list_path.display()))?
        };
        let mut push_entry = |entry: &str| {
            let trimmed = entry.trim();
            if trimmed.is_empty() {
                return;
            }
            let p = PathBuf::from(trimmed);
            let full = if p.is_absolute() {
                p.clone()
            } else {
                args.root.join(&p)
            };
            if is_text_path(&full) {
                let disp = if p.is_absolute() {
                    normalize_display_path(&args.root, &full)
                } else {
                    trimmed.replace('\\', "/")
                };
                targets.push((disp, full));
            }
        };
        if args.nul_delimited {
            for entry in raw.split('\0') {
                push_entry(entry);
            }
        } else {
            for entry in raw.lines() {
                push_entry(entry);
            }
        }
    }

    for f in &args.files {
        let full = if f.is_absolute() {
            f.clone()
        } else {
            args.root.join(f)
        };
        let disp = if f.is_absolute() {
            normalize_display_path(&args.root, &full)
        } else {
            f.to_string_lossy().replace('\\', "/")
        };
        targets.push((disp, full));
    }

    for dir in &args.dirs {
        let full_dir = if dir.is_absolute() {
            dir.clone()
        } else {
            args.root.join(dir)
        };
        if !full_dir.exists() {
            continue;
        }
        let walker = WalkBuilder::new(&full_dir)
            .standard_filters(false)
            .follow_links(false)
            .build();
        for entry in walker.flatten() {
            if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
                let p = entry.into_path();
                if is_text_path(&p) {
                    let disp = normalize_display_path(&args.root, &p);
                    targets.push((disp, p));
                }
            }
        }
    }

    Ok(targets)
}

pub fn run(args: PlacesArgs) -> Result<(), String> {
    let targets = collect_targets(&args)?;
    let files_scanned = AtomicUsize::new(0);

    let findings: Vec<FilePlaceFindings> = targets
        .par_iter()
        .filter_map(|(disp, full)| {
            let bytes = match fs::read(full) {
                Ok(b) => b,
                Err(e) if e.kind() == io::ErrorKind::NotFound => return None,
                Err(_) => return None,
            };
            files_scanned.fetch_add(1, Ordering::Relaxed);
            if !may_contain_local_place(&bytes, is_json_path(disp)) {
                return None;
            }
            let text = std::str::from_utf8(&bytes).ok()?;
            let res = place_problems(disp, text);
            if res.problems.is_empty() {
                None
            } else {
                Some(res)
            }
        })
        .collect();

    let problem_count: usize = findings.iter().map(|f| f.problems.len()).sum();
    let report = PlacesReport {
        files_scanned: files_scanned.load(Ordering::Relaxed),
        files_with_problems: findings.len(),
        problem_count,
        findings,
    };

    let json = serde_json::to_string(&report).map_err(|e| e.to_string())?;
    println!("{json}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_drive_paths_json_and_text() {
        let hits_txt = local_places_in("see C:\\Users\\foo and H:/bar and https://x.com", false);
        assert_eq!(hits_txt.len(), 2);
        assert_eq!(hits_txt[0].what, "a drive path");
        assert_eq!(hits_txt[0].text, "C:\\");
        assert_eq!(hits_txt[1].text, "H:/");

        // In JSON, single backslash is escape sequence (e.g. a:\n), double backslash is path.
        let hits_json_esc = local_places_in("{\"a\":\"C:\\nfoo\"}", true);
        assert!(hits_json_esc.is_empty());

        let hits_json_path = local_places_in("{\"a\":\"C:\\\\Users\\\\foo\"}", true);
        assert_eq!(hits_json_path.len(), 1);
        assert_eq!(hits_json_path[0].text, "C:\\\\");
    }

    #[test]
    fn ignores_program_files_and_urls() {
        assert!(local_places_in("C:\\Program Files\\Tool", false).is_empty());
        assert!(local_places_in("{\"p\":\"C:\\\\Program Files\\\\Tool\"}", true).is_empty());
        assert!(local_places_in("https://example.com/Users/alice", false).is_empty());
        assert!(local_places_in("%s:/foo", false).is_empty());
    }

    #[test]
    fn matches_all_other_patterns() {
        let text = "H: drive\nH drive\ndrive audits\n /Users/alice\nOneDrive\ncivgraph-intake";
        let hits = local_places_in(text, false);
        let whats: Vec<&str> = hits.iter().map(|h| h.what.as_str()).collect();
        assert_eq!(
            whats,
            vec![
                "a drive",
                "a drive",
                "a drive or its audit",
                "a user folder",
                "a local folder",
                "a local folder",
            ]
        );
    }
}
