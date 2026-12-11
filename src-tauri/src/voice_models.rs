use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::io::{Read, Write};
use std::path::{Component, Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum VoicePackState {
    Ready,
    Missing,
    Partial,
    Corrupt,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoicePackStatus {
    pub status: VoicePackState,
    pub root_dir: String,
    pub total_bytes: u64,
    pub downloaded_files: usize,
    pub required_files: usize,
    pub missing_files: Vec<String>,
    pub error_message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VoicePackProgressEvent {
    pub current_file: String,
    pub files_completed: usize,
    pub total_files: usize,
    pub bytes_downloaded: u64,
    pub total_bytes: u64,
    pub status: String,
}

#[derive(Debug, Clone)]
pub struct VoiceAssetSpec {
    pub relative_path: &'static str,
    pub download_url: &'static str,
    pub expected_sha256: Option<&'static str>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct VoiceManifestEntry {
    pub sha256: String,
    pub bytes: u64,
    pub source_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct VoicePackManifest {
    pub version: u32,
    pub updated_at: u64,
    pub files: HashMap<String, VoiceManifestEntry>,
}

const MANIFEST_FILE: &str = "manifest.json";

#[cfg(target_os = "windows")]
pub const PIPER_BINARY_REL_PATH: &str = "piper/piper.exe";
#[cfg(not(target_os = "windows"))]
pub const PIPER_BINARY_REL_PATH: &str = "piper/piper";

#[cfg(all(target_os = "linux", target_arch = "aarch64"))]
const PIPER_RUNTIME_URL: &str =
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_aarch64.tar.gz";
#[cfg(all(target_os = "linux", not(target_arch = "aarch64")))]
const PIPER_RUNTIME_URL: &str =
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_linux_x86_64.tar.gz";
#[cfg(target_os = "windows")]
const PIPER_RUNTIME_URL: &str =
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip";
#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
const PIPER_RUNTIME_URL: &str =
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_macos_aarch64.tar.gz";
#[cfg(all(target_os = "macos", not(target_arch = "aarch64")))]
const PIPER_RUNTIME_URL: &str =
    "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_macos_x64.tar.gz";

/// Required Piper native TTS assets and Whisper tiny.en ONNX assets.
pub const DEFAULT_VOICE_PACK_SPECS: &[VoiceAssetSpec] = &[
    // Piper native neural TTS runtime + en_US-lessac-medium voice
    VoiceAssetSpec {
        relative_path: PIPER_BINARY_REL_PATH,
        download_url: PIPER_RUNTIME_URL,
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "piper/en_US-lessac-medium.onnx",
        download_url: "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "piper/en_US-lessac-medium.onnx.json",
        download_url: "https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/en_US-lessac-medium.onnx.json",
        expected_sha256: None,
    },
    // Whisper tiny.en (quantized encoder/decoder + tokenizer/preprocessor configs)
    VoiceAssetSpec {
        relative_path: "whisper/config.json",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/config.json",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/generation_config.json",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/generation_config.json",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/preprocessor_config.json",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/preprocessor_config.json",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/tokenizer.json",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/tokenizer.json",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/tokenizer_config.json",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/tokenizer_config.json",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/vocab.json",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/vocab.json",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/merges.txt",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/merges.txt",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/onnx/encoder_model_quantized.onnx",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/onnx/encoder_model_quantized.onnx",
        expected_sha256: None,
    },
    VoiceAssetSpec {
        relative_path: "whisper/onnx/decoder_model_merged_quantized.onnx",
        download_url: "https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/onnx/decoder_model_merged_quantized.onnx",
        expected_sha256: None,
    },
];

pub fn voice_pack_root(base_local_data_dir: &Path) -> PathBuf {
    base_local_data_dir.join("models").join("voice")
}

pub fn sha256_hex(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

pub fn sha256_file_hex(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path)
        .map_err(|e| format!("Failed to open file for SHA-256 verification: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = file
            .read(&mut buf)
            .map_err(|e| format!("Failed reading file for SHA-256 verification: {e}"))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// Validates relative path inside the voice model directory to block directory traversal.
pub fn resolve_voice_asset_path(
    base_local_data_dir: &Path,
    relative_path: &str,
) -> Result<PathBuf, String> {
    let normalized = relative_path.trim().replace('\\', "/");
    if normalized.is_empty() {
        return Err("Empty voice model asset path.".to_string());
    }
    let rel = Path::new(&normalized);
    if rel.is_absolute() {
        return Err("Absolute voice model asset paths are not permitted.".to_string());
    }
    for component in rel.components() {
        match component {
            Component::Normal(_) => {}
            _ => {
                return Err(format!(
                    "Invalid path component in voice asset path: {relative_path}"
                ))
            }
        }
    }

    Ok(voice_pack_root(base_local_data_dir).join(rel))
}

fn is_archive_asset(url: &str) -> bool {
    url.ends_with(".tar.gz") || url.ends_with(".zip")
}

fn ensure_safe_archive_rel(path: &Path) -> Result<(), String> {
    if path.is_absolute() {
        return Err(format!("Unsafe absolute archive path: {}", path.display()));
    }
    for component in path.components() {
        match component {
            Component::Normal(_) => {}
            _ => return Err(format!("Unsafe path component in archive: {}", path.display())),
        }
    }
    Ok(())
}

pub fn extract_voice_archive_part(
    part_path: &Path,
    root: &Path,
    expected_final_path: &Path,
    download_url: &str,
    expected_sha256: Option<&str>,
) -> Result<(u64, String), String> {
    let meta = fs::metadata(part_path)
        .map_err(|e| format!("Missing downloaded archive {}: {e}", part_path.display()))?;
    if meta.len() == 0 {
        let _ = fs::remove_file(part_path);
        return Err(format!("Downloaded archive is empty (0 bytes): {download_url}"));
    }
    if let Some(expected) = expected_sha256 {
        let archive_sha = sha256_file_hex(part_path)?;
        if !archive_sha.eq_ignore_ascii_case(expected.trim()) {
            let _ = fs::remove_file(part_path);
            return Err(format!(
                "SHA-256 verification failed for archive {download_url}: expected {expected}, got {archive_sha}"
            ));
        }
    }

    let extract_res: Result<(), String> = if download_url.ends_with(".tar.gz") {
        let file = fs::File::open(part_path)
            .map_err(|e| format!("Failed opening archive {}: {e}", part_path.display()))?;
        let decoder = flate2::read::GzDecoder::new(file);
        let mut archive = tar::Archive::new(decoder);
        let entries = archive
            .entries()
            .map_err(|e| format!("Failed reading tar.gz entries: {e}"))?;
        for entry in entries {
            let mut entry = entry.map_err(|e| format!("Corrupt tar.gz entry: {e}"))?;
            let rel = entry
                .path()
                .map_err(|e| format!("Invalid tar.gz entry path: {e}"))?
                .into_owned();
            ensure_safe_archive_rel(&rel)?;
            entry
                .unpack_in(root)
                .map_err(|e| format!("Failed extracting {}: {e}", rel.display()))?;
        }
        Ok(())
    } else if download_url.ends_with(".zip") {
        let file = fs::File::open(part_path)
            .map_err(|e| format!("Failed opening zip archive {}: {e}", part_path.display()))?;
        let mut archive =
            zip::ZipArchive::new(file).map_err(|e| format!("Invalid zip archive: {e}"))?;
        for i in 0..archive.len() {
            let mut entry = archive
                .by_index(i)
                .map_err(|e| format!("Corrupt zip entry #{i}: {e}"))?;
            let Some(rel) = entry.enclosed_name().map(|p| p.to_path_buf()) else {
                return Err(format!("Unsafe zip entry path: {}", entry.name()));
            };
            let dest = root.join(&rel);
            if entry.is_dir() {
                fs::create_dir_all(&dest)
                    .map_err(|e| format!("Failed creating dir {}: {e}", dest.display()))?;
            } else {
                if let Some(parent) = dest.parent() {
                    fs::create_dir_all(parent).map_err(|e| {
                        format!("Failed creating parent dir {}: {e}", parent.display())
                    })?;
                }
                let mut out = fs::File::create(&dest)
                    .map_err(|e| format!("Failed creating extracted file {}: {e}", dest.display()))?;
                std::io::copy(&mut entry, &mut out)
                    .map_err(|e| format!("Failed writing extracted file {}: {e}", dest.display()))?;
            }
        }
        Ok(())
    } else {
        Err(format!("Unsupported voice archive format: {download_url}"))
    };

    let _ = fs::remove_file(part_path);
    extract_res?;

    if !expected_final_path.is_file() {
        return Err(format!(
            "Archive did not contain expected binary {}",
            expected_final_path.display()
        ));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let perms = fs::Permissions::from_mode(0o755);
        fs::set_permissions(expected_final_path, perms).map_err(|e| {
            format!(
                "Failed marking Piper executable {}: {e}",
                expected_final_path.display()
            )
        })?;
    }

    let final_meta = fs::metadata(expected_final_path)
        .map_err(|e| format!("Failed reading extracted binary metadata: {e}"))?;
    let binary_sha = sha256_file_hex(expected_final_path)?;
    Ok((final_meta.len(), binary_sha))
}

/// Verifies size + SHA-256 on a `.part` temp file before atomically committing to `final_path`.
/// Removes `part_path` and preserves previous state on checksum mismatch.
pub fn verify_and_commit_part_file(
    part_path: &Path,
    final_path: &Path,
    expected_sha256: Option<&str>,
) -> Result<(u64, String), String> {
    let metadata = fs::metadata(part_path)
        .map_err(|e| format!("Missing downloaded partial file {}: {e}", part_path.display()))?;
    let bytes_len = metadata.len();
    if bytes_len == 0 {
        let _ = fs::remove_file(part_path);
        return Err(format!(
            "Downloaded asset is empty (0 bytes): {}",
            final_path.display()
        ));
    }

    let actual_sha = sha256_file_hex(part_path)?;
    if let Some(expected) = expected_sha256 {
        if !actual_sha.eq_ignore_ascii_case(expected.trim()) {
            let _ = fs::remove_file(part_path);
            return Err(format!(
                "SHA-256 verification failed for {}: expected {expected}, got {actual_sha}",
                final_path.display()
            ));
        }
    }

    if let Some(parent) = final_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating model directory {}: {e}", parent.display()))?;
    }
    if final_path.exists() {
        let _ = fs::remove_file(final_path);
    }
    fs::rename(part_path, final_path)
        .map_err(|e| format!("Failed committing verified asset {}: {e}", final_path.display()))?;

    Ok((bytes_len, actual_sha))
}

pub fn inspect_voice_pack_status_with_specs(
    base_local_data_dir: &Path,
    specs: &[VoiceAssetSpec],
) -> VoicePackStatus {
    let root = voice_pack_root(base_local_data_dir);
    let required_files = specs.len();

    if !root.exists() {
        return VoicePackStatus {
            status: VoicePackState::Missing,
            root_dir: root.to_string_lossy().to_string(),
            total_bytes: 0,
            downloaded_files: 0,
            required_files,
            missing_files: specs.iter().map(|s| s.relative_path.to_string()).collect(),
            error_message: None,
        };
    }

    let manifest_path = root.join(MANIFEST_FILE);
    let manifest: Option<VoicePackManifest> = if manifest_path.exists() {
        fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<VoicePackManifest>(&raw).ok())
    } else {
        None
    };

    let mut total_bytes: u64 = 0;
    let mut downloaded_files: usize = 0;
    let mut missing_files: Vec<String> = Vec::new();
    let mut corrupt_reason: Option<String> = None;

    for spec in specs {
        let path = root.join(spec.relative_path);
        if !path.is_file() {
            missing_files.push(spec.relative_path.to_string());
            continue;
        }

        let meta = match fs::metadata(&path) {
            Ok(m) => m,
            Err(e) => {
                corrupt_reason = Some(format!("Unreadable model file {}: {e}", spec.relative_path));
                missing_files.push(spec.relative_path.to_string());
                continue;
            }
        };

        if meta.len() == 0 {
            corrupt_reason = Some(format!("Zero-byte model file: {}", spec.relative_path));
            continue;
        }

        if let Some(ref m) = manifest {
            if let Some(entry) = m.files.get(spec.relative_path) {
                if entry.bytes != meta.len() {
                    corrupt_reason = Some(format!(
                        "Size mismatch for {} (manifest {} vs disk {})",
                        spec.relative_path,
                        entry.bytes,
                        meta.len()
                    ));
                    continue;
                }
                if let Ok(actual_hash) = sha256_file_hex(&path) {
                    if !actual_hash.eq_ignore_ascii_case(&entry.sha256) {
                        corrupt_reason = Some(format!(
                            "Checksum mismatch on cached asset {}",
                            spec.relative_path
                        ));
                        continue;
                    }
                }
            }
        }

        downloaded_files += 1;
        total_bytes = total_bytes.saturating_add(meta.len());
    }

    let status = if corrupt_reason.is_some() {
        VoicePackState::Corrupt
    } else if downloaded_files == 0 && missing_files.len() == required_files {
        VoicePackState::Missing
    } else if !missing_files.is_empty() {
        VoicePackState::Partial
    } else {
        VoicePackState::Ready
    };

    VoicePackStatus {
        status,
        root_dir: root.to_string_lossy().to_string(),
        total_bytes,
        downloaded_files,
        required_files,
        missing_files,
        error_message: corrupt_reason,
    }
}

pub fn inspect_voice_pack_status(base_local_data_dir: &Path) -> VoicePackStatus {
    inspect_voice_pack_status_with_specs(base_local_data_dir, DEFAULT_VOICE_PACK_SPECS)
}

pub fn delete_voice_pack_dir(base_local_data_dir: &Path) -> Result<(), String> {
    let root = voice_pack_root(base_local_data_dir);
    if !root.exists() {
        return Ok(());
    }
    fs::remove_dir_all(&root)
        .map_err(|e| format!("Failed removing voice pack cache {}: {e}", root.display()))
}

pub async fn download_voice_pack_impl(
    app: Option<&AppHandle>,
    base_local_data_dir: &Path,
    specs: &[VoiceAssetSpec],
) -> Result<VoicePackStatus, String> {
    let root = voice_pack_root(base_local_data_dir);
    fs::create_dir_all(&root)
        .map_err(|e| format!("Failed creating voice cache directory {}: {e}", root.display()))?;

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(300))
        .user_agent(concat!("Bankai/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("Failed initializing HTTP downloader: {e}"))?;

    let manifest_path = root.join(MANIFEST_FILE);
    let mut manifest: VoicePackManifest = if manifest_path.exists() {
        fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|raw| serde_json::from_str::<VoicePackManifest>(&raw).ok())
            .unwrap_or_default()
    } else {
        VoicePackManifest::default()
    };
    manifest.version = 1;

    // Clean up legacy Kokoro WASM weights when migrating to Piper TTS, while preserving Whisper.
    let legacy_kokoro = root.join("kokoro");
    if legacy_kokoro.exists() {
        let _ = fs::remove_dir_all(&legacy_kokoro);
    }
    manifest.files.retain(|k, _| !k.starts_with("kokoro/"));

    let total_files = specs.len();
    let mut cumulative_downloaded: u64 = 0;

    for (idx, spec) in specs.iter().enumerate() {
        let final_path = resolve_voice_asset_path(base_local_data_dir, spec.relative_path)?;
        let part_path = PathBuf::from(format!("{}.part", final_path.to_string_lossy()));

        // Skip assets that are already present and match recorded manifest hash + size.
        if final_path.is_file() {
            if let (Ok(meta), Some(entry)) = (fs::metadata(&final_path), manifest.files.get(spec.relative_path)) {
                if meta.len() > 0 && meta.len() == entry.bytes {
                    if let Ok(existing_sha) = sha256_file_hex(&final_path) {
                        if existing_sha.eq_ignore_ascii_case(&entry.sha256) {
                            cumulative_downloaded = cumulative_downloaded.saturating_add(meta.len());
                            if let Some(handle) = app {
                                let _ = handle.emit(
                                    "voice-pack-progress",
                                    VoicePackProgressEvent {
                                        current_file: spec.relative_path.to_string(),
                                        files_completed: idx + 1,
                                        total_files,
                                        bytes_downloaded: cumulative_downloaded,
                                        total_bytes: cumulative_downloaded,
                                        status: "verifying".to_string(),
                                    },
                                );
                            }
                            continue;
                        }
                    }
                }
            }
        }

        if let Some(parent) = final_path.parent() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("Failed preparing subdirectory {}: {e}", parent.display()))?;
        }

        let mut response = client
            .get(spec.download_url)
            .send()
            .await
            .map_err(|e| format!("Network error fetching {}: {e}", spec.relative_path))?;

        if !response.status().is_success() {
            return Err(format!(
                "Hugging Face returned HTTP {} while downloading {}",
                response.status().as_u16(),
                spec.relative_path
            ));
        }

        let content_len = response.content_length().unwrap_or(0);
        let mut part_file = fs::File::create(&part_path)
            .map_err(|e| format!("Failed creating partial download {}: {e}", part_path.display()))?;

        let mut file_bytes: u64 = 0;
        while let Some(chunk) = response
            .chunk()
            .await
            .map_err(|e| format!("Stream read error on {}: {e}", spec.relative_path))?
        {
            part_file
                .write_all(&chunk)
                .map_err(|e| format!("Disk write error on {}: {e}", spec.relative_path))?;
            file_bytes = file_bytes.saturating_add(chunk.len() as u64);
            cumulative_downloaded = cumulative_downloaded.saturating_add(chunk.len() as u64);

            if let Some(handle) = app {
                let _ = handle.emit(
                    "voice-pack-progress",
                    VoicePackProgressEvent {
                        current_file: spec.relative_path.to_string(),
                        files_completed: idx,
                        total_files,
                        bytes_downloaded: cumulative_downloaded,
                        total_bytes: cumulative_downloaded.max(content_len),
                        status: "downloading".to_string(),
                    },
                );
            }
        }
        part_file
            .flush()
            .map_err(|e| format!("Failed flushing {}: {e}", part_path.display()))?;
        drop(part_file);

        let (verified_bytes, sha256) = if is_archive_asset(spec.download_url) {
            extract_voice_archive_part(
                &part_path,
                &root,
                &final_path,
                spec.download_url,
                spec.expected_sha256,
            )?
        } else {
            verify_and_commit_part_file(&part_path, &final_path, spec.expected_sha256)?
        };

        manifest.files.insert(
            spec.relative_path.to_string(),
            VoiceManifestEntry {
                sha256,
                bytes: verified_bytes,
                source_url: spec.download_url.to_string(),
            },
        );
    }

    manifest.updated_at = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let manifest_json = serde_json::to_string_pretty(&manifest)
        .map_err(|e| format!("Failed serializing voice pack manifest: {e}"))?;
    fs::write(&manifest_path, manifest_json)
        .map_err(|e| format!("Failed writing voice pack manifest: {e}"))?;

    let status = inspect_voice_pack_status_with_specs(base_local_data_dir, specs);
    if let Some(handle) = app {
        let _ = handle.emit(
            "voice-pack-progress",
            VoicePackProgressEvent {
                current_file: String::new(),
                files_completed: total_files,
                total_files,
                bytes_downloaded: status.total_bytes,
                total_bytes: status.total_bytes,
                status: "ready".to_string(),
            },
        );
    }
    Ok(status)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_base_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "bankai-voice-test-{}-{}",
            name,
            uuid::Uuid::new_v4()
        ));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn resolves_missing_partial_corrupt_and_ready_states_accurately() {
        let base = temp_base_dir("states");
        let test_specs = &[
            VoiceAssetSpec {
                relative_path: "piper/en_US-lessac-medium.onnx.json",
                download_url: "https://example.com/en_US-lessac-medium.onnx.json",
                expected_sha256: None,
            },
            VoiceAssetSpec {
                relative_path: "whisper/config.json",
                download_url: "https://example.com/w_config.json",
                expected_sha256: None,
            },
        ];

        // 1. Fresh dir -> Missing
        let s0 = inspect_voice_pack_status_with_specs(&base, test_specs);
        assert_eq!(s0.status, VoicePackState::Missing);
        assert_eq!(s0.downloaded_files, 0);
        assert_eq!(s0.required_files, 2);

        // 2. One file committed -> Partial
        let root = voice_pack_root(&base);
        let p1 = root.join("piper/en_US-lessac-medium.onnx.json");
        let p1_part = root.join("piper/en_US-lessac-medium.onnx.json.part");
        fs::create_dir_all(p1_part.parent().unwrap()).unwrap();
        fs::write(&p1_part, b"{\"piper\":true}").unwrap();
        let (len1, sha1) = verify_and_commit_part_file(&p1_part, &p1, None).unwrap();

        let s1 = inspect_voice_pack_status_with_specs(&base, test_specs);
        assert_eq!(s1.status, VoicePackState::Partial);
        assert_eq!(s1.downloaded_files, 1);

        // 3. Second file committed + valid manifest -> Ready
        let p2 = root.join("whisper/config.json");
        let p2_part = root.join("whisper/config.json.part");
        fs::create_dir_all(p2_part.parent().unwrap()).unwrap();
        fs::write(&p2_part, b"{\"whisper\":true}").unwrap();
        let (len2, sha2) = verify_and_commit_part_file(&p2_part, &p2, None).unwrap();

        let mut manifest = VoicePackManifest {
            version: 1,
            updated_at: 1,
            files: HashMap::new(),
        };
        manifest.files.insert(
            "piper/en_US-lessac-medium.onnx.json".to_string(),
            VoiceManifestEntry {
                sha256: sha1,
                bytes: len1,
                source_url: "https://example.com/en_US-lessac-medium.onnx.json".to_string(),
            },
        );
        manifest.files.insert(
            "whisper/config.json".to_string(),
            VoiceManifestEntry {
                sha256: sha2,
                bytes: len2,
                source_url: "https://example.com/w_config.json".to_string(),
            },
        );
        fs::write(
            root.join(MANIFEST_FILE),
            serde_json::to_string_pretty(&manifest).unwrap(),
        )
        .unwrap();

        let s2 = inspect_voice_pack_status_with_specs(&base, test_specs);
        assert_eq!(s2.status, VoicePackState::Ready);
        assert_eq!(s2.downloaded_files, 2);
        assert!(s2.missing_files.is_empty());

        // 4a. Same-length disk corruption -> SHA-256 Checksum mismatch -> Corrupt
        fs::write(&p2, b"{\"whisper\":1234}").unwrap();
        let s3 = inspect_voice_pack_status_with_specs(&base, test_specs);
        assert_eq!(s3.status, VoicePackState::Corrupt);
        assert!(s3.error_message.unwrap_or_default().contains("Checksum mismatch"));

        // 4b. Truncated / different-length disk corruption -> Size mismatch -> Corrupt
        fs::write(&p2, b"{\"whisper\":false}").unwrap();
        let s3_size = inspect_voice_pack_status_with_specs(&base, test_specs);
        assert_eq!(s3_size.status, VoicePackState::Corrupt);
        assert!(s3_size.error_message.unwrap_or_default().contains("Size mismatch"));

        // 5. Delete cleans up completely -> Missing
        delete_voice_pack_dir(&base).unwrap();
        let s4 = inspect_voice_pack_status_with_specs(&base, test_specs);
        assert_eq!(s4.status, VoicePackState::Missing);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn rejects_sha256_mismatch_before_committing_partial_file() {
        let base = temp_base_dir("checksum");
        let root = voice_pack_root(&base);
        let final_path = root.join("piper/en_US-lessac-medium.onnx");
        let part_path = root.join("piper/en_US-lessac-medium.onnx.part");
        fs::create_dir_all(part_path.parent().unwrap()).unwrap();
        fs::write(&part_path, b"corrupted payload").unwrap();

        let wrong_hash = "0000000000000000000000000000000000000000000000000000000000000000";
        let res = verify_and_commit_part_file(&part_path, &final_path, Some(wrong_hash));
        assert!(res.is_err());
        assert!(!final_path.exists());
        assert!(!part_path.exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn extracts_piper_tar_gz_archive_safely_into_voice_root() {
        let base = temp_base_dir("piper-extract");
        let root = voice_pack_root(&base);
        fs::create_dir_all(&root).unwrap();
        let archive_part = root.join("piper_runtime.tar.gz.part");

        {
            let tar_file = fs::File::create(&archive_part).unwrap();
            let enc = flate2::write::GzEncoder::new(tar_file, flate2::Compression::default());
            let mut builder = tar::Builder::new(enc);
            let bin_bytes = b"#!/bin/sh\necho ok\n";
            let mut header = tar::Header::new_gnu();
            header.set_size(bin_bytes.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder
                .append_data(&mut header, PIPER_BINARY_REL_PATH, &bin_bytes[..])
                .unwrap();
            builder.finish().unwrap();
        }

        let expected_bin = root.join(PIPER_BINARY_REL_PATH);
        let (bytes, sha) = extract_voice_archive_part(
            &archive_part,
            &root,
            &expected_bin,
            "https://example.com/piper.tar.gz",
            None,
        )
        .unwrap();

        assert!(expected_bin.is_file());
        assert!(!archive_part.exists());
        assert!(bytes > 0);
        assert_eq!(sha.len(), 64);

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn blocks_path_traversal_on_voice_asset_lookup() {
        let base = temp_base_dir("traversal");
        assert!(resolve_voice_asset_path(&base, "../bankai.vault").is_err());
        assert!(resolve_voice_asset_path(&base, "/etc/passwd").is_err());
        assert!(resolve_voice_asset_path(&base, "piper/en_US-lessac-medium.onnx.json").is_ok());
        let _ = fs::remove_dir_all(&base);
    }
}
