# 6. Voice Pipeline & Local Neural Voice Pack

Bankai supports full-duplex **Voice Partner** interactions across `Voice Guidance` (continuous loop), `Push-to-Talk`, and `Text-only` modes (`src/features/voice/`), backed by native **Piper TTS** and local **Whisper tiny.en** in Rust + Web Worker threads.

---

## Audio & Voice Architecture

```mermaid
sequenceDiagram
  participant User as Contributor Mic
  participant Cap as Native PulseAudio / Web Audio
  participant STT as Whisper tiny.en (neuralVoiceWorker.ts)
  participant AI as Coordinator & LLM
  participant Q as SpeechQueue (audioPipeline.ts)
  participant TTS as Piper Native Binary (voice_audio.rs)
  participant Spk as PulseAudio / Speakers

  User->>Cap: Speak (Continuous or Hold Push-to-Talk)
  Cap-->>Q: Live RMS telemetry (micLevel)
  Cap->>STT: Finalized 16kHz mono PCM
  STT-->>AI: Transcribed prompt -> submitPromptText
  Note over Cap,AI: Self-Echo Guard pauses mic capture while Partner speaks
  AI->>Q: Streaming text -> sanitizeSpeechText (strips code, <bankai_action>, <bankai_tool>)
  Q->>TTS: Synthesize chunk (en_US-lessac-medium.onnx)
  TTS->>Spk: WAV playback via pacat / WebAudio setSinkId
  Spk-->>Cap: Queue drained -> Re-arms continuous listening
  opt Barge-In ("Stop speaking")
    User->>Q: cancelAll() stops active Piper playback immediately
  end
```

---

## Why Piper Native TTS + Whisper ONNX (Replacing Kokoro WASM)

During initial development, running Kokoro-82M inside browser WebAssembly (`onnxruntime-web` WASM + JS `phonemizer`) inside WebKitGTK took 90–110+ seconds just to initialize and blocked/timed out during phonemization & inference.

Bankai intentionally separates **synthesis** and **recognition**:
1. **Native Piper TTS (`src-tauri/src/voice_audio.rs`)**: Runs the native compiled `piper` binary against `en_US-lessac-medium.onnx` on blocking background threads (`synthesize_piper_wav_blocking`), returning clean WAV bytes over Tauri IPC (`tauri::ipc::Response`) and playing them natively (`play_native_wav_bytes` / `pacat` on Linux) within ~100–300 ms.
2. **Whisper `tiny.en` Quantized ONNX (`neuralVoiceWorker.ts`)**: Runs `@huggingface/transformers` inside a dedicated module Web Worker (`neuralWorkerClient.ts`) serving cached assets locally via custom cache interceptors (`read_voice_model_asset`) so transcription works offline without network stalls.
3. **Browser Web Speech Fallback**: If the local neural voice pack is not downloaded yet, `audioPipeline.ts` degrades cleanly to `createBrowserSpeechTts()` and `createBrowserSpeechStt()` (and `AiPartnerPanel.tsx` exposes pluggable `ttsEngine` / `sttEngine` props for isolated testing).

---

## Voice Pack Lifecycle & Integrity (`voice_models.rs`)

Stored under `<app_local_data_dir>/models/voice/`:
- **Piper runtime + voice**: `piper/piper` (or `piper/piper.exe`), `piper/en_US-lessac-medium.onnx`, `piper/en_US-lessac-medium.onnx.json`.
- **Whisper `tiny.en` assets**: `whisper/config.json`, `generation_config.json`, `preprocessor_config.json`, `tokenizer.json`, `tokenizer_config.json`, `vocab.json`, `merges.txt`, `onnx/encoder_model_quantized.onnx`, `onnx/decoder_model_merged_quantized.onnx`.
- **Verification**: `get_voice_pack_status` checks file existence and SHA-256 hashes recorded in `manifest.json`, reporting `ready`, `missing`, `partial`, or `corrupt`. Users can download, test mic/playback directly in Settings -> Voice Partner, or remove the pack at any time.

---

## Key Speech Pipeline Controls (`audioPipeline.ts`)

- **Speech Sanitization (`sanitizeSpeechText`)**: Strips `<bankai_action>...</bankai_action>`, `<bankai_tool>...</bankai_tool>`, fenced code blocks (replaced with `"code snippet"`), inline backticks, headings, emphasis markers, and Markdown link syntax before TTS playback.
- **Boundary-Safe Streaming Chunking (`takeUnspokenSpeech` & `splitIntoSpeechChunks`)**: Waits for complete sentence boundaries (skipping file-extension dots such as `src/lib.rs` and unclosed code fences) before speaking chunks sequentially.
- **Device Routing & Self-Echo Guard**: Enumerates input mics and output speakers (`setSinkId` when supported), displays live RMS meter bars, pauses capture automatically during TTS playback, and immediately aborts queue playback on barge-in (`Stop speaking`).
- **Push-to-Talk (`matchesPushToTalkShortcut`)**: Supports `Hold Space` and configurable modifier chords (`Alt + M`, etc.) with focus guards so holding `Space` inside a textarea never hijacks typing.
