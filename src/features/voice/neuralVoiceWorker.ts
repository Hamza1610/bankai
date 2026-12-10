import { env, pipeline } from '@huggingface/transformers';

function traceWorker(line: string): void {
  self.postMessage({ type: 'trace', line });
}

// Install ReadableStream async-iterator polyfill BEFORE dynamically importing kokoro-js/phonemizer.
// WebKitGTK WebWorkers can lack ReadableStream.prototype[Symbol.asyncIterator], causing phonemizer's
// gzip eSpeak data decompression (`for await (const chunk of stream)`) to stall silently at startup.
if (
  typeof ReadableStream !== 'undefined' &&
  !(Symbol.asyncIterator in ReadableStream.prototype)
) {
  (ReadableStream.prototype as unknown as Record<symbol, unknown>)[Symbol.asyncIterator] =
    function (this: ReadableStream<unknown>) {
      const reader = this.getReader();
      return {
        async next() {
          const res = await reader.read();
          if (res.done) {
            try {
              reader.releaseLock();
            } catch {
              // Ignore lock release errors
            }
          }
          return res;
        },
        async return() {
          await reader.cancel().catch(() => {});
          try {
            reader.releaseLock();
          } catch {
            // Ignore lock release errors
          }
          return { done: true as const, value: undefined };
        },
        [Symbol.asyncIterator]() {
          return this;
        },
      };
    };
  traceWorker('worker: polyfilled ReadableStream[Symbol.asyncIterator] for phonemizer');
}

self.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error ? event.reason.message : String(event.reason);
  traceWorker(`worker: unhandledrejection -> ${reason}`);
});

self.addEventListener('error', (event) => {
  traceWorker(`worker: uncaught error -> ${event.message || 'unknown error'}`);
});

let kokoroModulePromise: Promise<typeof import('kokoro-js')> | null = null;
function loadKokoroModule(): Promise<typeof import('kokoro-js')> {
  if (!kokoroModulePromise) {
    traceWorker('worker: importing kokoro-js module');
    kokoroModulePromise = import('kokoro-js');
  }
  return kokoroModulePromise;
}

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

// Route Transformers.js ONNX + tokenizer lookups strictly to Tauri's app_local_data_dir
// voice cache, disabling WebKitGTK CacheStorage writes that stall on 92 MB Kokoro files.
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

// Configure single-threaded local ONNX Runtime WASM inside /ort/ so both Kokoro and
// Whisper share one runtime with zero CDN fetches or pthread worker hangs.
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

traceWorker(`worker: initialized (ortWasmPaths=${ortWasmPaths}, numThreads=1)`);

type KokoroTtsInstance = Awaited<ReturnType<typeof import('kokoro-js')['KokoroTTS']['from_pretrained']>>;
let kokoroInstance: KokoroTtsInstance | null = null;
let kokoroLoadPromise: Promise<KokoroTtsInstance> | null = null;

type AsrCallable = (audio: Float32Array, options?: Record<string, unknown>) => Promise<{ text?: string }>;
let whisperInstance: AsrCallable | null = null;
let whisperLoadPromise: Promise<AsrCallable> | null = null;

async function ensureKokoro(jobId?: number) {
  if (kokoroInstance) return kokoroInstance;
  if (!kokoroLoadPromise) {
    const t0 = Date.now();
    traceWorker('worker: KokoroTTS.from_pretrained start (dtype=q8, device=wasm)');
    if (typeof jobId === 'number') {
      self.postMessage({ type: 'stage', id: jobId, stage: 'Loading Kokoro-82M ONNX & voices...' });
    }
    kokoroLoadPromise = (async () => {
      const { KokoroTTS } = await loadKokoroModule();
      const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: (info: any) => {
          if (info?.status || info?.file) {
            traceWorker(
              `worker: kokoro progress status=${info.status ?? ''} file=${info.file ?? ''} loaded=${info.loaded ?? ''}`
            );
          }
          if (typeof jobId === 'number' && info?.file) {
            self.postMessage({
              type: 'stage',
              id: jobId,
              stage: `Loading Kokoro (${info.file})...`,
            });
          }
        },
      });
      traceWorker(`worker: KokoroTTS.from_pretrained READY in ${Date.now() - t0}ms`);
      kokoroInstance = tts;
      self.postMessage({ type: 'model-ready', model: 'kokoro' });
      return tts;
    })().catch((err) => {
      traceWorker(
        `worker: KokoroTTS.from_pretrained FAILED: ${err instanceof Error ? err.message : String(err)}`
      );
      kokoroLoadPromise = null;
      throw err;
    });
  }
  return kokoroLoadPromise;
}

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
      traceWorker(`worker: warmup start job=${data.id} (whisper -> kokoro)`);
      await ensureWhisper(data.id);
      await ensureKokoro(data.id);
      traceWorker(`worker: warmup COMPLETE job=${data.id}`);
      self.postMessage({ type: 'warmup-result', id: data.id });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      traceWorker(`worker: warmup ERROR job=${data.id} -> ${msg}`);
      self.postMessage({ type: 'warmup-error', id: data.id, error: msg });
    }
    return;
  }

  if (data.type === 'synthesize') {
    try {
      traceWorker(`worker: synthesize start job=${data.id}`);
      const tts = await ensureKokoro(data.id);
      self.postMessage({ type: 'stage', id: data.id, stage: 'Phonemizing & generating speech...' });
      const tGen = Date.now();
      traceWorker(`worker: tts.generate calling voice=${data.voice || 'af_heart'}`);
      const heartbeat = setInterval(() => {
        traceWorker(`worker: tts.generate still running (${Date.now() - tGen}ms elapsed)...`);
      }, 15_000);
      let audio: Awaited<ReturnType<typeof tts.generate>>;
      try {
        audio = await tts.generate(String(data.text || ''), {
          voice: (data.voice || 'af_heart') as any,
        });
      } finally {
        clearInterval(heartbeat);
      }
      traceWorker(
        `worker: tts.generate done in ${Date.now() - tGen}ms (samples=${audio.audio?.length ?? 0})`
      );
      const blob = audio.toBlob();
      const buffer = await blob.arrayBuffer();
      traceWorker(`worker: WAV encoded (${buffer.byteLength} bytes), posting back`);
      self.postMessage(
        { type: 'synthesize-result', id: data.id, wavBuffer: buffer },
        { transfer: [buffer] }
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      traceWorker(`worker: synthesize ERROR job=${data.id} -> ${msg}`);
      self.postMessage({
        type: 'synthesize-error',
        id: data.id,
        error: msg,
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
