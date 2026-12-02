use crate::db::{ContributionProfileRecord, Database, ProjectRecord};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::process::Command;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileTreeNode {
    pub name: String,
    pub relative_path: String,
    pub is_dir: bool,
    pub children: Vec<FileTreeNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchMatch {
    pub relative_path: String,
    pub line_number: usize,
    pub line_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatusEntry {
    pub status: String,
    pub relative_path: String,
}

pub fn normalize_display_path(path: &Path) -> String {
    let raw = path.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        if let Some(stripped) = raw.strip_prefix(r"\\?\") {
            return stripped.to_string();
        }
    }
    raw
}

pub fn parse_repo_name_and_provider(
    remote_url: Option<&str>,
    local_path: &Path,
) -> (String, Option<String>) {
    if let Some(url) = remote_url.map(str::trim).filter(|u| !u.is_empty()) {
        let provider = if url.contains("github.com") {
            Some("github".to_string())
        } else if url.contains("gitlab") {
            Some("gitlab".to_string())
        } else if url.contains("codeberg.org") || url.contains("forgejo") || url.contains("gitea") {
            Some("forgejo".to_string())
        } else {
            None
        };

        let cleaned = url.trim_end_matches('/').trim_end_matches(".git");
        // Handle git@host:owner/repo or https://host/owner/repo
        let path_part = if let Some(idx) = cleaned.find("://") {
            let after_scheme = &cleaned[idx + 3..];
            after_scheme.split_once('/').map(|(_, p)| p).unwrap_or(after_scheme)
        } else if let Some((_, p)) = cleaned.split_once(':') {
            p
        } else {
            cleaned
        };

        let segments: Vec<&str> = path_part.split('/').filter(|s| !s.is_empty()).collect();
        if segments.len() >= 2 {
            let owner = segments[segments.len() - 2];
            let repo = segments[segments.len() - 1];
            return (format!("{owner}/{repo}"), provider);
        }
    }

    let fallback = local_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("workspace")
        .to_string();
    (fallback, Some("local".to_string()))
}

pub fn resolve_safe_workspace_path(
    project_root: &str,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let rel = Path::new(relative_path);
    if relative_path.trim().is_empty() || rel.is_absolute() {
        return Err("Relative workspace file path is required".to_string());
    }

    for component in rel.components() {
        if matches!(component, Component::ParentDir | Component::RootDir | Component::Prefix(_)) {
            return Err("Path traversal outside workspace is not allowed".to_string());
        }
    }

    let canonical_root = fs::canonicalize(project_root)
        .map_err(|e| format!("Workspace directory does not exist: {e}"))?;
    let candidate = canonical_root.join(rel);

    if candidate.exists() {
        let canonical_target = fs::canonicalize(&candidate)
            .map_err(|e| format!("Failed to resolve target file path: {e}"))?;
        if !canonical_target.starts_with(&canonical_root) {
            return Err("Resolved file escapes workspace boundary".to_string());
        }
        return Ok(canonical_target);
    }

    Ok(candidate)
}

pub struct GitMetadata {
    pub is_git_repo: bool,
    pub active_branch: Option<String>,
    pub remote_url: Option<String>,
}

pub fn inspect_git_metadata(project_dir: &Path) -> GitMetadata {
    let inside = Command::new("git")
        .arg("-C")
        .arg(project_dir)
        .args(["rev-parse", "--is-inside-work-tree"])
        .output();

    let is_git_repo = matches!(inside, Ok(out) if out.status.success() && String::from_utf8_lossy(&out.stdout).trim() == "true");
    if !is_git_repo {
        return GitMetadata {
            is_git_repo: false,
            active_branch: None,
            remote_url: None,
        };
    }

    let branch = Command::new("git")
        .arg("-C")
        .arg(project_dir)
        .args(["rev-parse", "--abbrev-ref", "HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    let remote_url = Command::new("git")
        .arg("-C")
        .arg(project_dir)
        .args(["remote", "get-url", "origin"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty());

    GitMetadata {
        is_git_repo: true,
        active_branch: branch,
        remote_url,
    }
}

pub fn detect_and_store_profile(
    db: &Database,
    project_id: &str,
    project_dir: &Path,
) -> Result<ContributionProfileRecord, String> {
    let bankai_profile = project_dir.join(".bankai").join("profile.json");
    if bankai_profile.is_file() {
        if let Ok(raw) = fs::read_to_string(&bankai_profile) {
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(&raw) {
                let tier = json
                    .get("policyTier")
                    .and_then(|v| v.as_str())
                    .filter(|s| matches!(*s, "strict" | "standard" | "permissive"))
                    .unwrap_or("standard");
                let allow_commit = json
                    .get("allowAiCommitText")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let allow_pr = json
                    .get("allowAiPrText")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                return db.upsert_contribution_profile(
                    project_id,
                    tier,
                    allow_commit,
                    allow_pr,
                    Some(".bankai/profile.json"),
                    &raw,
                );
            }
        }
    }

    let candidate_files = [
        "CONTRIBUTING.md",
        ".github/CONTRIBUTING.md",
        "doc/contributing.md",
        "CONTRIBUTING.rst",
    ];

    for rel in candidate_files {
        let full = project_dir.join(rel);
        if full.is_file() {
            if let Ok(content) = fs::read_to_string(&full) {
                let lower = content.to_lowercase();
                let mentions_ai_ban = lower.contains("ai-generated")
                    || lower.contains("no ai")
                    || lower.contains("llm")
                    || lower.contains("generative ai")
                    || lower.contains("human authorship")
                    || lower.contains("bitcoin core");

                let tier = if mentions_ai_ban { "strict" } else { "standard" };
                let rules = serde_json::json!({
                    "detectedFrom": rel,
                    "strictHumanAuthorship": mentions_ai_ban,
                })
                .to_string();
                return db.upsert_contribution_profile(
                    project_id,
                    tier,
                    false,
                    false,
                    Some(rel),
                    &rules,
                );
            }
        }
    }

    db.upsert_contribution_profile(
        project_id,
        "standard",
        false,
        false,
        None,
        r#"{"strictHumanAuthorship":true}"#,
    )
}

pub fn open_local_project_impl(db: &Database, local_path: &str) -> Result<ProjectRecord, String> {
    let raw_path = Path::new(local_path.trim());
    if !raw_path.is_dir() {
        return Err(format!("Directory does not exist: {local_path}"));
    }

    let canonical = fs::canonicalize(raw_path)
        .map_err(|e| format!("Failed to resolve project path: {e}"))?;
    let display_path = normalize_display_path(&canonical);

    let git_meta = inspect_git_metadata(&canonical);
    let (name, provider) =
        parse_repo_name_and_provider(git_meta.remote_url.as_deref(), &canonical);

    let project = db.upsert_project(
        &name,
        &display_path,
        git_meta.remote_url.as_deref(),
        provider.as_deref(),
        git_meta.is_git_repo,
        git_meta.active_branch.as_deref(),
    )?;

    detect_and_store_profile(db, &project.id, &canonical)?;

    let subtitle = git_meta
        .active_branch
        .as_deref()
        .map(|b| format!("Branch: {b}"))
        .or_else(|| Some(display_path.clone()));

    db.record_activity(
        Some(&project.id),
        "project_opened",
        &format!("Opened {}", project.name),
        subtitle.as_deref(),
        "neutral",
    )?;

    Ok(project)
}

pub fn clone_repository_impl(
    db: &Database,
    remote_url: &str,
    destination_dir: &str,
    branch: Option<&str>,
) -> Result<ProjectRecord, String> {
    let url = remote_url.trim();
    if !(url.starts_with("https://")
        || url.starts_with("http://")
        || url.starts_with("ssh://")
        || url.starts_with("git@"))
    {
        return Err(
            "Repository URL must start with https://, http://, ssh://, or git@".to_string(),
        );
    }

    let dest = Path::new(destination_dir.trim());
    if dest.exists() {
        let has_entries = fs::read_dir(dest)
            .map(|mut d| d.next().is_some())
            .unwrap_or(true);
        if has_entries {
            return Err(format!(
                "Destination directory already exists and is not empty: {destination_dir}"
            ));
        }
    } else if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create destination parent directory: {e}"))?;
    }

    let mut cmd = Command::new("git");
    cmd.arg("clone");
    if let Some(b) = branch.map(str::trim).filter(|b| !b.is_empty()) {
        cmd.args(["--branch", b]);
    }
    cmd.arg(url).arg(dest);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to invoke git clone: {e}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git clone failed with a non-zero exit code".to_string()
        } else {
            stderr
        });
    }

    let canonical = fs::canonicalize(dest)
        .map_err(|e| format!("Cloned directory could not be resolved: {e}"))?;
    let display_path = normalize_display_path(&canonical);
    let git_meta = inspect_git_metadata(&canonical);
    let effective_remote = git_meta.remote_url.as_deref().or(Some(url));
    let (name, provider) = parse_repo_name_and_provider(effective_remote, &canonical);

    let project = db.upsert_project(
        &name,
        &display_path,
        effective_remote,
        provider.as_deref(),
        true,
        git_meta.active_branch.as_deref(),
    )?;

    detect_and_store_profile(db, &project.id, &canonical)?;

    let branch_subtitle = git_meta
        .active_branch
        .as_deref()
        .map(|b| format!("Branch: {b}"));

    db.record_activity(
        Some(&project.id),
        "project_cloned",
        &format!("Cloned {}", project.name),
        branch_subtitle.as_deref(),
        "success",
    )?;

    Ok(project)
}

fn should_skip_dir_name(name: &str) -> bool {
    matches!(
        name,
        ".git" | "node_modules" | "target" | "dist" | "build" | ".next" | "__pycache__" | ".venv"
    )
}

pub fn read_project_tree_impl(
    project_root: &str,
    max_depth: usize,
) -> Result<Vec<FileTreeNode>, String> {
    let root = fs::canonicalize(project_root)
        .map_err(|e| format!("Workspace directory not accessible: {e}"))?;
    build_tree_level(&root, &root, 0, max_depth.clamp(1, 8))
}

fn build_tree_level(
    root: &Path,
    dir: &Path,
    depth: usize,
    max_depth: usize,
) -> Result<Vec<FileTreeNode>, String> {
    if depth >= max_depth {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(dir)
        .map_err(|e| format!("Failed to read directory {}: {e}", dir.display()))?;

    let mut dirs = Vec::new();
    let mut files = Vec::new();

    for entry in entries.flatten() {
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if path.is_dir() && should_skip_dir_name(&name) {
            continue;
        }

        let rel = path
            .strip_prefix(root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_else(|_| name.clone());

        if path.is_dir() {
            let children = build_tree_level(root, &path, depth + 1, max_depth)?;
            dirs.push(FileTreeNode {
                name,
                relative_path: rel,
                is_dir: true,
                children,
            });
        } else if path.is_file() {
            files.push(FileTreeNode {
                name,
                relative_path: rel,
                is_dir: false,
                children: Vec::new(),
            });
        }
    }

    dirs.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    files.sort_by(|a, b| a.name.to_lowercase().cmp(&b.name.to_lowercase()));
    dirs.extend(files);
    Ok(dirs)
}

pub fn read_workspace_file_impl(project_root: &str, relative_path: &str) -> Result<String, String> {
    let target = resolve_safe_workspace_path(project_root, relative_path)?;
    fs::read_to_string(&target)
        .map_err(|e| format!("Failed to read file {relative_path}: {e}"))
}

pub fn write_workspace_file_impl(
    project_root: &str,
    relative_path: &str,
    content: &str,
) -> Result<(), String> {
    let target = resolve_safe_workspace_path(project_root, relative_path)?;
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed to create parent directory: {e}"))?;
    }
    fs::write(&target, content).map_err(|e| format!("Failed to write file {relative_path}: {e}"))
}

pub fn search_workspace_text_impl(
    project_root: &str,
    query: &str,
    max_results: usize,
) -> Result<Vec<SearchMatch>, String> {
    let needle = query.trim().to_lowercase();
    if needle.is_empty() {
        return Ok(Vec::new());
    }

    let root = fs::canonicalize(project_root)
        .map_err(|e| format!("Workspace directory not accessible: {e}"))?;
    let limit = max_results.clamp(1, 200);
    let mut matches = Vec::new();

    for entry in WalkDir::new(&root)
        .into_iter()
        .filter_entry(|e| {
            let name = e.file_name().to_string_lossy();
            !(e.file_type().is_dir() && should_skip_dir_name(&name))
        })
        .flatten()
    {
        if matches.len() >= limit {
            break;
        }
        if !entry.file_type().is_file() {
            continue;
        }
        if let Ok(meta) = entry.metadata() {
            if meta.len() > 1_000_000 {
                continue;
            }
        }
        let Ok(content) = fs::read_to_string(entry.path()) else {
            continue;
        };
        let rel = entry
            .path()
            .strip_prefix(&root)
            .map(|p| p.to_string_lossy().replace('\\', "/"))
            .unwrap_or_default();

        for (idx, line) in content.lines().enumerate() {
            if line.to_lowercase().contains(&needle) {
                matches.push(SearchMatch {
                    relative_path: rel.clone(),
                    line_number: idx + 1,
                    line_text: line.trim().chars().take(180).collect(),
                });
                if matches.len() >= limit {
                    break;
                }
            }
        }
    }

    Ok(matches)
}

pub fn git_workspace_status_impl(project_root: &str) -> Result<Vec<GitStatusEntry>, String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["status", "--porcelain"])
        .output()
        .map_err(|e| format!("Failed to execute git status: {e}"))?;

    if !output.status.success() {
        return Ok(Vec::new());
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let entries = stdout
        .lines()
        .filter(|l| l.len() >= 4)
        .map(|l| GitStatusEntry {
            status: l[..2].trim().to_string(),
            relative_path: l[3..].trim().to_string(),
        })
        .collect();
    Ok(entries)
}

pub fn git_file_diff_impl(project_root: &str, relative_path: &str) -> Result<String, String> {
    let _ = resolve_safe_workspace_path(project_root, relative_path)?;
    let output = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["diff", "--", relative_path])
        .output()
        .map_err(|e| format!("Failed to execute git diff: {e}"))?;

    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn make_temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("bankai_{label}_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

    #[test]
    fn parses_github_gitlab_forgejo_ssh_and_https_urls() {
        let p = Path::new("/tmp/repo");
        assert_eq!(
            parse_repo_name_and_provider(Some("https://github.com/bitcoin/bitcoin.git"), p),
            ("bitcoin/bitcoin".into(), Some("github".into()))
        );
        assert_eq!(
            parse_repo_name_and_provider(Some("git@codeberg.org:forgejo/forgejo.git"), p),
            ("forgejo/forgejo".into(), Some("forgejo".into()))
        );
        assert_eq!(
            parse_repo_name_and_provider(Some("https://gitlab.com/group/sub/bankai"), p),
            ("sub/bankai".into(), Some("gitlab".into()))
        );
        assert_eq!(
            parse_repo_name_and_provider(None, Path::new("/tmp/my-local-folder")),
            ("my-local-folder".into(), Some("local".into()))
        );
    }

    #[test]
    fn blocks_path_traversal_outside_workspace() {
        let dir = make_temp_dir("traversal");
        let root = dir.to_string_lossy().to_string();

        assert!(resolve_safe_workspace_path(&root, "../../etc/passwd").is_err());
        assert!(resolve_safe_workspace_path(&root, "/etc/passwd").is_err());
        assert!(resolve_safe_workspace_path(&root, "").is_err());

        write_workspace_file_impl(&root, "src/main.rs", "fn main() {}").expect("write file");
        let content = read_workspace_file_impl(&root, "src/main.rs").expect("read file");
        assert_eq!(content, "fn main() {}");

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn opens_local_project_detects_strict_policy_and_logs_activity() {
        let dir = make_temp_dir("strict_repo");
        fs::write(
            dir.join("CONTRIBUTING.md"),
            "Pull requests with AI-generated descriptions are rejected. Human authorship is required.",
        )
        .expect("write contributing");
        fs::create_dir_all(dir.join("src")).expect("src dir");
        fs::write(dir.join("src/validation.cpp"), "int CalculatePackageFee() { return 0; }")
            .expect("write cpp");

        let db = Database::open_in_memory().expect("db");
        let project =
            open_local_project_impl(&db, &dir.to_string_lossy()).expect("open project");
        assert!(project.is_active);
        assert!(!project.is_git_repo);

        let profile = db
            .get_contribution_profile(&project.id)
            .expect("profile query")
            .expect("profile exists");
        assert_eq!(profile.policy_tier, "strict");

        let activities = db.list_recent_activities(10).expect("activities");
        assert_eq!(activities.len(), 1);
        assert_eq!(activities[0].event_type, "project_opened");

        let tree = read_project_tree_impl(&project.local_path, 4).expect("tree");
        assert!(tree.iter().any(|n| n.name == "src" && n.is_dir));

        let hits = search_workspace_text_impl(&project.local_path, "CalculatePackageFee", 10)
            .expect("search");
        assert_eq!(hits.len(), 1);
        assert_eq!(hits[0].relative_path, "src/validation.cpp");
        assert_eq!(hits[0].line_number, 1);

        let _ = fs::remove_dir_all(&dir);
    }
}
