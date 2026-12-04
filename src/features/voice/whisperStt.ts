import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import {
  enumerateAudioDevices,
  resolveAudioInputConstraint,
  SttEngine,
  SttListenOptions,
} from './audioPipeline';
import { transcribeWithWhisperWorker } from './neuralWorkerClient';

export type WhisperTranscribeFn = (
  pcm16k: Float32Array,
  onStage?: (stage: string) => void
) => Promise<string>;

export interface PcmCaptureSession {
  stop: () => void;
}

export interface PcmCaptureRequest {
  inputDeviceId?: string;
  onSamples16k: (chunk: Float32Array, rms?: number) => void;
  onError?: (message: string) => void;
}

export type PcmCaptureStarter = (req: PcmCaptureRequest) => Promise<PcmCaptureSession>;

/**
 * Downsamples mono PCM samples from any host AudioContext sampleRate to Whisper's 16,000 Hz target.
 */
export function downsampleTo16kHz(samples: Float32Array, sourceSampleRate: number): Float32Array {
  if (samples.length === 0 || sourceSampleRate <= 0) {
    return new Float32Array(0);
  }
  if (sourceSampleRate === 16000) {
    return new Float32Array(samples);
  }

  const ratio = sourceSampleRate / 16000;
  const outputLength = Math.max(1, Math.round(samples.length / ratio));
  const result = new Float32Array(outputLength);

  let offsetResult = 0;
  let offsetBuffer = 0;
  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(samples.length, Math.round((offsetResult + 1) * ratio));
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      accum += samples[i];
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : samples[Math.min(offsetBuffer, samples.length - 1)];
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }

  return result;
}

export function computeFrameRms(frame: Float32Array): number {
  if (frame.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < frame.length; i += 1) {
    sum += frame[i] * frame[i];
  }
  return Math.sqrt(sum / frame.length);
}

export interface VadSegmenterOptions {
  sampleRate?: number;
  speechThreshold?: number;
  minSpeechMs?: number;
  silenceCommitMs?: number;
  onSpeechStart?: () => void;
  onUtterance: (pcm: Float32Array) => void;
}

/**
 * Energy-based Voice Activity Detector that groups spoken 16kHz PCM chunks into
 * complete utterances cleanly delimited by silence pauses or explicit flush().
 */
export function createVadSegmenter(options: VadSegmenterOptions) {
  const sampleRate = options.sampleRate ?? 16000;
  const speechThreshold = options.speechThreshold ?? 0.015;
  const minSpeechSamples = Math.round(((options.minSpeechMs ?? 300) / 1000) * sampleRate);
  const silenceCommitSamples = Math.round(((options.silenceCommitMs ?? 850) / 1000) * sampleRate);

  let buffers: Float32Array[] = [];
  let totalBufferedSamples = 0;
  let trailingSilenceSamples = 0;
  let speechDetected = false;

  const mergeAndReset = (): Float32Array | null => {
    if (!speechDetected || totalBufferedSamples < minSpeechSamples) {
      buffers = [];
      totalBufferedSamples = 0;
      trailingSilenceSamples = 0;
      speechDetected = false;
      return null;
    }

    const merged = new Float32Array(totalBufferedSamples);
    let offset = 0;
    for (const buf of buffers) {
      merged.set(buf, offset);
      offset += buf.length;
    }

    buffers = [];
    totalBufferedSamples = 0;
    trailingSilenceSamples = 0;
    speechDetected = false;
    return merged;
  };

  return {
    push(chunk: Float32Array): void {
      if (chunk.length === 0) return;
      const rms = computeFrameRms(chunk);

      if (rms >= speechThreshold) {
        if (!speechDetected) {
          options.onSpeechStart?.();
        }
        speechDetected = true;
        trailingSilenceSamples = 0;
        buffers.push(chunk);
        totalBufferedSamples += chunk.length;
        return;
      }

      if (speechDetected) {
        buffers.push(chunk);
        totalBufferedSamples += chunk.length;
        trailingSilenceSamples += chunk.length;
        if (trailingSilenceSamples >= silenceCommitSamples) {
          const utterance = mergeAndReset();
          if (utterance) {
            options.onUtterance(utterance);
          }
        }
      }
    },
    flush(): void {
      const utterance = mergeAndReset();
      if (utterance) {
        options.onUtterance(utterance);
      }
    },
    reset(): void {
      buffers = [];
      totalBufferedSamples = 0;
      trailingSilenceSamples = 0;
      speechDetected = false;
    },
  };
}

async function startBrowserPcmCapture(req: PcmCaptureRequest): Promise<PcmCaptureSession> {
  if (typeof navigator === 'undefined' || typeof navigator.mediaDevices?.getUserMedia !== 'function') {
    throw new Error('Audio capture API is unavailable in this environment.');
  }

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (!AudioCtx) {
    throw new Error('Web Audio AudioContext is unavailable in this environment.');
  }

  const { inputs } = await enumerateAudioDevices();
  const constraint = resolveAudioInputConstraint(req.inputDeviceId, inputs);
  const stream = await navigator.mediaDevices.getUserMedia(constraint);

  const audioCtx = new AudioCtx();
  const source = audioCtx.createMediaStreamSource(stream);
  const processor = audioCtx.createScriptProcessor(4096, 1, 1);
  // Route through a muted GainNode(0) so ScriptProcessor runs without speaker feedback.
  const silentGain = audioCtx.createGain();
  silentGain.gain.value = 0;

  processor.onaudioprocess = (ev: AudioProcessingEvent) => {
    const channelData = ev.inputBuffer.getChannelData(0);
    const pcm16k = downsampleTo16kHz(channelData, audioCtx.sampleRate);
    req.onSamples16k(pcm16k);
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(audioCtx.destination);

  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      try {
        processor.disconnect();
        silentGain.disconnect();
        source.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      void audioCtx.close().catch(() => {});
      stream.getTracks().forEach((t) => t.stop());
    },
  };
}

async function startNativeOrBrowserPcmCapture(req: PcmCaptureRequest): Promise<PcmCaptureSession> {
  if (isTauriRuntime()) {
    let unlistenChunk: (() => void) | null = null;
    let unlistenErr: (() => void) | null = null;

    try {
      unlistenChunk = await backendApi.onNativeMicAudio((ev) => {
        if (ev?.samples?.length) {
          req.onSamples16k(new Float32Array(ev.samples), ev.rms);
        }
      });
      unlistenErr = await backendApi.onNativeMicError((ev) => {
        if (ev?.message) {
          req.onError?.(ev.message);
        }
      });
      await backendApi.startNativeMicCapture(req.inputDeviceId);

      let stopped = false;
      return {
        stop() {
          if (stopped) return;
          stopped = true;
          unlistenChunk?.();
          unlistenErr?.();
          void backendApi.stopNativeMicCapture().catch(() => {});
        },
      };
    } catch (err: unknown) {
      unlistenChunk?.();
      unlistenErr?.();
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('NATIVE_CAPTURE_UNAVAILABLE')) {
        throw err;
      }
      // Fall back to WebView getUserMedia capture cleanly on Windows/macOS
    }
  }

  return startBrowserPcmCapture(req);
}

function normalizeWhisperTranscript(raw: string): string {
  return raw
    .replace(/\[BLANK_AUDIO\]/gi, '')
    .replace(/\(silence\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface WhisperSttConfig {
  isPackReady: () => boolean;
  transcribe?: WhisperTranscribeFn;
  startAudioCapture?: PcmCaptureStarter;
}

/**
 * Local offline STT engine backed by downloaded Whisper tiny.en ONNX weights.
 * Prefers direct PulseAudio capture inside Linux/WSL Tauri (bypassing WebKitGTK GStreamer)
 * and falls back cleanly to Web Audio capture on Windows/macOS.
 */
export function createWhisperSttEngine(config: WhisperSttConfig): SttEngine {
  const transcribe = config.transcribe ?? transcribeWithWhisperWorker;
  const startAudioCapture = config.startAudioCapture ?? startNativeOrBrowserPcmCapture;

  let activeCapture: PcmCaptureSession | null = null;
  let activeVad: ReturnType<typeof createVadSegmenter> | null = null;
  let activeOptions: SttListenOptions | null = null;
  let stopping = false;

  return {
    id: 'whisper-local',
    label: 'Whisper Local Offline STT',
    isAvailable(): boolean {
      const hasMic =
        Boolean(config.startAudioCapture) ||
        isTauriRuntime() ||
        (typeof navigator !== 'undefined' && typeof navigator.mediaDevices?.getUserMedia === 'function');
      return config.isPackReady() && hasMic;
    },
    async start(options: SttListenOptions): Promise<boolean> {
      if (!this.isAvailable()) return false;
      this.stop();

      stopping = false;
      const sessionOptions = options;
      activeOptions = sessionOptions;

      const vad = createVadSegmenter({
        onSpeechStart: () => {
          sessionOptions.onStateChange?.('speech-detected', 'Speech detected — recording...');
        },
        onUtterance: (pcm) => {
          sessionOptions.onStateChange?.('transcribing', 'Transcribing with Whisper...');
          void transcribe(pcm, (stage) => sessionOptions.onStateChange?.('transcribing', stage))
            .then((rawText) => {
              const text = normalizeWhisperTranscript(rawText);
              sessionOptions.onStateChange?.('listening', 'Listening for speech...');
              if (text) {
                sessionOptions.onFinal?.(text);
              }
            })
            .catch((err: unknown) => {
              sessionOptions.onStateChange?.('listening');
              sessionOptions.onError?.(
                err instanceof Error ? err.message : 'Whisper transcription failed.'
              );
            });
        },
      });
      activeVad = vad;

      try {
        activeCapture = await startAudioCapture({
          inputDeviceId: options.inputDeviceId,
          onSamples16k: (chunk, nativeRms) => {
            if (sessionOptions.onLevel) {
              const rms = typeof nativeRms === 'number' ? nativeRms : computeFrameRms(chunk);
              sessionOptions.onLevel(Math.min(1, Number((rms * 2.5).toFixed(3))));
            }
            vad.push(chunk);
          },
          onError: (msg) => sessionOptions.onError?.(msg),
        });
        sessionOptions.onStateChange?.('listening', 'Listening for speech...');
        return true;
      } catch (err: unknown) {
        vad.reset();
        activeVad = null;
        options.onError?.(err instanceof Error ? err.message : 'Unable to capture microphone.');
        options.onEnd?.();
        return false;
      }
    },
    stop(): void {
      if (stopping) return;
      stopping = true;
      if (activeCapture) {
        activeCapture.stop();
        activeCapture = null;
      }
      if (activeVad) {
        activeVad.flush();
        activeVad = null;
      }
      const prevOptions = activeOptions;
      activeOptions = null;
      prevOptions?.onEnd?.();
    },
  };
}
