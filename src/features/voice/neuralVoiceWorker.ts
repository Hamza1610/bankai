import { env, pipeline } from '@huggingface/transformers';

function traceWorker(line: string): void {
  self.postMessage({ type: 'trace', line });
}

const WHISPER_PREFIX = 'https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/';

function mapUrlToAssetPath(rawUrl: string): string | null {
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

const nativeFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const assetPath = mapUrlToAssetPath(url);
  if (assetPath) {
    try {
      const bytes = await fetchCachedAssetFromMain(assetPath);
      if (bytes && bytes.byteLength > 0) {
        traceWorker(`worker: fetch HIT -> ${assetPath} (${bytes.byteLength} bytes)`);
        return buildCachedResponse(url, bytes);
      }
      traceWorker(`worker: fetch MISS -> ${assetPath}, falling back to network`);
    } catch {
      traceWorker(`worker: fetch lookup error -> ${assetPath}, falling back to network`);
    }
  } else if (url.includes('/ort/')) {
    traceWorker(`worker: fetch ORT asset -> ${url}`);
  }
  return nativeFetch(input, init);
};

// Route Transformers.js Whisper lookups strictly to Tauri's app_local_data_dir voice cache.
const envRecord = env as unknown as Record<string, unknown>;
envRecord.allowLocalModels = false;
envRecord.useBrowserCache = false;
envRecord.useCustomCache = true;
envRecord.customCache = {
  async match(request: string | URL | Request): Promise<Response | undefined> {
    const url = typeof request === 'string' ? request : request instanceof URL ? request.href : request.url;
    const assetPath = mapUrlToAssetPath(url);
    if (!assetPath) {
      return undefined;
    }

    try {
      const bytes = await fetchCachedAssetFromMain(assetPath);
      if (!bytes || bytes.byteLength === 0) {
        traceWorker(`worker: customCache MISS -> ${assetPath}`);
        return undefined;
      }
      traceWorker(`worker: customCache HIT -> ${assetPath} (${bytes.byteLength} bytes)`);
      return buildCachedResponse(url, bytes);
    } catch {
      return undefined;
    }
  },
  async put(): Promise<void> {
    // Voice cache is managed atomically by Rust voice_models.rs
  },
};

const ortOrigin =
  typeof self !== 'undefined' &&
  typeof self.location?.origin === 'string' &&
  self.location.origin.startsWith('http')
    ? self.location.origin
    : '';
const ortWasmPaths = `${ortOrigin}/ort/`;

const onnxBackend = (envRecord.backends as { onnx?: { wasm?: Record<string, unknown> } })?.onnx;
if (onnxBackend?.wasm) {
  onnxBackend.wasm.wasmPaths = ortWasmPaths;
  onnxBackend.wasm.numThreads = 1;
  onnxBackend.wasm.proxy = false;
}

traceWorker(`worker: Whisper STT initialized (ortWasmPaths=${ortWasmPaths}, numThreads=1)`);

type AsrCallable = (audio: Float32Array, options?: Record<string, unknown>) => Promise<{ text?: string }>;
let whisperInstance: AsrCallable | null = null;
let whisperLoadPromise: Promise<AsrCallable> | null = null;

async function ensureWhisper(jobId?: number): Promise<AsrCallable> {
  if (whisperInstance) return whisperInstance;
  if (!whisperLoadPromise) {
    const t0 = Date.now();
    traceWorker('worker: whisper pipeline start (dtype=q8, device=wasm)');
    if (typeof jobId === 'number') {
      self.postMessage({ type: 'stage', id: jobId, stage: 'Loading Whisper tiny.en ONNX...' });
    }
    whisperLoadPromise = pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny.en', {
      dtype: 'q8',
      device: 'wasm',
      progress_callback: (info: any) => {
        if (info?.status || info?.file) {
          traceWorker(
            `worker: whisper progress status=${info.status ?? ''} file=${info.file ?? ''}`
          );
        }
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
        traceWorker(`worker: whisper pipeline READY in ${Date.now() - t0}ms`);
        whisperInstance = fn as unknown as AsrCallable;
        self.postMessage({ type: 'model-ready', model: 'whisper' });
        return whisperInstance;
      })
      .catch((err) => {
        traceWorker(
          `worker: whisper pipeline FAILED: ${err instanceof Error ? err.message : String(err)}`
        );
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

  if (data.type === 'warmup') {
    try {
      traceWorker(`worker: warmup start job=${data.id} (whisper)`);
      await ensureWhisper(data.id);
      traceWorker(`worker: warmup COMPLETE job=${data.id}`);
      self.postMessage({ type: 'warmup-result', id: data.id });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      traceWorker(`worker: warmup ERROR job=${data.id} -> ${msg}`);
      self.postMessage({ type: 'warmup-error', id: data.id, error: msg });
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
