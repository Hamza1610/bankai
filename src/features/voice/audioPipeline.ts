/**
 * Pluggable audio device routing, microphone RMS metering, push-to-talk matching,
 * and TTS/STT engine abstractions for Bankai Phase 5.4.
 *
 * Designed so Stage 5.4a uses zero-download browser Speech APIs while Stage 5.4b
 * drops in downloaded Kokoro-82M ONNX + Whisper engines without changing callers.
 */

export type TtsEngineId = 'piper-local' | 'browser-speech';
export type SttEngineId = 'whisper-local' | 'browser-speech';

export interface EnumeratedAudioDevices {
  inputs: MediaDeviceInfo[];
  outputs: MediaDeviceInfo[];
}

export interface TtsSpeakOptions {
  outputDeviceId?: string;
  rate?: number;
  pitch?: number;
  onStage?: (stage: string) => void;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export interface TtsEngine {
  readonly id: TtsEngineId;
  readonly label: string;
  isAvailable(): boolean;
  speak(text: string, options?: TtsSpeakOptions): void | Promise<void>;
  stop(): void;
}

export type SttRuntimeState = 'listening' | 'speech-detected' | 'transcribing';

export interface SttListenOptions {
  inputDeviceId?: string;
  lang?: string;
  continuous?: boolean;
  interimResults?: boolean;
  onLevel?: (level: number) => void;
  onStateChange?: (state: SttRuntimeState, detail?: string) => void;
  onInterim?: (transcript: string) => void;
  onFinal?: (transcript: string) => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export interface SttEngine {
  readonly id: SttEngineId;
  readonly label: string;
  isAvailable(): boolean;
  start(options: SttListenOptions): Promise<boolean> | boolean;
  stop(): void;
}

export interface MicStreamHandle {
  stream: MediaStream;
  stop: () => void;
}

export interface SpeechQueueController {
  enqueue(text: string): void;
  cancelAll(): void;
  isSpeaking(): boolean;
  setOutputDevice(deviceId?: string): void;
}

export interface SpeechQueueHooks {
  outputDeviceId?: string;
  onQueueStart?: () => void;
  onQueueEnd?: () => void;
  onError?: (message: string) => void;
}

export interface KeyboardEventLike {
  key: string;
  code?: string;
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  target?: EventTarget | null;
}

const DEFAULT_SYSTEM_INPUT = 'System microphone';
const DEFAULT_SYSTEM_OUTPUT = 'System speakers';

function isDefaultDeviceLabel(label: string | undefined, systemDefault: string): boolean {
  if (!label) return true;
  const trimmed = label.trim().toLowerCase();
  return (
    trimmed.length === 0 ||
    trimmed === systemDefault.toLowerCase() ||
    trimmed === `${systemDefault.toLowerCase()} (default)` ||
    trimmed === 'default'
  );
}

/**
 * Enumerates available audio input (microphone) and output (speaker) devices cleanly.
 */
export async function enumerateAudioDevices(): Promise<EnumeratedAudioDevices> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return { inputs: [], outputs: [] };
  }

  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return {
      inputs: devices.filter((d) => d.kind === 'audioinput'),
      outputs: devices.filter((d) => d.kind === 'audiooutput'),
    };
  } catch {
    return { inputs: [], outputs: [] };
  }
}

/**
 * Resolves a stored device name or deviceId against enumerated audio inputs into
 * a MediaStreamConstraints object suitable for navigator.mediaDevices.getUserMedia().
 */
export function resolveAudioInputConstraint(
  preferredDevice?: string,
  availableInputs?: MediaDeviceInfo[]
): MediaStreamConstraints {
  if (isDefaultDeviceLabel(preferredDevice, DEFAULT_SYSTEM_INPUT)) {
    return { audio: true };
  }

  const trimmed = preferredDevice!.trim();
  const matched = availableInputs?.find(
    (d) => d.deviceId === trimmed || (d.label && d.label.trim() === trimmed)
  );

  if (matched) {
    if (!matched.deviceId || matched.deviceId === 'default') {
      return { audio: true };
    }
    return { audio: { deviceId: { exact: matched.deviceId } } };
  }

  // If callers did not pass an enumerated list, assume trimmed is a concrete deviceId.
  if (!availableInputs) {
    return { audio: { deviceId: { exact: trimmed } } };
  }

  return { audio: true };
}

/**
 * Resolves a stored output device preference to its underlying sinkId if present.
 */
export function resolveAudioOutputDeviceId(
  preferredDevice?: string,
  availableOutputs?: MediaDeviceInfo[]
): string | undefined {
  if (isDefaultDeviceLabel(preferredDevice, DEFAULT_SYSTEM_OUTPUT)) {
    return undefined;
  }

  const trimmed = preferredDevice!.trim();
  const matched = availableOutputs?.find(
    (d) => d.deviceId === trimmed || (d.label && d.label.trim() === trimmed)
  );
  if (matched) {
    return matched.deviceId && matched.deviceId !== 'default' ? matched.deviceId : undefined;
  }

  return !availableOutputs ? trimmed : undefined;
}

/**
 * Routes an HTMLMediaElement (e.g., neural TTS <audio> element) to a chosen speaker deviceId.
 */
export async function applyOutputDevice(
  audioEl: HTMLMediaElement & { setSinkId?: (sinkId: string) => Promise<void> },
  outputDeviceId?: string,
  availableOutputs?: MediaDeviceInfo[]
): Promise<boolean> {
  if (!audioEl || typeof audioEl.setSinkId !== 'function') {
    return false;
  }

  const sinkId = resolveAudioOutputDeviceId(outputDeviceId, availableOutputs) ?? '';
  try {
    await audioEl.setSinkId(sinkId);
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens a microphone MediaStream targeting preferredDevice and attaches a Web Audio
 * AnalyserNode to stream normalized RMS volume levels (0.0 - 1.0) to the UI meter.
 */
export async function startMicStream(
  preferredDevice?: string,
  onLevelChange?: (level: number) => void,
  availableInputs?: MediaDeviceInfo[]
): Promise<MicStreamHandle> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('Audio capture API is unavailable in this environment.');
  }

  const inputs =
    availableInputs ??
    (await enumerateAudioDevices()
      .then((res) => res.inputs)
      .catch(() => undefined));
  const constraints = resolveAudioInputConstraint(preferredDevice, inputs);
  const stream = await navigator.mediaDevices.getUserMedia(constraints);

  let audioCtx: AudioContext | null = null;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let stopped = false;

  const AudioCtx =
    typeof window !== 'undefined'
      ? window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      : undefined;

  if (AudioCtx && onLevelChange) {
    try {
      audioCtx = new AudioCtx();
      const source = audioCtx.createMediaStreamSource(stream);
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);

      const samples = new Uint8Array(analyser.fftSize);
      intervalId = setInterval(() => {
        if (stopped) return;
        analyser.getByteTimeDomainData(samples);
        let sumSquares = 0;
        for (let i = 0; i < samples.length; i += 1) {
          const normalized = (samples[i] - 128) / 128;
          sumSquares += normalized * normalized;
        }
        const rms = Math.sqrt(sumSquares / samples.length);
        onLevelChange(Math.min(1, Number((rms * 2.5).toFixed(3))));
      }, 80);
    } catch {
      // AudioContext metering is best-effort; keep raw stream active.
    }
  }

  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (intervalId !== null) {
      clearInterval(intervalId);
      intervalId = null;
    }
    if (audioCtx) {
      void audioCtx.close().catch(() => {});
      audioCtx = null;
    }
    stream.getTracks().forEach((track) => track.stop());
    onLevelChange?.(0);
  };

  return { stream, stop };
}

/**
 * Strips <bankai_action> control tags and noisy markdown syntax before speech output.
 */
export function sanitizeSpeechText(rawText: string): string {
  return rawText
    .replace(/<bankai_action>[\s\S]*?<\/bankai_action>/gi, ' ')
    .replace(/<bankai_tool>[\s\S]*?<\/bankai_tool>/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' code snippet ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/(\*\*|__|\*|_|~~)/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits spoken text into natural sentence-sized chunks for low-latency incremental synthesis.
 */
export function splitIntoSpeechChunks(text: string, maxChunkLength = 260): string[] {
  const clean = sanitizeSpeechText(text);
  if (!clean) return [];

  const sentences = clean.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [clean];
  const chunks: string[] = [];
  let current = '';

  for (const rawSentence of sentences) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (current && current.length + 1 + sentence.length > maxChunkLength) {
      chunks.push(current);
      current = sentence;
    } else {
      current = current ? `${current} ${sentence}` : sentence;
    }
  }

  if (current) {
    chunks.push(current);
  }
  return chunks;
}

function maskIncompleteCodeFence(rawText: string): string {
  const fenceMatches = rawText.match(/```/g);
  if (!fenceMatches || fenceMatches.length % 2 === 0) return rawText;
  const lastFence = rawText.lastIndexOf('```');
  return lastFence >= 0 ? rawText.slice(0, lastFence) : rawText;
}

/**
 * Returns the next unspoken sentence from a growing transcript.
 * Incomplete trailing text (or an unclosed code fence) stays queued until `flush` is true.
 */
export function takeUnspokenSpeech(
  fullText: string,
  spokenLength: number,
  flush: boolean
): { piece: string; spokenLength: number } {
  const sourceText = flush ? fullText : maskIncompleteCodeFence(fullText);
  const maskedTrailingFence = sourceText.length < fullText.length;
  const hadTrailingWhitespace = /\s$/.test(sourceText);
  const clean = sanitizeSpeechText(sourceText);
  const cursor = Math.max(0, Math.min(spokenLength, clean.length));
  const unspoken = clean.slice(cursor);
  if (!unspoken.trim()) {
    return { piece: '', spokenLength: cursor };
  }

  let end = -1;
  if (flush) {
    end = unspoken.length;
  } else {
    for (let i = 0; i < unspoken.length; i += 1) {
      const ch = unspoken[i];
      if (ch === '.' || ch === '!' || ch === '?') {
        const next = unspoken[i + 1];
        if (next && /\s/.test(next)) {
          end = i + 1;
        } else if (
          (next === '"' || next === "'" || next === ')' || next === ']') &&
          unspoken[i + 2] &&
          /\s/.test(unspoken[i + 2])
        ) {
          end = i + 2;
        } else if (
          !next &&
          (maskedTrailingFence || hadTrailingWhitespace)
        ) {
          end = i + 1;
        }
      }
    }
  }

  if (end <= 0) {
    return { piece: '', spokenLength: cursor };
  }

  const piece = unspoken.slice(0, end).trim();
  return {
    piece,
    spokenLength: cursor + end,
  };
}

/**
 * Zero-download fallback TTS engine backed by the host WebView's speechSynthesis API.
 */
export function createBrowserSpeechTts(): TtsEngine {
  let activeGeneration = 0;

  return {
    id: 'browser-speech',
    label: 'System Speech Synthesis',
    isAvailable(): boolean {
      return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
    },
    speak(text: string, options?: TtsSpeakOptions): void {
      const clean = sanitizeSpeechText(text);
      if (!clean || !this.isAvailable()) {
        options?.onEnd?.();
        return;
      }

      const gen = ++activeGeneration;
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(clean.slice(0, 500));
        if (typeof options?.rate === 'number') utterance.rate = options.rate;
        if (typeof options?.pitch === 'number') utterance.pitch = options.pitch;

        let settled = false;
        const finish = (cb?: () => void) => {
          if (settled) return;
          settled = true;
          if (gen === activeGeneration) {
            cb?.();
          }
        };

        utterance.onstart = () => {
          if (gen === activeGeneration) {
            options?.onStart?.();
          }
        };
        utterance.onend = () => finish(options?.onEnd);
        utterance.onerror = (ev: SpeechSynthesisErrorEvent) => {
          const errCode = ev?.error || 'speech-error';
          if (errCode !== 'interrupted' && errCode !== 'canceled') {
            options?.onError?.(`Speech playback error: ${errCode}`);
          }
          finish(options?.onEnd);
        };

        window.speechSynthesis.speak(utterance);
        // Some WebViews fire onstart asynchronously or omit it; signal start defensively if absent.
        if (typeof utterance.onstart === 'function') {
          options?.onStart?.();
          utterance.onstart = null;
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : 'Unable to start speech synthesis.';
        options?.onError?.(message);
        options?.onEnd?.();
      }
    },
    stop(): void {
      activeGeneration += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore synthesis cancellation errors
        }
      }
    },
  };
}

const defaultBrowserTts = createBrowserSpeechTts();

/**
 * Speaks cleaned text through the active TTS engine with echo-guard callbacks.
 */
export function speakText(text: string, options?: TtsSpeakOptions, engine: TtsEngine = defaultBrowserTts): void {
  void engine.speak(text, options);
}

/**
 * Immediately stops active TTS playback (barge-in / unmount cleanup).
 */
export function stopSpeaking(engine: TtsEngine = defaultBrowserTts): void {
  engine.stop();
}

/**
 * Manages a sequential queue of sentence chunks for streaming/natural playback with barge-in.
 */
export function createSpeechQueue(
  engine: TtsEngine = defaultBrowserTts,
  hooks: SpeechQueueHooks = {}
): SpeechQueueController {
  const pending: string[] = [];
  let speaking = false;
  let outputDeviceId = hooks.outputDeviceId;
  let queueEpoch = 0;

  const finishQueue = (epoch: number) => {
    if (epoch !== queueEpoch) return;
    if (speaking) {
      speaking = false;
      hooks.onQueueEnd?.();
    }
  };

  const pumpNext = (epoch: number) => {
    if (epoch !== queueEpoch) return;
    if (pending.length === 0) {
      finishQueue(epoch);
      return;
    }

    const nextChunk = pending.shift()!;
    let advanced = false;
    const advance = () => {
      if (advanced || epoch !== queueEpoch) return;
      advanced = true;
      pumpNext(epoch);
    };

    try {
      void Promise.resolve(
        engine.speak(nextChunk, {
          outputDeviceId,
          onEnd: advance,
          onError: (msg) => {
            hooks.onError?.(msg);
            advance();
          },
        })
      ).catch((err: unknown) => {
        hooks.onError?.(err instanceof Error ? err.message : String(err));
        advance();
      });
    } catch (err: unknown) {
      hooks.onError?.(err instanceof Error ? err.message : String(err));
      advance();
    }
  };

  return {
    enqueue(text: string): void {
      const chunks = splitIntoSpeechChunks(text);
      if (chunks.length === 0) return;

      if (!engine.isAvailable()) {
        return;
      }

      pending.push(...chunks);
      if (!speaking) {
        speaking = true;
        const epoch = queueEpoch;
        hooks.onQueueStart?.();
        pumpNext(epoch);
      }
    },
    cancelAll(): void {
      queueEpoch += 1;
      pending.length = 0;
      engine.stop();
      if (speaking) {
        speaking = false;
        hooks.onQueueEnd?.();
      }
    },
    isSpeaking(): boolean {
      return speaking;
    },
    setOutputDevice(deviceId?: string): void {
      outputDeviceId = deviceId;
    },
  };
}

interface SpeechRecognitionCtor {
  new (): {
    continuous: boolean;
    interimResults: boolean;
    lang: string;
    onresult: ((event: any) => void) | null;
    onerror: ((event: any) => void) | null;
    onend: (() => void) | null;
    start: () => void;
    stop: () => void;
  };
}

/**
 * Zero-download fallback STT engine backed by browser SpeechRecognition / webkitSpeechRecognition.
 */
export function createBrowserSpeechStt(): SttEngine {
  let recognition: InstanceType<SpeechRecognitionCtor> | null = null;
  let intentionalStop = false;
  let finishActiveSession: (() => void) | null = null;

  const getCtor = (): SpeechRecognitionCtor | null => {
    if (typeof window === 'undefined') return null;
    return (
      (window as unknown as { SpeechRecognition?: SpeechRecognitionCtor }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: SpeechRecognitionCtor }).webkitSpeechRecognition ||
      null
    );
  };

  return {
    id: 'browser-speech',
    label: 'Browser Speech Recognition',
    isAvailable(): boolean {
      return getCtor() !== null;
    },
    start(options: SttListenOptions): boolean {
      const Ctor = getCtor();
      if (!Ctor) return false;

      this.stop();
      intentionalStop = false;
      const instance = new Ctor();
      let ended = false;
      const finish = () => {
        if (ended) return;
        ended = true;
        if (finishActiveSession === finish) finishActiveSession = null;
        if (recognition === instance) recognition = null;
        options.onEnd?.();
      };
      finishActiveSession = finish;
      instance.continuous = options.continuous ?? false;
      instance.interimResults = options.interimResults ?? true;
      instance.lang = options.lang ?? 'en-US';

      instance.onresult = (event: any) => {
        const results = event?.results;
        if (!results) return;

        let interimBuf = '';
        const startIdx = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        for (let i = startIdx; i < results.length; i += 1) {
          const item = results[i];
          const transcript = item?.[0]?.transcript?.trim();
          if (!transcript) continue;
          if (item.isFinal !== false) {
            options.onFinal?.(transcript);
          } else {
            interimBuf = interimBuf ? `${interimBuf} ${transcript}` : transcript;
          }
        }
        if (interimBuf) {
          options.onInterim?.(interimBuf);
        }
      };

      instance.onerror = (ev: any) => {
        const code = ev?.error || 'permission denied';
        if (intentionalStop && (code === 'aborted' || code === 'no-speech')) {
          return;
        }
        options.onError?.(`Microphone recognition error: ${code}`);
      };

      instance.onend = () => {
        finish();
      };

      recognition = instance;
      instance.start();
      return true;
    },
    stop(): void {
      intentionalStop = true;
      const finish = finishActiveSession;
      finishActiveSession = null;
      if (recognition) {
        try {
          recognition.stop();
        } catch {
          // Ignore stop errors
        }
        recognition = null;
      }
      finish?.();
    },
  };
}

function isEditableEventTarget(target?: EventTarget | null): boolean {
  const el =
    (target && typeof target === 'object' ? (target as HTMLElement) : null) ??
    (typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null);
  if (!el || typeof el.tagName !== 'string') return false;

  const tag = el.tagName.toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
    return true;
  }
  return Boolean(el.isContentEditable);
}

/**
 * Matches keyboard press/release events against Bankai's configured Push-to-Talk shortcuts:
 * 'Hold Space', 'Alt + M', and 'Ctrl + Shift + V'.
 */
export function matchesPushToTalkShortcut(event: KeyboardEventLike, shortcut: string): boolean {
  const normalized = shortcut.trim().toLowerCase();
  const key = (event.key || '').toLowerCase();
  const code = (event.code || '').toLowerCase();

  if (normalized === 'hold space') {
    if (isEditableEventTarget(event.target)) {
      return false;
    }
    return (code === 'space' || key === ' ') && !event.altKey && !event.ctrlKey && !event.metaKey;
  }

  if (normalized === 'alt + m') {
    return Boolean(event.altKey) && (key === 'm' || code === 'keym') && !event.ctrlKey && !event.metaKey;
  }

  if (normalized === 'ctrl + shift + v') {
    return (
      Boolean(event.ctrlKey || event.metaKey) &&
      Boolean(event.shiftKey) &&
      (key === 'v' || code === 'keyv')
    );
  }

  return false;
}

/**
 * Checks whether a keyup event releases the currently configured Push-to-Talk trigger.
 */
export function matchesPushToTalkRelease(event: KeyboardEventLike, shortcut: string): boolean {
  const normalized = shortcut.trim().toLowerCase();
  const key = (event.key || '').toLowerCase();
  const code = (event.code || '').toLowerCase();

  if (normalized === 'hold space') {
    return code === 'space' || key === ' ';
  }
  if (normalized === 'alt + m') {
    return key === 'm' || code === 'keym' || key === 'alt';
  }
  if (normalized === 'ctrl + shift + v') {
    return key === 'v' || code === 'keyv' || key === 'control' || key === 'shift' || key === 'meta';
  }
  return false;
}
