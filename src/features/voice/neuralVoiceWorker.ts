import { KokoroTTS, env as kokoroEnv } from 'kokoro-js';
import { env, pipeline } from '@huggingface/transformers';

const KOKORO_PREFIX = 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/';
const WHISPER_PREFIX = 'https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/';

function mapUrlToAssetPath(rawUrl: string): string | null {
  if (rawUrl.startsWith(KOKORO_PREFIX)) {
    return `kokoro/${rawUrl.slice(KOKORO_PREFIX.length)}`;
  }
  if (rawUrl.startsWith(WHISPER_PREFIX)) {
    return `whisper/${rawUrl.slice(WHISPER_PREFIX.length)}`;
  }
  return null;
}

let cacheReqSeq = 0;
const pendingCacheRequests = new Map<
  number,
  { resolve: (bytes: Uint8Array | null) => void; reject: (err: Error) => void }
>();

function fetchCachedAssetFromMain(relativePath: string): Promise<Uint8Array | null> {
  return new Promise((resolve, reject) => {
    const id = ++cacheReqSeq;
    pendingCacheRequests.set(id, { resolve, reject });
    self.postMessage({ type: 'cache-lookup', id, relativePath });
  });
}

function buildCachedResponse(url: string, bytes: Uint8Array): Response {
  const contentType = url.endsWith('.json')
    ? 'application/json'
    : url.endsWith('.txt')
    ? 'text/plain'
    : 'application/octet-stream';
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Response(copy.buffer, {
    status: 200,
    headers: { 'Content-Type': contentType },
  });
}

// Intercept worker fetch() too so kokoro-js voice bins (voices/af_heart.bin) load directly
// from Tauri's Rust cache without network requests when downloaded locally.
const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const assetPath = mapUrlToAssetPath(url);
  if (assetPath) {
    try {
      const bytes = await fetchCachedAssetFromMain(assetPath);
      if (bytes && bytes.byteLength > 0) {
        return buildCachedResponse(url, bytes);
      }
    } catch {
      // Fall back to network if local lookup fails
    }
  }
  return nativeFetch(input, init);
};

// Route Transformers.js ONNX + tokenizer lookups to Tauri's app_local_data_dir voice cache.
const envRecord = env as unknown as Record<string, unknown>;
envRecord.allowLocalModels = false;
envRecord.useBrowserCache = true;
envRecord.useCustomCache = true;
envRecord.customCache = {
  async match(request: string | URL | Request): Promise<Response | undefined> {
    const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
    const assetPath = mapUrlToAssetPath(url);
    if (!assetPath) return undefined;

    try {
      const bytes = await fetchCachedAssetFromMain(assetPath);
      if (!bytes || bytes.byteLength === 0) {
        return undefined;
      }
      return buildCachedResponse(url, bytes);
    } catch {
      return undefined;
    }
  },
  async put(): Promise<void> {
    // Voice cache is managed atomically by Rust voice_models.rs
  },
};

// Configure single-threaded local ONNX Runtime WASM inside /ort/ on BOTH transformers.js
// and kokoro-js's bundled onnxruntime-web so neither fetches CDN WASM or spawns pthread workers.
const ortOrigin =
  typeof self !== 'undefined' &&
  typeof self.location?.origin === 'string' &&
  self.location.origin.startsWith('http')
    ? self.location.origin
    : '';
const ortWasmPaths = `${ortOrigin}/ort/`;

kokoroEnv.wasmPaths = ortWasmPaths;

const onnxBackend = (envRecord.backends as { onnx?: { wasm?: Record<string, unknown> } })?.onnx;
if (onnxBackend?.wasm) {
  onnxBackend.wasm.wasmPaths = ortWasmPaths;
  onnxBackend.wasm.numThreads = 1;
  onnxBackend.wasm.proxy = false;
}

let kokoroInstance: Awaited<ReturnType<typeof KokoroTTS.from_pretrained>> | null = null;
let kokoroLoadPromise: Promise<Awaited<ReturnType<typeof KokoroTTS.from_pretrained>>> | null = null;

type AsrCallable = (audio: Float32Array, options?: Record<string, unknown>) => Promise<{ text?: string }>;
let whisperInstance: AsrCallable | null = null;
let whisperLoadPromise: Promise<AsrCallable> | null = null;

async function ensureKokoro(jobId?: number) {
  if (kokoroInstance) return kokoroInstance;
  if (!kokoroLoadPromise) {
    if (typeof jobId === 'number') {
      self.postMessage({ type: 'stage', id: jobId, stage: 'Loading Kokoro-82M ONNX & voices...' });
    }
    kokoroLoadPromise = KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: any) => {
        if (typeof jobId === 'number' && info?.file) {
          self.postMessage({
            type: 'stage',
            id: jobId,
            stage: `Loading Kokoro (${info.file})...`,
          });
        }
      },
    })
      .then((tts) => {
        kokoroInstance = tts;
        return tts;
      })
      .catch((err) => {
        kokoroLoadPromise = null;
        throw err;
      });
  }
  return kokoroLoadPromise;
}

async function ensureWhisper(jobId?: number): Promise<AsrCallable> {
  if (whisperInstance) return whisperInstance;
  if (!whisperLoadPromise) {
    if (typeof jobId === 'number') {
      self.postMessage({ type: 'stage', id: jobId, stage: 'Loading Whisper tiny.en ONNX...' });
    }
    whisperLoadPromise = pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: any) => {
        if (typeof jobId === 'number' && info?.file) {
          self.postMessage({
            type: 'stage',
            id: jobId,
            stage: `Loading Whisper (${info.file})...`,
          });
        }
      },
    } as Record<string, unknown>)
      .then((fn) => {
        whisperInstance = fn as unknown as AsrCallable;
        return whisperInstance;
      })
      .catch((err) => {
        whisperLoadPromise = null;
        throw err;
      });
  }
  return whisperLoadPromise;
}

self.onmessage = async (event: MessageEvent<any>) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'cache-response') {
    const entry = pendingCacheRequests.get(data.id);
    if (!entry) return;
    pendingCacheRequests.delete(data.id);
    if (data.error) {
      entry.reject(new Error(data.error));
    } else if (data.buffer instanceof ArrayBuffer) {
      entry.resolve(new Uint8Array(data.buffer));
    } else {
      entry.resolve(null);
    }
    return;
  }

  if (data.type === 'synthesize') {
    try {
      const tts = await ensureKokoro(data.id);
      self.postMessage({ type: 'stage', id: data.id, stage: 'Synthesizing neural speech...' });
      const audio = await tts.generate(String(data.text || ''), {
        voice: (data.voice || 'af_heart') as any,
      });
      const blob = audio.toBlob();
      const buffer = await blob.arrayBuffer();
      self.postMessage(
        { type: 'synthesize-result', id: data.id, wavBuffer: buffer },
        { transfer: [buffer] }
      );
    } catch (err: unknown) {
      self.postMessage({
        type: 'synthesize-error',
        id: data.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (data.type === 'transcribe') {
    try {
      const transcriber = await ensureWhisper(data.id);
      self.postMessage({ type: 'stage', id: data.id, stage: 'Running Whisper transcription...' });
      const pcm = data.pcm16k instanceof Float32Array ? data.pcm16k : new Float32Array(data.pcm16k || []);
      const result = await transcriber(pcm);
      self.postMessage({
        type: 'transcribe-result',
        id: data.id,
        text: typeof result?.text === 'string' ? result.text.trim() : '',
      });
    } catch (err: unknown) {
      self.postMessage({
        type: 'transcribe-error',
        id: data.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
};
