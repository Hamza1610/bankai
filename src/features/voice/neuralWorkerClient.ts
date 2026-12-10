import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';

interface PendingWorkerRpc<T> {
  resolve: (value: T) => void;
  reject: (err: Error) => void;
  onStage?: (stage: string) => void;
  timer: ReturnType<typeof setTimeout>;
  refreshTimeout: () => void;
}

const KOKORO_URL_PREFIX = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
const WHISPER_URL_PREFIX = 'https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/';
const RPC_STAGE_TIMEOUT_MS = 240_000;

export type VoiceTraceListener = (line: string) => void;
const traceListeners = new Set<VoiceTraceListener>();
const traceHistory: string[] = [];

export function emitVoiceTrace(message: string): void {
  const stamp = new Date().toISOString().slice(11, 23);
  const line = `[${stamp}] ${message}`;
  traceHistory.push(line);
  if (traceHistory.length > 150) {
    traceHistory.shift();
  }
  console.info('[bankai-voice]', line);
  if (isTauriRuntime()) {
    void backendApi.logVoiceDebug(line).catch(() => {});
  }
  for (const listener of traceListeners) {
    try {
      listener(line);
    } catch {
      // Ignore UI subscriber error
    }
  }
}

export function subscribeVoiceTrace(listener: VoiceTraceListener): () => void {
  traceListeners.add(listener);
  return () => {
    traceListeners.delete(listener);
  };
}

export function getVoiceTraceHistory(): string[] {
  return [...traceHistory];
}

export function clearVoiceTraceHistory(): void {
  traceHistory.length = 0;
}

/**
 * Maps a Hugging Face hub download URL to Bankai's app_local_data_dir/models/voice/ relative key.
 */
export function mapHuggingFaceUrlToVoiceAsset(url: string): string | null {
  if (url.startsWith(KOKORO_URL_PREFIX)) {
    return `kokoro/${url.slice(KOKORO_URL_PREFIX.length)}`;
  }
  if (url.startsWith(WHISPER_URL_PREFIX)) {
    return `whisper/${url.slice(WHISPER_URL_PREFIX.length)}`;
  }
  return null;
}

export interface NeuralModelReadiness {
  whisperReady: boolean;
  kokoroReady: boolean;
}

export type NeuralReadinessListener = (state: NeuralModelReadiness) => void;

let sharedWorker: Worker | null = null;
let rpcSeq = 0;
let whisperReady = false;
let kokoroReady = false;
let warmupInFlight: Promise<void> | null = null;
const readinessListeners = new Set<NeuralReadinessListener>();
const pendingSynthesize = new Map<number, PendingWorkerRpc<Blob>>();
const pendingTranscribe = new Map<number, PendingWorkerRpc<string>>();
const pendingWarmup = new Map<number, PendingWorkerRpc<void>>();

function notifyReadiness(): void {
  const snapshot: NeuralModelReadiness = { whisperReady, kokoroReady };
  for (const listener of readinessListeners) {
    try {
      listener(snapshot);
    } catch {
      // Ignore UI subscriber error
    }
  }
}

export function isKokoroModelReady(): boolean {
  return kokoroReady;
}

export function isWhisperModelReady(): boolean {
  return whisperReady;
}

export function subscribeNeuralModelReadiness(listener: NeuralReadinessListener): () => void {
  readinessListeners.add(listener);
  return () => {
    readinessListeners.delete(listener);
  };
}

function settlePending<T>(map: Map<number, PendingWorkerRpc<T>>, id: number): PendingWorkerRpc<T> | null {
  const entry = map.get(id);
  if (!entry) return null;
  clearTimeout(entry.timer);
  map.delete(id);
  return entry;
}

function failAllPending(err: Error): void {
  emitVoiceTrace(`worker error/terminated: ${err.message}`);
  for (const [, p] of pendingSynthesize) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  for (const [, p] of pendingTranscribe) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  for (const [, p] of pendingWarmup) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  pendingSynthesize.clear();
  pendingTranscribe.clear();
  pendingWarmup.clear();
  warmupInFlight = null;
  if (whisperReady || kokoroReady) {
    whisperReady = false;
    kokoroReady = false;
    notifyReadiness();
  }
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // Ignore worker teardown error
    }
    sharedWorker = null;
  }
}

export function disposeNeuralVoiceWorker(): void {
  if (!sharedWorker && !whisperReady && !kokoroReady && !warmupInFlight) {
    return;
  }
  failAllPending(new Error('Neural voice worker disposed.'));
}

function getOrCreateNeuralWorker(): Worker {
  if (sharedWorker) return sharedWorker;
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are unavailable in this environment.');
  }

  emitVoiceTrace('client: spawning module WebWorker ./neuralVoiceWorker.ts');
  const worker = new Worker(new URL('./neuralVoiceWorker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'trace') {
      emitVoiceTrace(String(msg.line || ''));
      return;
    }

    if (msg.type === 'stage') {
      const stageText = String(msg.stage || 'Working...');
      emitVoiceTrace(`stage[job=${msg.id}]: ${stageText}`);
      const p =
        pendingSynthesize.get(msg.id) ??
        pendingTranscribe.get(msg.id) ??
        pendingWarmup.get(msg.id);
      if (p) {
        p.refreshTimeout();
        p.onStage?.(stageText);
      }
      if (pendingWarmup.has(msg.id)) {
        for (const synth of pendingSynthesize.values()) {
          synth.refreshTimeout();
          synth.onStage?.(stageText);
        }
        for (const trans of pendingTranscribe.values()) {
          trans.refreshTimeout();
          trans.onStage?.(stageText);
        }
      }
      return;
    }

    if (msg.type === 'model-ready') {
      if (msg.model === 'whisper' && !whisperReady) {
        whisperReady = true;
        notifyReadiness();
      } else if (msg.model === 'kokoro' && !kokoroReady) {
        kokoroReady = true;
        notifyReadiness();
      }
      return;
    }

    if (msg.type === 'cache-lookup') {
      const relPath = String(msg.relativePath || '');
      const t0 = Date.now();
      emitVoiceTrace(`client: cache-lookup start -> ${relPath}`);
      if (!isTauriRuntime()) {
        worker.postMessage({ type: 'cache-response', id: msg.id, buffer: null });
        return;
      }
      void backendApi
        .readVoiceModelAsset(relPath)
        .then((raw) => {
          const buf = raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).buffer;
          emitVoiceTrace(
            `client: cache-lookup ok -> ${relPath} (${buf.byteLength} bytes in ${Date.now() - t0}ms)`
          );
          if (relPath.endsWith('.onnx')) {
            for (const p of pendingSynthesize.values()) {
              p.refreshTimeout();
              p.onStage?.('Compiling Kokoro-82M ONNX WASM graph (first load takes ~2 min)...');
            }
            for (const p of pendingTranscribe.values()) {
              p.refreshTimeout();
            }
            for (const p of pendingWarmup.values()) {
              p.refreshTimeout();
              p.onStage?.('Compiling Kokoro-82M ONNX WASM graph (first load takes ~2 min)...');
            }
          }
          worker.postMessage(
            { type: 'cache-response', id: msg.id, buffer: buf },
            [buf]
          );
        })
        .catch((err) => {
          emitVoiceTrace(
            `client: cache-lookup MISS -> ${relPath} (${err instanceof Error ? err.message : String(err)})`
          );
          worker.postMessage({ type: 'cache-response', id: msg.id, buffer: null });
        });
      return;
    }

    if (msg.type === 'synthesize-result') {
      const pending = settlePending(pendingSynthesize, msg.id);
      if (!pending) return;
      const bytes = msg.wavBuffer?.byteLength ?? 0;
      emitVoiceTrace(`client: synthesize-result job=${msg.id} (${bytes} bytes WAV)`);
      pending.resolve(new Blob([msg.wavBuffer], { type: 'audio/wav' }));
      return;
    }

    if (msg.type === 'synthesize-error') {
      const pending = settlePending(pendingSynthesize, msg.id);
      if (!pending) return;
      emitVoiceTrace(`client: synthesize-error job=${msg.id} -> ${msg.error}`);
      pending.reject(new Error(msg.error || 'Kokoro synthesis failed.'));
      return;
    }

    if (msg.type === 'transcribe-result') {
      const pending = settlePending(pendingTranscribe, msg.id);
      if (!pending) return;
      emitVoiceTrace(`client: transcribe-result job=${msg.id} -> "${String(msg.text || '')}"`);
      pending.resolve(String(msg.text || ''));
      return;
    }

    if (msg.type === 'transcribe-error') {
      const pending = settlePending(pendingTranscribe, msg.id);
      if (!pending) return;
      emitVoiceTrace(`client: transcribe-error job=${msg.id} -> ${msg.error}`);
      pending.reject(new Error(msg.error || 'Whisper transcription failed.'));
      return;
    }

    if (msg.type === 'warmup-result') {
      const pending = settlePending(pendingWarmup, msg.id);
      if (!pending) return;
      emitVoiceTrace(`client: warmup-result job=${msg.id}`);
      pending.resolve();
      return;
    }

    if (msg.type === 'warmup-error') {
      const pending = settlePending(pendingWarmup, msg.id);
      if (!pending) return;
      emitVoiceTrace(`client: warmup-error job=${msg.id} -> ${msg.error}`);
      pending.reject(new Error(msg.error || 'Neural voice warmup failed.'));
    }
  };

  worker.onerror = (ev) => {
    const detail = `${ev.message || 'script error'} (${ev.filename || 'unknown'}:${ev.lineno || 0})`;
    failAllPending(new Error(`Neural voice worker crashed: ${detail}`));
  };

  worker.onmessageerror = () => {
    failAllPending(new Error('Neural voice worker message serialization error.'));
  };

  sharedWorker = worker;
  return worker;
}

export function synthesizeWithKokoroWorker(
  text: string,
  voice = 'af_heart',
  onStage?: (stage: string) => void
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    try {
      const worker = getOrCreateNeuralWorker();
      const id = ++rpcSeq;
      emitVoiceTrace(`client: dispatch synthesize job=${id} chars=${text.length}`);
      onStage?.('Starting Kokoro worker...');

      const armTimer = () =>
        setTimeout(() => {
          const stale = settlePending(pendingSynthesize, id);
          if (stale) {
            emitVoiceTrace(`client: TIMEOUT synthesize job=${id} after ${RPC_STAGE_TIMEOUT_MS}ms`);
            stale.reject(
              new Error('Kokoro voice synthesis timed out waiting for ONNX WASM worker.')
            );
          }
        }, RPC_STAGE_TIMEOUT_MS);

      const entry: PendingWorkerRpc<Blob> = {
        resolve,
        reject,
        onStage,
        timer: armTimer(),
        refreshTimeout: () => {
          clearTimeout(entry.timer);
          entry.timer = armTimer();
        },
      };
      pendingSynthesize.set(id, entry);
      worker.postMessage({ type: 'synthesize', id, text, voice });
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export function transcribeWithWhisperWorker(
  pcm16k: Float32Array,
  onStage?: (stage: string) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    try {
      const worker = getOrCreateNeuralWorker();
      const id = ++rpcSeq;
      emitVoiceTrace(`client: dispatch transcribe job=${id} samples=${pcm16k.length}`);
      onStage?.('Starting Whisper transcription...');

      const armTimer = () =>
        setTimeout(() => {
          const stale = settlePending(pendingTranscribe, id);
          if (stale) {
            emitVoiceTrace(`client: TIMEOUT transcribe job=${id} after ${RPC_STAGE_TIMEOUT_MS}ms`);
            stale.reject(
              new Error('Whisper transcription timed out waiting for ONNX WASM worker.')
            );
          }
        }, RPC_STAGE_TIMEOUT_MS);

      const entry: PendingWorkerRpc<string> = {
        resolve,
        reject,
        onStage,
        timer: armTimer(),
        refreshTimeout: () => {
          clearTimeout(entry.timer);
          entry.timer = armTimer();
        },
      };
      pendingTranscribe.set(id, entry);
      const copy = new Float32Array(pcm16k);
      worker.postMessage({ type: 'transcribe', id, pcm16k: copy }, [copy.buffer]);
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

export function warmupNeuralVoiceWorker(onStage?: (stage: string) => void): Promise<void> {
  if (kokoroReady && whisperReady) {
    return Promise.resolve();
  }
  if (typeof Worker === 'undefined') {
    return Promise.resolve();
  }
  if (warmupInFlight) {
    return warmupInFlight;
  }

  warmupInFlight = new Promise<void>((resolve, reject) => {
    try {
      const worker = getOrCreateNeuralWorker();
      const id = ++rpcSeq;
      emitVoiceTrace(`client: dispatch warmup job=${id}`);
      onStage?.('Warming up Whisper & Kokoro neural voice...');

      const armTimer = () =>
        setTimeout(() => {
          const stale = settlePending(pendingWarmup, id);
          if (stale) {
            emitVoiceTrace(`client: TIMEOUT warmup job=${id} after ${RPC_STAGE_TIMEOUT_MS}ms`);
            stale.reject(new Error('Neural voice warmup timed out waiting for ONNX WASM worker.'));
          }
        }, RPC_STAGE_TIMEOUT_MS);

      const entry: PendingWorkerRpc<void> = {
        resolve,
        reject,
        onStage,
        timer: armTimer(),
        refreshTimeout: () => {
          clearTimeout(entry.timer);
          entry.timer = armTimer();
        },
      };
      pendingWarmup.set(id, entry);
      worker.postMessage({ type: 'warmup', id });
    } catch (err) {
      reject(err instanceof Error ? err : new Error(String(err)));
    }
  }).finally(() => {
    warmupInFlight = null;
  });

  return warmupInFlight;
}
