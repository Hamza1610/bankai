use crate::db::{Database, TestRunRecord};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use std::process::Command;
use std::time::Instant;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedTestCase {
    pub name: String,
    pub status: String,
    pub detail: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecutedTestRunResult {
    pub test_run: TestRunRecord,
    pub command: String,
    pub exit_code: i32,
    pub raw_output: String,
    pub cases: Vec<ParsedTestCase>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredTestSuite {
    pub id: String,
    pub label: String,
    pub command: String,
    pub framework: String,
    pub cases: Vec<String>,
}

fn parse_first_number_before(line: &str, keyword: &str) -> Option<i64> {
    let idx = line.find(keyword)?;
    let prefix = line[..idx].trim_end();
    let num_token = prefix.split_whitespace().last()?;
    num_token.trim_matches(|c: char| !c.is_ascii_digit()).parse().ok()
}

pub fn parse_test_output(
    command: &str,
    raw_output: &str,
    exit_code: i32,
) -> (String, i64, i64, Vec<ParsedTestCase>) {
    let mut cases: Vec<ParsedTestCase> = Vec::new();
    let mut summary_passed: Option<i64> = None;
    let mut summary_failed: Option<i64> = None;

    for raw_line in raw_output.lines() {
        let line = raw_line.trim();
        if line.is_empty() {
            continue;
        }

        // Rust cargo test line: "test module::case_name ... ok" / "... FAILED" / "... ignored"
        if let Some(rest) = line.strip_prefix("test ") {
            if let Some((name, outcome)) = rest.rsplit_once(" ... ") {
                let norm = outcome.trim();
                let status = if norm == "ok" {
                    "passed"
                } else if norm.starts_with("FAILED") {
                    "failed"
                } else if norm.starts_with("ignored") {
                    "skipped"
                } else {
                    ""
                };
                if !status.is_empty() && !name.trim().is_empty() {
                    cases.push(ParsedTestCase {
                        name: name.trim().to_string(),
                        status: status.to_string(),
                        detail: if status == "failed" {
                            Some(line.to_string())
                        } else {
                            None
                        },
                    });
                    continue;
                }
            }
        }

        // Cargo summary: "test result: ok. 12 passed; 1 failed;"
        if line.starts_with("test result:") {
            if let Some(p) = parse_first_number_before(line, "passed") {
                summary_passed = Some(summary_passed.unwrap_or(0) + p);
            }
            if let Some(f) = parse_first_number_before(line, "failed") {
                summary_failed = Some(summary_failed.unwrap_or(0) + f);
            }
        }

        // Vitest / Jest line: "✓ test name" or "× test name" / "FAIL src/foo.test.ts > test name"
        if line.starts_with("✓ ") || line.starts_with("✔ ") {
            let name = line.trim_start_matches(['✓', '✔', ' ']).trim();
            if !name.is_empty() && !name.contains("test/") && cases.len() < 120 {
                cases.push(ParsedTestCase {
                    name: name.to_string(),
                    status: "passed".to_string(),
                    detail: None,
                });
                continue;
            }
        }
        if line.starts_with("× ") || line.starts_with("✕ ") || line.starts_with("FAIL ") {
            let name = line.trim_start_matches(['×', '✕', ' ']).trim();
            if !name.is_empty() && cases.len() < 120 {
                cases.push(ParsedTestCase {
                    name: name.to_string(),
                    status: "failed".to_string(),
                    detail: Some(line.to_string()),
                });
                continue;
            }
        }
        if line.starts_with("Tests ") {
            if let Some(p) = parse_first_number_before(line, "passed") {
                summary_passed = Some(p);
            }
            if let Some(f) = parse_first_number_before(line, "failed") {
                summary_failed = Some(f);
            }
        }

        // Pytest line: "tests/test_x.py::test_fn PASSED" / "FAILED"
        if line.contains("::test_") && (line.ends_with(" PASSED") || line.ends_with(" FAILED")) {
            if let Some((name, status_word)) = line.rsplit_once(' ') {
                let status = if status_word == "PASSED" {
                    "passed"
                } else {
                    "failed"
                };
                cases.push(ParsedTestCase {
                    name: name.trim().to_string(),
                    status: status.to_string(),
                    detail: if status == "failed" {
                        Some(line.to_string())
                    } else {
                        None
                    },
                });
            }
        }
    }

    let counted_passed = cases.iter().filter(|c| c.status == "passed").count() as i64;
    let counted_failed = cases.iter().filter(|c| c.status == "failed").count() as i64;

    let mut passed_count = summary_passed.unwrap_or(counted_passed);
    let mut failed_count = summary_failed.unwrap_or(counted_failed);

    if passed_count == 0 && failed_count == 0 {
        if exit_code == 0 {
            passed_count = 1;
            if cases.is_empty() {
                cases.push(ParsedTestCase {
                    name: command.trim().to_string(),
                    status: "passed".to_string(),
                    detail: Some("Exited with code 0".to_string()),
                });
            }
        } else {
            failed_count = 1;
            if cases.is_empty() {
                cases.push(ParsedTestCase {
                    name: command.trim().to_string(),
                    status: "failed".to_string(),
                    detail: Some(format!("Exited with code {exit_code}")),
                });
            }
        }
    }

    let status = if failed_count > 0 {
        "failed"
    } else if exit_code != 0 {
        "error"
    } else {
        "passed"
    };

    (status.to_string(), passed_count, failed_count, cases)
}

pub fn discover_test_suites_impl(project_root: &str) -> Vec<DiscoveredTestSuite> {
    let root = Path::new(project_root);
    let mut suites = Vec::new();

    if root.join("Cargo.toml").is_file() || root.join("src-tauri/Cargo.toml").is_file() {
        let mut rust_cases = Vec::new();
        for entry in WalkDir::new(root)
            .max_depth(4)
            .into_iter()
            .filter_entry(|e| {
                let name = e.file_name().to_string_lossy();
                name != "target" && name != "node_modules" && name != ".git"
            })
            .flatten()
        {
            if entry.file_type().is_file() && entry.path().extension().and_then(|s| s.to_str()) == Some("rs") {
                if let Ok(content) = fs::read_to_string(entry.path()) {
                    if content.contains("#[test]") {
                        let rel = entry
                            .path()
                            .strip_prefix(root)
                            .map(|p| p.to_string_lossy().replace('\\', "/"))
                            .unwrap_or_default();
                        rust_cases.push(rel);
                    }
                }
            }
        }
        suites.push(DiscoveredTestSuite {
            id: "cargo-test".to_string(),
            label: "Rust Cargo Tests".to_string(),
            command: if root.join("Cargo.toml").is_file() {
                "cargo test".to_string()
            } else {
                "cd src-tauri && cargo test".to_string()
            },
            framework: "cargo".to_string(),
            cases: rust_cases.into_iter().take(15).collect(),
        });
    }

    if root.join("package.json").is_file() {
        let mut js_cases = Vec::new();
        for entry in WalkDir::new(root)
            .max_depth(5)
            .into_iter()
            .filter_entry(|e| {
                let name = e.file_name().to_string_lossy();
                name != "node_modules" && name != "dist" && name != "target" && name != ".git"
            })
            .flatten()
        {
            if entry.file_type().is_file() {
                let name = entry.file_name().to_string_lossy();
                if name.contains(".test.") || name.contains(".spec.") {
                    let rel = entry
                        .path()
                        .strip_prefix(root)
                        .map(|p| p.to_string_lossy().replace('\\', "/"))
                        .unwrap_or_default();
                    js_cases.push(rel);
                }
            }
        }
        suites.push(DiscoveredTestSuite {
            id: "npm-test".to_string(),
            label: "Frontend Suite (npm test)".to_string(),
            command: "npm test".to_string(),
            framework: "vitest".to_string(),
            cases: js_cases.into_iter().take(20).collect(),
        });
    }

    if root.join("pytest.ini").is_file()
        || root.join("pyproject.toml").is_file()
        || root.join("tests").is_dir()
    {
        suites.push(DiscoveredTestSuite {
            id: "pytest".to_string(),
            label: "Python Pytest Suite".to_string(),
            command: "pytest".to_string(),
            framework: "pytest".to_string(),
            cases: Vec::new(),
        });
    }

    if root.join("CMakeLists.txt").is_file() {
        suites.push(DiscoveredTestSuite {
            id: "ctest".to_string(),
            label: "CTest Suite".to_string(),
            command: "ctest --output-on-failure".to_string(),
            framework: "ctest".to_string(),
            cases: Vec::new(),
        });
    }

    suites
}

pub fn run_project_test_suite_impl(
    db: &Database,
    project_id: &str,
    project_root: &str,
    suite_name: &str,
    command: &str,
) -> Result<ExecutedTestRunResult, String> {
    let trimmed = command.trim();
    if trimmed.is_empty() {
        return Err("Test command cannot be empty.".to_string());
    }
    let root = Path::new(project_root);
    if !root.is_dir() {
        return Err(format!("Workspace root does not exist: {project_root}"));
    }

    let start = Instant::now();
    #[cfg(windows)]
    let output = Command::new("cmd")
        .args(["/C", trimmed])
        .current_dir(root)
        .output()
        .map_err(|e| format!("Failed starting test command: {e}"))?;

    #[cfg(not(windows))]
    let output = Command::new("sh")
        .args(["-c", trimmed])
        .current_dir(root)
        .output()
        .map_err(|e| format!("Failed starting test command: {e}"))?;

    let duration_ms = start.elapsed().as_millis() as i64;
    let exit_code = output.status.code().unwrap_or(-1);
    let mut combined = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr);
    if !stderr.trim().is_empty() {
        if !combined.is_empty() && !combined.ends_with('\n') {
            combined.push('\n');
        }
        combined.push_str(&stderr);
    }

    let (status, passed_count, failed_count, cases) =
        parse_test_output(trimmed, &combined, exit_code);

    let test_run = db.record_test_run(
        project_id,
        suite_name,
        trimmed,
        &status,
        passed_count,
        failed_count,
        Some(duration_ms),
    )?;

    let tone = if status == "passed" { "success" } else { "error" };
    let subtitle = format!("{passed_count} passed, {failed_count} failed ({duration_ms}ms)");
    let _ = db.record_activity(
        Some(project_id),
        "tests_run",
        &format!("Ran {suite_name}"),
        Some(&subtitle),
        tone,
    );

    Ok(ExecutedTestRunResult {
        test_run,
        command: trimmed.to_string(),
        exit_code,
        raw_output: combined,
        cases,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::projects::open_local_project_impl;
    use uuid::Uuid;

    #[test]
    fn parses_cargo_vitest_and_pytest_outputs_accurately() {
        let cargo_out = "\
running 2 tests
test policy::tests::rejects_ai ... ok
test policy::tests::blocks_empty ... FAILED

test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out;
";
        let (st, pass, fail, cases) = parse_test_output("cargo test", cargo_out, 101);
        assert_eq!(st, "failed");
        assert_eq!(pass, 1);
        assert_eq!(fail, 1);
        assert_eq!(cases.len(), 2);
        assert_eq!(cases[1].status, "failed");

        let vitest_out = "\
 ✓ src/test/features/policyEngine.test.ts (3 tests) 45ms
 ✓ validates clean messages
 Tests  3 passed (3)
";
        let (v_st, v_pass, v_fail, _) = parse_test_output("npm test", vitest_out, 0);
        assert_eq!(v_st, "passed");
        assert_eq!(v_pass, 3);
        assert_eq!(v_fail, 0);
    }

    #[test]
    fn executes_local_test_command_and_persists_test_run_and_activity() {
        let dir = std::env::temp_dir().join(format!("bankai_test_runner_{}", Uuid::new_v4()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("package.json"), r#"{"name":"sample","scripts":{"test":"echo ok"}}"#).unwrap();
        fs::write(dir.join("app.test.ts"), "test('x', () => {})").unwrap();

        let suites = discover_test_suites_impl(&dir.to_string_lossy());
        assert!(suites.iter().any(|s| s.id == "npm-test"));

        let db = Database::open_in_memory().unwrap();
        let proj = open_local_project_impl(&db, &dir.to_string_lossy()).unwrap();

        let res = run_project_test_suite_impl(
            &db,
            &proj.id,
            &proj.local_path,
            "Quick Shell Verification",
            "echo \"✓ sanity check passed\"",
        )
        .expect("run test command");
        assert_eq!(res.test_run.status, "passed");
        assert_eq!(res.test_run.passed_count, 1);
        assert_eq!(db.list_test_runs(&proj.id).unwrap().len(), 1);
        assert!(db
            .list_recent_activities(10)
            .unwrap()
            .iter()
            .any(|a| a.event_type == "tests_run"));

        let _ = fs::remove_dir_all(&dir);
    }
}
