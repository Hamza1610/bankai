use serde::Serialize;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMicChunkEvent {
    pub seq: u64,
    pub samples: Vec<f32>,
    pub rms: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMicErrorEvent {
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeMicSampleResult {
    pub pcm16k: Vec<f32>,
    pub peak_rms: f32,
    pub byte_count: usize,
    pub wav_bytes: Vec<u8>,
}

pub struct NativeMicRecorder {
    running: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
}

impl Default for NativeMicRecorder {
    fn default() -> Self {
        Self {
            running: Arc::new(AtomicBool::new(false)),
            child: Arc::new(Mutex::new(None)),
        }
    }
}

/// Converts little-endian 16-bit signed mono PCM bytes into normalized [-1.0, 1.0] f32 samples
/// and computes the chunk RMS amplitude.
pub fn s16le_bytes_to_f32_and_rms(bytes: &[u8]) -> (Vec<f32>, f32) {
    let sample_count = bytes.len() / 2;
    if sample_count == 0 {
        return (Vec::new(), 0.0);
    }

    let mut samples = Vec::with_capacity(sample_count);
    let mut sum_sq: f64 = 0.0;

    for pair in bytes.chunks_exact(2) {
        let raw = i16::from_le_bytes([pair[0], pair[1]]);
        let norm = (raw as f32) / 32768.0;
        sum_sq += (norm as f64) * (norm as f64);
        samples.push(norm);
    }

    let rms = (sum_sq / (sample_count as f64)).sqrt() as f32;
    (samples, rms)
}

/// Encodes 16kHz mono float samples into a standard RIFF/WAV byte buffer for direct verification playback.
pub fn encode_mono_16k_wav(samples: &[f32]) -> Vec<u8> {
    let data_bytes_len = (samples.len() * 2) as u32;
    let riff_chunk_size = 36 + data_bytes_len;
    let mut out = Vec::with_capacity(44 + data_bytes_len as usize);

    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_chunk_size.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    out.extend_from_slice(&1u16.to_le_bytes()); // AudioFormat = 1 (PCM)
    out.extend_from_slice(&1u16.to_le_bytes()); // NumChannels = 1
    out.extend_from_slice(&16000u32.to_le_bytes()); // SampleRate = 16000
    out.extend_from_slice(&32000u32.to_le_bytes()); // ByteRate = 16000 * 1 * 2
    out.extend_from_slice(&2u16.to_le_bytes()); // BlockAlign
    out.extend_from_slice(&16u16.to_le_bytes()); // BitsPerSample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_bytes_len.to_le_bytes());

    for &s in samples {
        let clamped = s.clamp(-1.0, 1.0);
        let q = (clamped * 32767.0).round() as i16;
        out.extend_from_slice(&q.to_le_bytes());
    }

    out
}

pub fn has_pulse_capture_binary() -> bool {
    Command::new("parec")
        .arg("--version")
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

pub fn spawn_parec_stream(device_hint: Option<&str>) -> Result<Child, String> {
    #[cfg(not(target_os = "linux"))]
    {
        let _ = device_hint;
        return Err(
            "NATIVE_CAPTURE_UNAVAILABLE: PulseAudio capture is only active on Linux; Web Audio capture is used on this OS."
                .to_string(),
        );
    }

    #[cfg(target_os = "linux")]
    {
        let mut cmd = Command::new("parec");
        cmd.args([
            "--rate=16000",
            "--channels=1",
            "--format=s16le",
            "--raw",
            "--latency-msec=60",
        ]);

        if let Some(hint) = device_hint {
            let trimmed = hint.trim();
            if !trimmed.is_empty()
                && !trimmed.eq_ignore_ascii_case("System microphone")
                && !trimmed.eq_ignore_ascii_case("System microphone (default)")
                && !trimmed.eq_ignore_ascii_case("default")
                && !trimmed.contains(' ')
            {
                cmd.arg(format!("--device={trimmed}"));
            }
        }

        cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
        cmd.spawn()
            .map_err(|e| format!("NATIVE_CAPTURE_UNAVAILABLE: Could not launch parec ({e})"))
    }
}

impl NativeMicRecorder {
    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut proc) = guard.take() {
                let _ = proc.kill();
                let _ = proc.wait();
            }
        }
    }

    pub fn start(&self, app: AppHandle, device_hint: Option<String>) -> Result<String, String> {
        self.stop();

        let mut child = spawn_parec_stream(device_hint.as_deref())?;
        let mut stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Failed capturing parec stdout stream.".to_string())?;
        let stderr = child.stderr.take();

        {
            let mut guard = self.child.lock().map_err(|e| format!("Lock error: {e}"))?;
            *guard = Some(child);
        }
        self.running.store(true, Ordering::SeqCst);

        let running = self.running.clone();
        let child_ref = self.child.clone();

        std::thread::spawn(move || {
            // 16000 samples/sec * 2 bytes/sample * 0.08s = 2560 bytes per ~80ms frame
            let mut buf = [0u8; 2560];
            let mut seq: u64 = 0;

            while running.load(Ordering::SeqCst) {
                match stdout.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => {
                        let usable = n - (n % 2);
                        if usable == 0 {
                            continue;
                        }
                        let (samples, rms) = s16le_bytes_to_f32_and_rms(&buf[..usable]);
                        seq += 1;
                        let _ = app.emit(
                            "native-mic-audio",
                            NativeMicChunkEvent { seq, samples, rms },
                        );
                    }
                    Err(err) => {
                        if running.load(Ordering::SeqCst) {
                            let _ = app.emit(
                                "native-mic-error",
                                NativeMicErrorEvent {
                                    message: format!("Microphone stream read error: {err}"),
                                },
                            );
                        }
                        break;
                    }
                }
            }

            if running.load(Ordering::SeqCst) {
                if let Some(mut err_pipe) = stderr {
                    let mut err_txt = String::new();
                    let _ = err_pipe.read_to_string(&mut err_txt);
                    if !err_txt.trim().is_empty() {
                        let _ = app.emit(
                            "native-mic-error",
                            NativeMicErrorEvent {
                                message: format!("PulseAudio capture exited: {}", err_txt.trim()),
                            },
                        );
                    }
                }
            }

            running.store(false, Ordering::SeqCst);
            if let Ok(mut guard) = child_ref.lock() {
                if let Some(mut proc) = guard.take() {
                    let _ = proc.kill();
                    let _ = proc.wait();
                }
            }
        });

        Ok("parec-16k".to_string())
    }
}

pub fn record_native_sample_blocking(
    duration_ms: u64,
    device_hint: Option<&str>,
) -> Result<NativeMicSampleResult, String> {
    let duration = duration_ms.clamp(500, 6000);
    let target_bytes = ((16000 * 2 * duration) / 1000) as usize;

    let mut child = spawn_parec_stream(device_hint)?;
    let mut stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Failed capturing parec stdout.".to_string())?;

    let mut raw_bytes = Vec::with_capacity(target_bytes);
    let mut chunk = [0u8; 2560];
    let started = std::time::Instant::now();
    let max_wait = std::time::Duration::from_millis(duration + 1500);

    while raw_bytes.len() < target_bytes && started.elapsed() < max_wait {
        match stdout.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => {
                let take = n.min(target_bytes - raw_bytes.len());
                raw_bytes.extend_from_slice(&chunk[..take]);
            }
            Err(e) => {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("Native mic read failed: {e}"));
            }
        }
    }

    let _ = child.kill();
    let _ = child.wait();

    if raw_bytes.len() < 32 {
        return Err(
            "PulseAudio returned 0 audio bytes from RDPSource. Check Windows microphone privacy/input device.".to_string(),
        );
    }

    let usable = raw_bytes.len() - (raw_bytes.len() % 2);
    let (pcm16k, _) = s16le_bytes_to_f32_and_rms(&raw_bytes[..usable]);

    let mut peak_rms: f32 = 0.0;
    for win in pcm16k.chunks(800) {
        let sum_sq: f64 = win.iter().map(|&v| (v as f64) * (v as f64)).sum();
        let win_rms = (sum_sq / (win.len().max(1) as f64)).sqrt() as f32;
        if win_rms > peak_rms {
            peak_rms = win_rms;
        }
    }

    let wav_bytes = encode_mono_16k_wav(&pcm16k);
    Ok(NativeMicSampleResult {
        pcm16k,
        peak_rms,
        byte_count: usable,
        wav_bytes,
    })
}

pub fn play_native_wav_bytes_blocking(wav_bytes: &[u8]) -> Result<(), String> {
    if wav_bytes.len() < 44 {
        return Err("Invalid WAV buffer (too short).".to_string());
    }

    #[cfg(not(target_os = "linux"))]
    {
        return Err(
            "NATIVE_PLAYBACK_UNAVAILABLE: PulseAudio pacat playback is only used on Linux; falling back to Web Audio playback."
                .to_string(),
        );
    }

    #[cfg(target_os = "linux")]
    {
        let mut child = Command::new("pacat")
            .args(["--playback", "--file-format=wav"])
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("NATIVE_PLAYBACK_UNAVAILABLE: Could not launch pacat ({e})"))?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(wav_bytes)
                .map_err(|e| format!("Failed writing audio bytes to pacat: {e}"))?;
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("Failed waiting for pacat playback: {e}"))?;

        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("PulseAudio playback failed: {}", stderr.trim()));
        }

        Ok(())
    }
}

pub fn synthesize_piper_wav_blocking(
    base_local_data_dir: &Path,
    text: &str,
) -> Result<Vec<u8>, String> {
    let clean = text.trim();
    if clean.is_empty() {
        return Err("Cannot synthesize empty speech text.".to_string());
    }

    let voice_root = crate::voice_models::voice_pack_root(base_local_data_dir);
    let piper_dir = voice_root.join("piper");
    let piper_bin = voice_root.join(crate::voice_models::PIPER_BINARY_REL_PATH);
    let model_path = piper_dir.join("en_US-lessac-medium.onnx");
    let config_path = piper_dir.join("en_US-lessac-medium.onnx.json");

    if !piper_bin.is_file() || !model_path.is_file() || !config_path.is_file() {
        return Err(
            "Piper neural voice assets are incomplete or missing. Download or repair the Voice Pack in Settings first."
                .to_string(),
        );
    }

    let wav_out_path = std::env::temp_dir().join(format!(
        "bankai-piper-{}.wav",
        uuid::Uuid::new_v4()
    ));

    let mut cmd = Command::new(&piper_bin);
    cmd.current_dir(&piper_dir)
        .arg("--model")
        .arg(&model_path)
        .arg("--config")
        .arg(&config_path)
        .arg("--output_file")
        .arg(&wav_out_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::piped());

    #[cfg(unix)]
    {
        let existing_ld = std::env::var("LD_LIBRARY_PATH").unwrap_or_default();
        let next_ld = if existing_ld.is_empty() {
            piper_dir.to_string_lossy().to_string()
        } else {
            format!("{}:{existing_ld}", piper_dir.display())
        };
        cmd.env("LD_LIBRARY_PATH", next_ld);
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    let mut child = cmd.spawn().map_err(|e| {
        let _ = std::fs::remove_file(&wav_out_path);
        format!("Failed launching Piper TTS binary ({}): {e}", piper_bin.display())
    })?;

    if let Some(mut stdin) = child.stdin.take() {
        let input = format!("{clean}\n");
        if let Err(e) = stdin.write_all(input.as_bytes()) {
            let _ = child.kill();
            let _ = child.wait();
            let _ = std::fs::remove_file(&wav_out_path);
            return Err(format!("Failed sending text to Piper stdin: {e}"));
        }
    }

    let output = child.wait_with_output().map_err(|e| {
        let _ = std::fs::remove_file(&wav_out_path);
        format!("Failed waiting for Piper synthesis: {e}")
    })?;

    if !output.status.success() {
        let _ = std::fs::remove_file(&wav_out_path);
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("Piper TTS failed: {}", stderr.trim()));
    }

    let wav_bytes = std::fs::read(&wav_out_path).map_err(|e| {
        let _ = std::fs::remove_file(&wav_out_path);
        format!("Failed reading synthesized Piper WAV output: {e}")
    });
    let _ = std::fs::remove_file(&wav_out_path);

    let wav_bytes = wav_bytes?;
    if wav_bytes.len() < 44 {
        return Err("Piper produced an empty or invalid WAV output.".to_string());
    }
    Ok(wav_bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_s16le_pcm_to_normalized_f32_and_calculates_rms() {
        // [+16384 (~0.5), -16384 (~-0.5)]
        let mut raw = Vec::new();
        raw.extend_from_slice(&16384i16.to_le_bytes());
        raw.extend_from_slice(&(-16384i16).to_le_bytes());

        let (samples, rms) = s16le_bytes_to_f32_and_rms(&raw);
        assert_eq!(samples.len(), 2);
        assert!((samples[0] - 0.5).abs() < 0.001);
        assert!((samples[1] + 0.5).abs() < 0.001);
        assert!((rms - 0.5).abs() < 0.001);
    }

    #[test]
    fn encodes_valid_riff_wav_header_for_16k_mono_pcm() {
        let samples = vec![0.0_f32, 0.5, -0.5, 1.0];
        let wav = encode_mono_16k_wav(&samples);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + samples.len() * 2);
    }

    #[test]
    fn piper_synthesis_rejects_empty_text_or_missing_assets_cleanly() {
        let base = std::env::temp_dir().join(format!("bankai-piper-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&base).unwrap();

        assert!(synthesize_piper_wav_blocking(&base, "   ").is_err());
        let missing_err = synthesize_piper_wav_blocking(&base, "Hello Bankai").unwrap_err();
        assert!(missing_err.contains("incomplete or missing"));

        let _ = std::fs::remove_dir_all(&base);
    }
}
