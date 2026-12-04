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
const RPC_STAGE_TIMEOUT_MS = 45_000;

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

let sharedWorker: Worker | null = null;
let rpcSeq = 0;
const pendingSynthesize = new Map<number, PendingWorkerRpc<Blob>>();
const pendingTranscribe = new Map<number, PendingWorkerRpc<string>>();

function settlePending<T>(map: Map<number, PendingWorkerRpc<T>>, id: number): PendingWorkerRpc<T> | null {
  const entry = map.get(id);
  if (!entry) return null;
  clearTimeout(entry.timer);
  map.delete(id);
  return entry;
}

function failAllPending(err: Error): void {
  for (const [, p] of pendingSynthesize) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  for (const [, p] of pendingTranscribe) {
    clearTimeout(p.timer);
    p.reject(err);
  }
  pendingSynthesize.clear();
  pendingTranscribe.clear();
  if (sharedWorker) {
    try {
      sharedWorker.terminate();
    } catch {
      // Ignore worker teardown error
    }
    sharedWorker = null;
  }
}

function getOrCreateNeuralWorker(): Worker {
  if (sharedWorker) return sharedWorker;
  if (typeof Worker === 'undefined') {
    throw new Error('Web Workers are unavailable in this environment.');
  }

  const worker = new Worker(new URL('./neuralVoiceWorker.ts', import.meta.url), {
    type: 'module',
  });

  worker.onmessage = (event: MessageEvent<any>) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;

    if (msg.type === 'stage') {
      const p = pendingSynthesize.get(msg.id) ?? pendingTranscribe.get(msg.id);
      if (p) {
        p.refreshTimeout();
        p.onStage?.(String(msg.stage || 'Working...'));
      }
      return;
    }

    if (msg.type === 'cache-lookup') {
      const relPath = String(msg.relativePath || '');
      if (!isTauriRuntime()) {
        worker.postMessage({ type: 'cache-response', id: msg.id, buffer: null });
        return;
      }
      void backendApi
        .readVoiceModelAsset(relPath)
        .then((raw) => {
          const buf = raw instanceof ArrayBuffer ? raw : new Uint8Array(raw).buffer;
          worker.postMessage(
            { type: 'cache-response', id: msg.id, buffer: buf },
            [buf]
          );
        })
        .catch(() => {
          worker.postMessage({ type: 'cache-response', id: msg.id, buffer: null });
        });
      return;
    }

    if (msg.type === 'synthesize-result') {
      const pending = settlePending(pendingSynthesize, msg.id);
      if (!pending) return;
      pending.resolve(new Blob([msg.wavBuffer], { type: 'audio/wav' }));
      return;
    }

    if (msg.type === 'synthesize-error') {
      const pending = settlePending(pendingSynthesize, msg.id);
      if (!pending) return;
      pending.reject(new Error(msg.error || 'Kokoro synthesis failed.'));
      return;
    }

    if (msg.type === 'transcribe-result') {
      const pending = settlePending(pendingTranscribe, msg.id);
      if (!pending) return;
      pending.resolve(String(msg.text || ''));
      return;
    }

    if (msg.type === 'transcribe-error') {
      const pending = settlePending(pendingTranscribe, msg.id);
      if (!pending) return;
      pending.reject(new Error(msg.error || 'Whisper transcription failed.'));
    }
  };

  worker.onerror = (ev) => {
    failAllPending(new Error(ev.message || 'Neural voice worker failed to start or crashed.'));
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
      onStage?.('Starting Kokoro worker...');

      const armTimer = () =>
        setTimeout(() => {
          const stale = settlePending(pendingSynthesize, id);
          if (stale) {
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
      onStage?.('Starting Whisper transcription...');

      const armTimer = () =>
        setTimeout(() => {
          const stale = settlePending(pendingTranscribe, id);
          if (stale) {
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
