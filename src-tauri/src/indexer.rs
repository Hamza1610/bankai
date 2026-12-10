use crate::db::{current_time_ms, Database, IndexedSymbolRecord, SymbolEdgeRecord};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::Path;
use std::time::UNIX_EPOCH;
use uuid::Uuid;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IndexSummary {
    pub project_id: String,
    pub files_scanned: usize,
    pub files_updated: usize,
    pub total_symbols: i64,
    pub total_edges: i64,
    pub duration_ms: i64,
}

struct ExtractedSymbol {
    symbol_name: String,
    kind: &'static str,
    signature: String,
    start_line: i64,
    end_line: i64,
}

struct ExtractedEdge {
    target_symbol_name: String,
    edge_kind: &'static str,
    line_number: i64,
    enclosing_symbol_idx: Option<usize>,
}

fn detect_language(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_lowercase();
    // TODO: This is just a simple list of files extensions detected, a prper file extention detection will be implemented soon.
    match ext.as_str() {
        "rs" => Some("rust"),
        "ts" | "tsx" => Some("typescript"),
        "js" | "jsx" | "mjs" | "cjs" => Some("javascript"),
        "py" => Some("python"),
        "cpp" | "cc" | "cxx" | "hpp" | "hh" => Some("cpp"),
        "c" | "h" => Some("c"),
        "go" => Some("go"),
        _ => None,
    }
}

fn should_skip_index_dir(name: &str) -> bool {
    // TODO: This is just a simple list of files and folders to be ignored when indexing, a prper update for managing these will be implemented soon
    matches!(
        name,
        ".git" | "node_modules" | "target" | "dist" | "build" | ".next" | "__pycache__" | ".venv"
    )
}

fn sha256_hex(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.as_bytes());
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for b in digest {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

fn is_keyword(token: &str) -> bool {
    matches!(
        token,
        "if" | "for"
            | "while"
            | "switch"
            | "catch"
            | "return"
            | "sizeof"
            | "typeof"
            | "match"
            | "def"
            | "fn"
            | "func"
            | "function"
            | "class"
            | "struct"
            | "enum"
            | "new"
            | "delete"
            | "await"
            | "import"
            | "require"
            | "super"
            | "this"
            | "self"
            | "Ok"
            | "Err"
            | "Some"
            | "None"
            | "println"
            | "format"
            | "vec"
    )
}

fn find_closing_brace_line(lines: &[&str], start_idx: usize) -> i64 {
    let mut depth: i32 = 0;
    let mut saw_open = false;

    for (offset, line) in lines[start_idx..].iter().enumerate() {
        let mut in_single = false;
        let mut in_double = false;
        let mut prev_escape = false;

        for ch in line.chars() {
            if prev_escape {
                prev_escape = false;
                continue;
            }
            if ch == '\\' && (in_single || in_double) {
                prev_escape = true;
                continue;
            }
            if ch == '\'' && !in_double {
                in_single = !in_single;
                continue;
            }
            if ch == '"' && !in_single {
                in_double = !in_double;
                continue;
            }
            if in_single || in_double {
                continue;
            }
            if ch == '{' {
                depth += 1;
                saw_open = true;
            } else if ch == '}' {
                depth -= 1;
                if saw_open && depth <= 0 {
                    return (start_idx + offset + 1) as i64;
                }
            }
        }
        if !saw_open && offset > 3 {
            break;
        }
    }

    (start_idx + 1) as i64
}

fn extract_ident_before_paren(line: &str) -> Option<&str> {
    let paren_idx = line.find('(')?;
    let prefix = line[..paren_idx].trim_end();
    let ident_start = prefix
        .rfind(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .map(|i| i + 1)
        .unwrap_or(0);
    let ident = &prefix[ident_start..];
    if ident.is_empty() || is_keyword(ident) || !ident.chars().next()?.is_ascii_alphabetic() {
        return None;
    }
    Some(ident)
}

fn extract_name_after_keyword(trimmed: &str, keyword: &str) -> Option<String> {
    let after = trimmed.strip_prefix(keyword)?.trim_start();
    let end = after
        .find(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
        .unwrap_or(after.len());
    let name = &after[..end];
    if name.is_empty() {
        None
    } else {
        Some(name.to_string())
    }
}

fn extract_symbols_and_edges(
    language: &str,
    content: &str,
) -> (Vec<ExtractedSymbol>, Vec<ExtractedEdge>) {
    let lines: Vec<&str> = content.lines().collect();
    let mut symbols: Vec<ExtractedSymbol> = Vec::new();
    let mut edges: Vec<ExtractedEdge> = Vec::new();

    for (idx, raw_line) in lines.iter().enumerate() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("//")
            || trimmed.starts_with('#')
            || trimmed.starts_with("/*")
            || trimmed.starts_with('*')
        {
            continue;
        }

        let line_num = (idx + 1) as i64;
        let mut matched_symbol: Option<(String, &'static str)> = None;

        match language {
            "rust" => {
                let no_vis = trimmed
                    .strip_prefix("pub(crate) ")
                    .or_else(|| trimmed.strip_prefix("pub(super) "))
                    .or_else(|| trimmed.strip_prefix("pub "))
                    .unwrap_or(trimmed);
                let clean = no_vis.strip_prefix("async ").unwrap_or(no_vis);

                if let Some(name) = extract_name_after_keyword(clean, "fn ") {
                    matched_symbol = Some((name, "function"));
                } else if let Some(name) = extract_name_after_keyword(clean, "struct ") {
                    matched_symbol = Some((name, "struct"));
                } else if let Some(name) = extract_name_after_keyword(clean, "enum ") {
                    matched_symbol = Some((name, "enum"));
                } else if let Some(name) = extract_name_after_keyword(clean, "trait ") {
                    matched_symbol = Some((name, "interface"));
                } else if let Some(name) = extract_name_after_keyword(clean, "mod ") {
                    matched_symbol = Some((name, "module"));
                }
            }
            "typescript" | "javascript" => {
                let no_export = trimmed
                    .strip_prefix("export default ")
                    .or_else(|| trimmed.strip_prefix("export "))
                    .unwrap_or(trimmed);
                let clean = no_export.strip_prefix("async ").unwrap_or(no_export);

                if let Some(name) = extract_name_after_keyword(clean, "function ") {
                    matched_symbol = Some((name, "function"));
                } else if let Some(name) = extract_name_after_keyword(clean, "class ") {
                    matched_symbol = Some((name, "class"));
                } else if let Some(name) = extract_name_after_keyword(clean, "interface ") {
                    matched_symbol = Some((name, "interface"));
                } else if let Some(name) = extract_name_after_keyword(clean, "enum ") {
                    matched_symbol = Some((name, "enum"));
                } else if (clean.starts_with("const ") || clean.starts_with("let "))
                    && (clean.contains("=>") || clean.contains("function("))
                {
                    if let Some(name) = extract_name_after_keyword(
                        clean,
                        if clean.starts_with("const ") {
                            "const "
                        } else {
                            "let "
                        },
                    ) {
                        matched_symbol = Some((name, "function"));
                    }
                }
            }
            "python" => {
                let clean = trimmed.strip_prefix("async ").unwrap_or(trimmed);
                if let Some(name) = extract_name_after_keyword(clean, "def ") {
                    matched_symbol = Some((name, "function"));
                } else if let Some(name) = extract_name_after_keyword(clean, "class ") {
                    matched_symbol = Some((name, "class"));
                }
            }
            "go" => {
                if let Some(name) = extract_name_after_keyword(trimmed, "func ") {
                    matched_symbol = Some((name, "function"));
                } else if let Some(name) = extract_name_after_keyword(trimmed, "type ") {
                    let kind = if trimmed.contains("interface") {
                        "interface"
                    } else {
                        "struct"
                    };
                    matched_symbol = Some((name, kind));
                }
            }
            "c" | "cpp" => {
                if let Some(name) = extract_name_after_keyword(trimmed, "class ") {
                    if !trimmed.ends_with(';') {
                        matched_symbol = Some((name, "class"));
                    }
                } else if let Some(name) = extract_name_after_keyword(trimmed, "struct ") {
                    if !trimmed.ends_with(';') {
                        matched_symbol = Some((name, "struct"));
                    }
                } else if let Some(name) = extract_name_after_keyword(trimmed, "enum ") {
                    if !trimmed.ends_with(';') {
                        matched_symbol = Some((name, "enum"));
                    }
                } else if trimmed.contains('(')
                    && (trimmed.contains('{')
                        || lines
                            .get(idx + 1)
                            .map(|l| l.trim().starts_with('{'))
                            .unwrap_or(false))
                    && !trimmed.starts_with("if")
                    && !trimmed.starts_with("for")
                    && !trimmed.starts_with("while")
                    && !trimmed.ends_with(';')
                {
                    if let Some(ident) = extract_ident_before_paren(trimmed) {
                        // Must look like a declaration (type token before name or method)
                        let paren_idx = trimmed.find('(').unwrap();
                        let before = trimmed[..paren_idx].trim();
                        if before.contains(' ') || before.contains("::") {
                            matched_symbol = Some((ident.to_string(), "function"));
                        }
                    }
                }
            }
            _ => {}
        }

        if let Some((sym_name, kind)) = matched_symbol {
            let end_line = if language == "python" {
                let base_indent = raw_line.len() - raw_line.trim_start().len();
                let mut last = line_num;
                for (sub_offset, next_line) in lines[idx + 1..].iter().enumerate() {
                    let nt = next_line.trim();
                    if nt.is_empty() {
                        continue;
                    }
                    let indent = next_line.len() - next_line.trim_start().len();
                    if indent <= base_indent {
                        break;
                    }
                    last = (idx + 1 + sub_offset + 1) as i64;
                }
                last.max(line_num)
            } else {
                find_closing_brace_line(&lines, idx).max(line_num)
            };

            symbols.push(ExtractedSymbol {
                symbol_name: sym_name,
                kind,
                signature: trimmed.chars().take(160).collect(),
                start_line: line_num,
                end_line,
            });
            continue;
        }

        // Extract simple call-site edges on non-declaration lines
        let mut search_from = 0usize;
        while let Some(rel_paren) = trimmed[search_from..].find('(') {
            let abs_paren = search_from + rel_paren;
            let prefix = &trimmed[..abs_paren];
            let start = prefix
                .rfind(|c: char| !(c.is_ascii_alphanumeric() || c == '_'))
                .map(|i| i + 1)
                .unwrap_or(0);
            let callee = &prefix[start..];
            if !callee.is_empty()
                && !is_keyword(callee)
                && callee
                    .chars()
                    .next()
                    .map(|c| c.is_ascii_alphabetic() || c == '_')
                    .unwrap_or(false)
            {
                let enclosing = symbols
                    .iter()
                    .rposition(|s| line_num >= s.start_line && line_num <= s.end_line);
                edges.push(ExtractedEdge {
                    target_symbol_name: callee.to_string(),
                    edge_kind: "call",
                    line_number: line_num,
                    enclosing_symbol_idx: enclosing,
                });
            }
            search_from = abs_paren + 1;
            if search_from >= trimmed.len() {
                break;
            }
        }
    }

    (symbols, edges)
}

pub fn index_project_impl(
    db: &Database,
    project_id: &str,
    project_root: &str,
) -> Result<IndexSummary, String> {
    let start_ms = current_time_ms();
    let root = fs::canonicalize(project_root)
        .map_err(|e| format!("Cannot index missing workspace path: {e}"))?;

    let mut files_scanned = 0usize;
    let mut files_updated = 0usize;
    let mut seen_rel_paths: HashSet<String> = HashSet::new();

    let mut candidate_files: Vec<(String, &'static str, String, String, i64, i64)> = Vec::new();
    for entry in WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !(e.file_type().is_dir() && should_skip_index_dir(&name))
        })
        .flatten()
    {
        if !entry.file_type().is_file() {
            continue;
        }
        let Some(lang) = detect_language(entry.path()) else {
            continue;
        };
        let Ok(meta) = entry.metadata() else {
            continue;
        };
        if meta.len() > 1_000_000 {
            continue;
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };

        files_scanned += 1;
        let rel = entry
            .path()
            .strip_prefix(&root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();
        seen_rel_paths.insert(rel.clone());

        let modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as i64)
            .unwrap_or(0);
        let hash = sha256_hex(&content);
        let line_count = content.lines().count() as i64;
        candidate_files.push((rel, lang, hash, content, line_count, modified_ms));
    }

    let (total_symbols, total_edges, project_name) = db.with_conn(|conn| {
        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to start indexer transaction: {e}"))?;

        let existing_hashes: HashMap<String, (String, String)> = {
            let mut stmt = tx
                .prepare("SELECT id, relative_path, content_hash FROM indexed_files WHERE project_id = ?1")
                .map_err(|e| format!("Failed to prepare existing indexed_files query: {e}"))?;
            let rows = stmt
                .query_map(params![project_id], |row| {
                    Ok((row.get::<_, String>(1)?, (row.get::<_, String>(0)?, row.get::<_, String>(2)?)))
                })
                .map_err(|e| format!("Failed to query existing indexed_files: {e}"))?;
            let mut map = HashMap::new();
            for r in rows {
                let (rel, pair) = r.map_err(|e| format!("Failed reading indexed file hash: {e}"))?;
                map.insert(rel, pair);
            }
            map
        };

        // Prune deleted files from index
        for (rel, (file_id, _)) in &existing_hashes {
            if !seen_rel_paths.contains(rel) {
                tx.execute("DELETE FROM indexed_files WHERE id = ?1", params![file_id])
                    .map_err(|e| format!("Failed to prune deleted indexed file: {e}"))?;
            }
        }

        let now = current_time_ms();
        for (rel, lang, hash, content, line_count, modified_ms) in candidate_files {
            if let Some((old_id, old_hash)) = existing_hashes.get(&rel) {
                if old_hash == &hash {
                    continue;
                }
                tx.execute("DELETE FROM indexed_files WHERE id = ?1", params![old_id])
                    .map_err(|e| format!("Failed to delete stale indexed file: {e}"))?;
            }

            files_updated += 1;
            let file_id = Uuid::new_v4().to_string();
            tx.execute(
                "INSERT INTO indexed_files (
                    id, project_id, relative_path, language, line_count,
                    content_hash, last_modified_ms, indexed_at
                ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                params![file_id, project_id, rel, lang, line_count, hash, modified_ms, now],
            )
            .map_err(|e| format!("Failed to insert indexed_files row: {e}"))?;

            let (syms, edges) = extract_symbols_and_edges(lang, &content);
            let mut inserted_sym_ids = Vec::with_capacity(syms.len());

            for s in syms {
                let sym_id = Uuid::new_v4().to_string();
                tx.execute(
                    "INSERT INTO indexed_symbols (
                        id, project_id, file_id, symbol_name, kind, signature, start_line, end_line
                    ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        sym_id,
                        project_id,
                        file_id,
                        s.symbol_name,
                        s.kind,
                        s.signature,
                        s.start_line,
                        s.end_line
                    ],
                )
                .map_err(|e| format!("Failed to insert indexed_symbol: {e}"))?;
                inserted_sym_ids.push(sym_id);
            }

            for edge in edges {
                let edge_id = Uuid::new_v4().to_string();
                let source_sym_id = edge
                    .enclosing_symbol_idx
                    .and_then(|i| inserted_sym_ids.get(i))
                    .map(String::as_str);
                tx.execute(
                    "INSERT INTO symbol_edges (
                        id, project_id, source_file_id, source_symbol_id,
                        target_symbol_name, target_symbol_id, edge_kind, line_number
                    ) VALUES (?1, ?2, ?3, ?4, ?5, NULL, ?6, ?7)",
                    params![
                        edge_id,
                        project_id,
                        file_id,
                        source_sym_id,
                        edge.target_symbol_name,
                        edge.edge_kind,
                        edge.line_number
                    ],
                )
                .map_err(|e| format!("Failed to insert symbol_edge: {e}"))?;
            }
        }

        let total_symbols: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM indexed_symbols WHERE project_id = ?1",
                params![project_id],
                |row| row.get(0),
            )
            .map_err(|e| format!("Failed to count indexed symbols: {e}"))?;

        let total_edges: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM symbol_edges WHERE project_id = ?1",
                params![project_id],
                |row| row.get(0),
            )
            .map_err(|e| format!("Failed to count symbol edges: {e}"))?;

        tx.execute(
            "UPDATE projects SET ast_symbol_count = ?1 WHERE id = ?2",
            params![total_symbols, project_id],
        )
        .map_err(|e| format!("Failed to update project ast_symbol_count: {e}"))?;

        let proj_name: String = tx
            .query_row(
                "SELECT name FROM projects WHERE id = ?1",
                params![project_id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to read project name: {e}"))?
            .unwrap_or_else(|| "workspace".to_string());

        tx.commit()
            .map_err(|e| format!("Failed to commit indexer tx: {e}"))?;

        Ok((total_symbols, total_edges, proj_name))
    })?;

    if files_updated > 0 {
        db.record_activity(
            Some(project_id),
            "indexed",
            &format!("Indexed {project_name}"),
            Some(&format!("{total_symbols} AST symbols parsed")),
            "neutral",
        )?;
    }

    Ok(IndexSummary {
        project_id: project_id.to_string(),
        files_scanned,
        files_updated,
        total_symbols,
        total_edges,
        duration_ms: (current_time_ms() - start_ms).max(0),
    })
}

pub fn query_indexed_symbols_impl(
    db: &Database,
    project_id: &str,
    query: &str,
    limit: i64,
) -> Result<Vec<IndexedSymbolRecord>, String> {
    let pattern = format!("%{}%", query.trim());
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare(
                "SELECT s.id, s.project_id, s.file_id, f.relative_path,
                        s.symbol_name, s.kind, s.signature, s.start_line, s.end_line
                 FROM indexed_symbols s
                 JOIN indexed_files f ON f.id = s.file_id
                 WHERE s.project_id = ?1 AND s.symbol_name LIKE ?2
                 ORDER BY s.symbol_name ASC
                 LIMIT ?3",
            )
            .map_err(|e| format!("Failed to prepare symbol query: {e}"))?;

        let rows = stmt
            .query_map(params![project_id, pattern, limit.max(1)], |row| {
                Ok(IndexedSymbolRecord {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    file_id: row.get(2)?,
                    relative_path: row.get(3)?,
                    symbol_name: row.get(4)?,
                    kind: row.get(5)?,
                    signature: row.get(6)?,
                    start_line: row.get(7)?,
                    end_line: row.get(8)?,
                })
            })
            .map_err(|e| format!("Failed to query symbols: {e}"))?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| format!("Failed reading symbol row: {e}"))?);
        }
        Ok(out)
    })
}

pub fn get_symbol_references_impl(
    db: &Database,
    project_id: &str,
    symbol_name: &str,
) -> Result<Vec<SymbolEdgeRecord>, String> {
    db.with_conn(|conn| {
        let mut stmt = conn
            .prepare(
                "SELECT e.id, e.project_id, f.relative_path, e.target_symbol_name,
                        e.edge_kind, e.line_number
                 FROM symbol_edges e
                 JOIN indexed_files f ON f.id = e.source_file_id
                 WHERE e.project_id = ?1 AND e.target_symbol_name = ?2
                 ORDER BY f.relative_path ASC, e.line_number ASC",
            )
            .map_err(|e| format!("Failed to prepare symbol edges query: {e}"))?;

        let rows = stmt
            .query_map(params![project_id, symbol_name], |row| {
                Ok(SymbolEdgeRecord {
                    id: row.get(0)?,
                    project_id: row.get(1)?,
                    relative_path: row.get(2)?,
                    target_symbol_name: row.get(3)?,
                    edge_kind: row.get(4)?,
                    line_number: row.get(5)?,
                })
            })
            .map_err(|e| format!("Failed to query symbol edges: {e}"))?;

        let mut out = Vec::new();
        for r in rows {
            out.push(r.map_err(|e| format!("Failed reading symbol edge row: {e}"))?);
        }
        Ok(out)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::open_local_project_impl;
    use std::path::PathBuf;

    fn make_temp_repo() -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bankai_idx_{}", Uuid::new_v4()));
        fs::create_dir_all(dir.join("src")).expect("create src");
        fs::write(
            dir.join("src/validation.cpp"),
            r#"// Fee estimation for package relay
CAmount CalculatePackageFee(const Package& package) {
    if (package.empty()) return 0;
    CAmount total = 0;
    for (const auto& tx : package) {
        total += GetTransactionFee(tx);
    }
    return total;
}

void AcceptToMemoryPoolHelper(const Package& pkg) {
    CAmount fee = CalculatePackageFee(pkg);
}
"#,
        )
        .expect("write validation.cpp");
        fs::write(
            dir.join("src/helper.ts"),
            r#"export function computeFee(txCount: number): number {
  return txCount * 10;
}
"#,
        )
        .expect("write helper.ts");
        dir
    }

    #[test]
    fn indexes_symbols_and_call_edges_incrementally() {
        let dir = make_temp_repo();
        let db = Database::open_in_memory().expect("db");
        let proj = open_local_project_impl(&db, &dir.to_string_lossy()).expect("open");

        let first = index_project_impl(&db, &proj.id, &proj.local_path).expect("first index");
        assert_eq!(first.files_scanned, 2);
        assert_eq!(first.files_updated, 2);
        assert!(first.total_symbols >= 3);

        let syms = query_indexed_symbols_impl(&db, &proj.id, "CalculatePackageFee", 10)
            .expect("query symbol");
        assert_eq!(syms.len(), 1);
        assert_eq!(syms[0].start_line, 2);
        assert_eq!(syms[0].end_line, 9);

        let callers = get_symbol_references_impl(&db, &proj.id, "CalculatePackageFee")
            .expect("query callers");
        assert_eq!(callers.len(), 1);
        assert_eq!(callers[0].line_number, 12);

        // Second run with unchanged content skips re-parsing all files
        let second = index_project_impl(&db, &proj.id, &proj.local_path).expect("second index");
        assert_eq!(second.files_updated, 0);
        assert_eq!(second.total_symbols, first.total_symbols);

        let _ = fs::remove_dir_all(&dir);
    }
}
