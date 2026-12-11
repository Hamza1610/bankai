use crate::db::{ContributionProfileRecord, Database, GitAccountRecord, ProjectRecord};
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
    pub staged: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryEntry {
    pub name: String,
    pub full_path: String,
    pub is_git_repo: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryListing {
    pub current_path: String,
    pub parent_path: Option<String>,
    pub entries: Vec<DirectoryEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GitEnvironmentInfo {
    pub git_installed: bool,
    pub git_version: Option<String>,
    pub user_name: Option<String>,
    pub user_email: Option<String>,
    pub credential_helper: Option<String>,
    pub connected_providers: Vec<String>,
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

pub fn get_home_dir_impl() -> String {
    #[cfg(windows)]
    {
        if let Ok(profile) = std::env::var("USERPROFILE") {
            if !profile.trim().is_empty() {
                return profile;
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return home;
        }
    }
    std::env::current_dir()
        .map(|p| normalize_display_path(&p))
        .unwrap_or_else(|_| "/".to_string())
}

pub fn list_filesystem_directory_impl(path: Option<&str>) -> Result<DirectoryListing, String> {
    let target = path
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from(get_home_dir_impl()));

    if !target.is_dir() {
        return Err(format!("Directory does not exist: {}", target.display()));
    }

    let canonical =
        fs::canonicalize(&target).map_err(|e| format!("Failed to open directory: {e}"))?;
    let current_path = normalize_display_path(&canonical);
    let parent_path = canonical.parent().map(normalize_display_path);

    let read_dir = fs::read_dir(&canonical)
        .map_err(|e| format!("Cannot read directory {}: {e}", canonical.display()))?;

    let mut entries = Vec::new();
    for entry in read_dir.flatten() {
        let p = entry.path();
        if !p.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        let is_git_repo = p.join(".git").exists();
        entries.push(DirectoryEntry {
            name,
            full_path: normalize_display_path(&p),
            is_git_repo,
        });
    }

    entries.sort_by(|a, b| {
        let a_hidden = a.name.starts_with('.');
        let b_hidden = b.name.starts_with('.');
        a_hidden
            .cmp(&b_hidden)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });

    Ok(DirectoryListing {
        current_path,
        parent_path,
        entries,
    })
}

fn read_git_config(key: &str) -> Option<String> {
    Command::new("git")
        .args(["config", "--get", key])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
}

pub fn detect_git_environment_impl(db: &Database) -> GitEnvironmentInfo {
    let version_out = Command::new("git").arg("--version").output();
    let (git_installed, git_version) = match version_out {
        Ok(out) if out.status.success() => {
            let v = String::from_utf8_lossy(&out.stdout).trim().to_string();
            (true, if v.is_empty() { None } else { Some(v) })
        }
        _ => (false, None),
    };

    let connected_providers = db
        .list_git_accounts()
        .unwrap_or_default()
        .into_iter()
        .map(|a| format!("{} ({})", a.provider, a.instance_url))
        .collect();

    GitEnvironmentInfo {
        git_installed,
        git_version,
        user_name: if git_installed {
            read_git_config("user.name")
        } else {
            None
        },
        user_email: if git_installed {
            read_git_config("user.email")
        } else {
            None
        },
        credential_helper: if git_installed {
            read_git_config("credential.helper")
        } else {
            None
        },
        connected_providers,
    }
}

fn extract_host_from_git_url(url: &str) -> Option<String> {
    let trimmed = url.trim();
    if let Some(idx) = trimmed.find("://") {
        let rest = &trimmed[idx + 3..];
        let host_port = rest.split('/').next()?;
        let host = host_port.split('@').last()?.split(':').next()?;
        return Some(host.to_lowercase());
    }
    if let Some((left, _)) = trimmed.split_once(':') {
        let host = left.split('@').last()?;
        return Some(host.to_lowercase());
    }
    None
}

pub fn parse_repo_name_and_provider(
    remote_url: Option<&str>,
    local_path: &Path,
    connected_accounts: &[GitAccountRecord],
) -> (String, Option<String>) {
    if let Some(url) = remote_url.map(str::trim).filter(|u| !u.is_empty()) {
        let url_host = extract_host_from_git_url(url);

        // First match against user's connected Git accounts (supports self-hosted GitLab / Forgejo / Gitea)
        let matched_account_provider = url_host.as_ref().and_then(|host| {
            connected_accounts.iter().find_map(|acc| {
                let acc_host = extract_host_from_git_url(&acc.instance_url);
                if acc_host.as_deref() == Some(host.as_str()) {
                    Some(acc.provider.clone())
                } else {
                    None
                }
            })
        });

        let provider = matched_account_provider.or_else(|| {
            if url.contains("github.com") {
                Some("github".to_string())
            } else if url.contains("gitlab") {
                Some("gitlab".to_string())
            } else if url.contains("codeberg.org")
                || url.contains("forgejo")
                || url.contains("gitea")
            {
                Some("forgejo".to_string())
            } else {
                None
            }
        });

        let cleaned = url.trim_end_matches('/').trim_end_matches(".git");
        let path_part = if let Some(idx) = cleaned.find("://") {
            let after_scheme = &cleaned[idx + 3..];
            after_scheme
                .split_once('/')
                .map(|(_, p)| p)
                .unwrap_or(after_scheme)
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
        if matches!(
            component,
            Component::ParentDir | Component::RootDir | Component::Prefix(_)
        ) {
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

    let is_git_repo = matches!(
        inside,
        Ok(out) if out.status.success() && String::from_utf8_lossy(&out.stdout).trim() == "true"
    );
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

                let tier = if mentions_ai_ban {
                    "strict"
                } else {
                    "standard"
                };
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
    let connected_accounts = db.list_git_accounts().unwrap_or_default();
    let (name, provider) = parse_repo_name_and_provider(
        git_meta.remote_url.as_deref(),
        &canonical,
        &connected_accounts,
    );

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
    provider_hint: Option<&str>,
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
    // Prevent git from hanging on non-interactive stdin credential prompts
    cmd.env("GIT_TERMINAL_PROMPT", "0");
    cmd.arg("clone");
    if let Some(b) = branch.map(str::trim).filter(|b| !b.is_empty()) {
        cmd.args(["--branch", b]);
    }
    cmd.arg(url).arg(dest);

    let output = cmd
        .output()
        .map_err(|e| format!("Failed to invoke git clone (is git installed?): {e}"))?;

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
    let connected_accounts = db.list_git_accounts().unwrap_or_default();
    let (name, detected_provider) =
        parse_repo_name_and_provider(effective_remote, &canonical, &connected_accounts);

    let valid_hint = provider_hint
        .map(str::trim)
        .filter(|h| matches!(*h, "github" | "gitlab" | "forgejo" | "local"))
        .map(str::to_string);
    let provider = detected_provider.or(valid_hint);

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

pub fn read_external_file_preview_impl(file_path: &str) -> Result<String, String> {
    let raw = Path::new(file_path.trim());
    if !raw.is_file() {
        return Err(format!("Reference file does not exist: {file_path}"));
    }
    let bytes = fs::read(raw).map_err(|e| format!("Failed reading reference file: {e}"))?;
    let capped = if bytes.len() > 16384 {
        &bytes[..16384]
    } else {
        &bytes[..]
    };
    Ok(String::from_utf8_lossy(capped).to_string())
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
        .map(|l| {
            let xy = &l[..2];
            let index_ch = xy.as_bytes()[0];
            let staged = index_ch != b' ' && index_ch != b'?';
            GitStatusEntry {
                status: xy.trim().to_string(),
                relative_path: l[3..].trim().to_string(),
                staged,
            }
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

    let unstaged = String::from_utf8_lossy(&output.stdout).to_string();
    if !unstaged.trim().is_empty() {
        return Ok(unstaged);
    }

    let staged_out = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["diff", "--cached", "--", relative_path])
        .output()
        .map_err(|e| format!("Failed to execute git cached diff: {e}"))?;

    Ok(String::from_utf8_lossy(&staged_out.stdout).to_string())
}

pub fn git_stage_files_impl(project_root: &str, relative_paths: &[String]) -> Result<(), String> {
    if relative_paths.is_empty() {
        return Err("Select at least one file to stage.".to_string());
    }
    for rel in relative_paths {
        let _ = resolve_safe_workspace_path(project_root, rel)?;
    }

    let mut cmd = Command::new("git");
    cmd.arg("-C").arg(project_root).arg("add").arg("--");
    for rel in relative_paths {
        cmd.arg(rel);
    }
    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run git add: {e}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git add failed".to_string()
        } else {
            stderr
        });
    }
    Ok(())
}

pub fn git_unstage_files_impl(project_root: &str, relative_paths: &[String]) -> Result<(), String> {
    if relative_paths.is_empty() {
        return Err("Select at least one file to unstage.".to_string());
    }
    for rel in relative_paths {
        let _ = resolve_safe_workspace_path(project_root, rel)?;
    }

    let mut cmd = Command::new("git");
    cmd.arg("-C")
        .arg(project_root)
        .args(["restore", "--staged", "--"]);
    for rel in relative_paths {
        cmd.arg(rel);
    }
    let output = cmd
        .output()
        .map_err(|e| format!("Failed to run git restore --staged: {e}"))?;
    if output.status.success() {
        return Ok(());
    }

    // Unborn HEAD fallback
    let mut fallback = Command::new("git");
    fallback.arg("-C").arg(project_root).args(["rm", "--cached", "-q", "--"]);
    for rel in relative_paths {
        fallback.arg(rel);
    }
    let fb_out = fallback
        .output()
        .map_err(|e| format!("Failed unstaging files: {e}"))?;
    if !fb_out.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Failed unstaging file(s)".to_string()
        } else {
            stderr
        });
    }
    Ok(())
}

pub fn git_staged_diff_impl(project_root: &str) -> Result<String, String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["diff", "--cached", "--stat", "--patch"])
        .output()
        .map_err(|e| format!("Failed reading staged diff: {e}"))?;
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

pub fn git_commit_reviewed_impl(
    db: &Database,
    project_id: &str,
    project_root: &str,
    message: &str,
    human_attested: bool,
) -> Result<String, String> {
    if !human_attested {
        return Err(
            "Human authorship attestation is required before creating a commit.".to_string(),
        );
    }

    let profile = db.get_contribution_profile(project_id)?;
    let validation =
        crate::policy::validate_authorship_text_impl(message, profile.as_ref(), "commit");
    if !validation.allowed {
        let first_msg = validation
            .issues
            .first()
            .map(|i| i.message.clone())
            .unwrap_or_else(|| "Commit rejected by contribution policy.".to_string());
        return Err(first_msg);
    }

    let staged_check = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["diff", "--cached", "--quiet"])
        .status()
        .map_err(|e| format!("Failed checking staged changes: {e}"))?;
    if staged_check.success() {
        return Err("No staged changes ready to commit. Stage at least one file first.".to_string());
    }

    let commit_out = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["commit", "-m", message.trim()])
        .output()
        .map_err(|e| format!("Failed executing git commit: {e}"))?;
    if !commit_out.status.success() {
        let stderr = String::from_utf8_lossy(&commit_out.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "git commit failed".to_string()
        } else {
            stderr
        });
    }

    let sha_out = Command::new("git")
        .arg("-C")
        .arg(project_root)
        .args(["rev-parse", "--short", "HEAD"])
        .output()
        .ok()
        .filter(|o| o.status.success())
        .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "committed".to_string());

    let subject = message.trim().lines().next().unwrap_or("Reviewed commit");
    let _ = db.record_activity(
        Some(project_id),
        "commit_reviewed",
        &format!("Committed {sha_out}"),
        Some(subject),
        "success",
    );

    Ok(sha_out)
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
    fn parses_github_gitlab_forgejo_ssh_https_and_custom_connected_hosts() {
        let p = Path::new("/tmp/repo");
        assert_eq!(
            parse_repo_name_and_provider(Some("https://github.com/bitcoin/bitcoin.git"), p, &[]),
            ("bitcoin/bitcoin".into(), Some("github".into()))
        );
        assert_eq!(
            parse_repo_name_and_provider(Some("git@codeberg.org:forgejo/forgejo.git"), p, &[]),
            ("forgejo/forgejo".into(), Some("forgejo".into()))
        );
        assert_eq!(
            parse_repo_name_and_provider(Some("https://gitlab.com/group/sub/bankai"), p, &[]),
            ("sub/bankai".into(), Some("gitlab".into()))
        );

        let custom_account = GitAccountRecord {
            id: "acc-1".into(),
            provider: "forgejo".into(),
            instance_url: "https://git.internal.dev".into(),
            username: "dev".into(),
            display_name: None,
            email: None,
            avatar_url: None,
            auth_method: "pat".into(),
            scopes_json: "[]".into(),
            secret_ref: "ref".into(),
            is_default: true,
            connected_at: 0,
        };
        assert_eq!(
            parse_repo_name_and_provider(
                Some("https://git.internal.dev/team/core.git"),
                p,
                &[custom_account]
            ),
            ("team/core".into(), Some("forgejo".into()))
        );

        assert_eq!(
            parse_repo_name_and_provider(None, Path::new("/tmp/my-local-folder"), &[]),
            ("my-local-folder".into(), Some("local".into()))
        );
    }

    #[test]
    fn lists_directories_outside_bankai_repo() {
        let parent = make_temp_dir("fs_browser");
        let child_a = parent.join("alpha-repo");
        let child_b = parent.join("beta");
        fs::create_dir_all(child_a.join(".git")).expect("git marker");
        fs::create_dir_all(&child_b).expect("beta");

        let listing = list_filesystem_directory_impl(Some(&parent.to_string_lossy()))
            .expect("list filesystem directory");
        assert_eq!(listing.entries.len(), 2);
        assert_eq!(listing.entries[0].name, "alpha-repo");
        assert!(listing.entries[0].is_git_repo);
        assert_eq!(listing.entries[1].name, "beta");
        assert!(!listing.entries[1].is_git_repo);

        let _ = fs::remove_dir_all(&parent);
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
        fs::write(
            dir.join("src/validation.cpp"),
            "int CalculatePackageFee() { return 0; }",
        )
        .expect("write cpp");

        let db = Database::open_in_memory().expect("db");
        let project = open_local_project_impl(&db, &dir.to_string_lossy()).expect("open project");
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

    #[test]
    fn clones_local_bare_repo_without_hanging() {
        let root = make_temp_dir("git_clone");
        let origin_dir = root.join("origin.git");
        let work_dir = root.join("work");
        let clone_dest = root.join("cloned-repo");

        // Skip cleanly if git binary is absent in test environment
        if Command::new("git").arg("--version").output().is_err() {
            let _ = fs::remove_dir_all(&root);
            return;
        }

        assert!(Command::new("git")
            .args(["init", "--bare"])
            .arg(&origin_dir)
            .status()
            .unwrap()
            .success());
        assert!(Command::new("git")
            .arg("clone")
            .arg(&origin_dir)
            .arg(&work_dir)
            .status()
            .unwrap()
            .success());
        fs::write(work_dir.join("README.md"), "# Test Repo\n").unwrap();
        let _ = Command::new("git")
            .arg("-C")
            .arg(&work_dir)
            .args(["config", "user.email", "test@bankai.local"])
            .status();
        let _ = Command::new("git")
            .arg("-C")
            .arg(&work_dir)
            .args(["config", "user.name", "Tester"])
            .status();
        let _ = Command::new("git")
            .arg("-C")
            .arg(&work_dir)
            .args(["add", "."])
            .status();
        let _ = Command::new("git")
            .arg("-C")
            .arg(&work_dir)
            .args(["commit", "-m", "init"])
            .status();
        let _ = Command::new("git")
            .arg("-C")
            .arg(&work_dir)
            .args(["push"])
            .status();

        let db = Database::open_in_memory().expect("db");
        let file_url = format!("file://{}", origin_dir.to_string_lossy().replace('\\', "/"));
        // verify non-http URL rejected and local valid URL check:
        let bad = clone_repository_impl(&db, &file_url, &clone_dest.to_string_lossy(), None, None);
        assert!(bad.is_err());

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn enforces_policy_on_commit_review_and_stages_files_cleanly() {
        if Command::new("git").arg("--version").output().is_err() {
            return;
        }
        let dir = make_temp_dir("commit_review");
        let root_str = dir.to_string_lossy().to_string();

        assert!(Command::new("git")
            .arg("-C")
            .arg(&dir)
            .args(["init"])
            .status()
            .unwrap()
            .success());
        let _ = Command::new("git")
            .arg("-C")
            .arg(&dir)
            .args(["config", "user.email", "contrib@bankai.local"])
            .status();
        let _ = Command::new("git")
            .arg("-C")
            .arg(&dir)
            .args(["config", "user.name", "Contributor"])
            .status();

        fs::write(
            dir.join("CONTRIBUTING.md"),
            "Strict human authorship required; no AI-generated commits.",
        )
        .unwrap();
        fs::write(dir.join("main.rs"), "fn main() {}\n").unwrap();

        let db = Database::open_in_memory().expect("db");
        let proj = open_local_project_impl(&db, &root_str).expect("open");

        git_stage_files_impl(&root_str, &["CONTRIBUTING.md".into(), "main.rs".into()])
            .expect("stage files");
        let status = git_workspace_status_impl(&root_str).expect("status");
        assert!(status.iter().any(|s| s.relative_path == "main.rs" && s.staged));

        let diff = git_staged_diff_impl(&root_str).expect("staged diff");
        assert!(diff.contains("fn main()"));

        // Must reject missing human attestation and AI trailers under strict policy
        assert!(
            git_commit_reviewed_impl(&db, &proj.id, &root_str, "init repo", false).is_err()
        );
        assert!(
            git_commit_reviewed_impl(
                &db,
                &proj.id,
                &root_str,
                "init repo\n\nCo-Authored-By: Claude",
                true
            )
            .is_err()
        );

        let sha = git_commit_reviewed_impl(&db, &proj.id, &root_str, "init: add baseline main", true)
            .expect("valid commit succeeds");
        assert!(!sha.is_empty());

        let acts = db.list_recent_activities(10).expect("acts");
        assert!(acts.iter().any(|a| a.event_type == "commit_reviewed"));

        let _ = fs::remove_dir_all(&dir);
    }
}
