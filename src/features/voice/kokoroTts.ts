import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import {
  applyOutputDevice,
  sanitizeSpeechText,
  TtsEngine,
  TtsSpeakOptions,
} from './audioPipeline';
import { synthesizeWithKokoroWorker } from './neuralWorkerClient';

export type KokoroSynthesizeFn = (
  text: string,
  voice?: string,
  onStage?: (stage: string) => void
) => Promise<Blob>;

export interface KokoroTtsConfig {
  voice?: string;
  isPackReady: () => boolean;
  synthesize?: KokoroSynthesizeFn;
  createAudioElement?: () => HTMLAudioElement & {
    setSinkId?: (sinkId: string) => Promise<void>;
  };
}

/**
 * Local neural TTS engine powered by downloaded Hugging Face Kokoro-82M ONNX weights.
 * Synthesizes WAV audio off-thread and routes playback to HTMLAudioElement with automatic
 * PulseAudio (pacat) fallback inside Linux Tauri desktop runtimes.
 */
export function createKokoroTtsEngine(config: KokoroTtsConfig): TtsEngine {
  const voice = config.voice ?? 'af_heart';
  const synthesize = config.synthesize ?? synthesizeWithKokoroWorker;

  let activeEpoch = 0;
  let activeAudio:
    | (HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> })
    | null = null;
  let activeObjectUrl: string | null = null;

  const cleanupAudio = () => {
    if (activeAudio) {
      try {
        activeAudio.onended = null;
        activeAudio.onerror = null;
        activeAudio.pause();
        activeAudio.currentTime = 0;
      } catch {
        // Ignore media teardown errors
      }
      activeAudio = null;
    }
    if (activeObjectUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      try {
        URL.revokeObjectURL(activeObjectUrl);
      } catch {
        // Ignore URL cleanup errors
      }
      activeObjectUrl = null;
    }
  };

  return {
    id: 'kokoro-local',
    label: 'Kokoro-82M Neural Voice',
    isAvailable(): boolean {
      return config.isPackReady();
    },
    async speak(text: string, options?: TtsSpeakOptions): Promise<void> {
      const clean = sanitizeSpeechText(text);
      if (!clean || !this.isAvailable()) {
        options?.onEnd?.();
        return;
      }

      const epoch = ++activeEpoch;
      cleanupAudio();

      try {
        const wavBlob = await synthesize(clean, voice, options?.onStage);
        if (epoch !== activeEpoch) {
          options?.onEnd?.();
          return;
        }

        const audio =
          config.createAudioElement?.() ??
          (typeof Audio !== 'undefined'
            ? (new Audio() as HTMLAudioElement & { setSinkId?: (sinkId: string) => Promise<void> })
            : null);

        if (!audio) {
          if (isTauriRuntime()) {
            options?.onStart?.();
            const raw = new Uint8Array(await wavBlob.arrayBuffer());
            await backendApi.playNativeWavBytes(raw);
            if (epoch === activeEpoch) options?.onEnd?.();
            return;
          }
          options?.onError?.('HTMLAudioElement is unavailable for Kokoro playback.');
          options?.onEnd?.();
          return;
        }

        if (options?.outputDeviceId) {
          await applyOutputDevice(audio, options.outputDeviceId);
          if (epoch !== activeEpoch) {
            options?.onEnd?.();
            return;
          }
        }

        const objectUrl =
          typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
            ? URL.createObjectURL(wavBlob)
            : '';

        activeAudio = audio;
        activeObjectUrl = objectUrl || null;
        if (objectUrl) {
          audio.src = objectUrl;
        }

        let settled = false;
        const finish = (cb?: () => void) => {
          if (settled) return;
          settled = true;
          cleanupAudio();
          if (epoch === activeEpoch) {
            cb?.();
          }
        };

        audio.onended = () => finish(options?.onEnd);
        audio.onerror = async () => {
          if (isTauriRuntime() && epoch === activeEpoch) {
            try {
              cleanupAudio();
              const raw = new Uint8Array(await wavBlob.arrayBuffer());
              await backendApi.playNativeWavBytes(raw);
              finish(options?.onEnd);
              return;
            } catch {
              // Fall through to error handler
            }
          }
          finish(() => {
            options?.onError?.('Failed playing synthesized Kokoro audio.');
            options?.onEnd?.();
          });
        };

        options?.onStart?.();
        try {
          await audio.play();
        } catch (playErr: unknown) {
          if (isTauriRuntime() && epoch === activeEpoch) {
            cleanupAudio();
            const raw = new Uint8Array(await wavBlob.arrayBuffer());
            await backendApi.playNativeWavBytes(raw);
            finish(options?.onEnd);
            return;
          }
          throw playErr;
        }
      } catch (err: unknown) {
        if (epoch === activeEpoch) {
          cleanupAudio();
          options?.onError?.(
            err instanceof Error ? err.message : 'Kokoro neural voice synthesis failed.'
          );
          options?.onEnd?.();
        }
      }
    },
    stop(): void {
      activeEpoch += 1;
      cleanupAudio();
    },
  };
}
