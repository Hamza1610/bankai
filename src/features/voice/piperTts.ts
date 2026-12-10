import { backendApi, isTauriRuntime } from '@/features/backend/tauriApi';
import {
  applyOutputDevice,
  sanitizeSpeechText,
  TtsEngine,
  TtsSpeakOptions,
} from './audioPipeline';
import { emitVoiceTrace } from './neuralWorkerClient';

export type PiperSynthesizeFn = (
  text: string,
  onStage?: (stage: string) => void
) => Promise<Blob>;

export interface PiperTtsConfig {
  isPackReady: () => boolean;
  synthesize?: PiperSynthesizeFn;
  createAudioElement?: () => HTMLAudioElement & {
    setSinkId?: (sinkId: string) => Promise<void>;
  };
}

async function defaultPiperSynthesize(
  text: string,
  onStage?: (stage: string) => void
): Promise<Blob> {
  onStage?.('Synthesizing speech via Piper...');
  const t0 = Date.now();
  const wavBuffer = await backendApi.synthesizePiperSpeech(text);
  emitVoiceTrace(`piperTts: native synthesis finished in ${Date.now() - t0}ms (${wavBuffer.byteLength} bytes)`);
  return new Blob([wavBuffer], { type: 'audio/wav' });
}

/**
 * Local neural TTS engine powered by native Piper TTS (`src-tauri` subprocess).
 * Synthesizes complete RIFF WAV audio natively in milliseconds without browser WASM
 * compilation, then plays via HTMLAudioElement (`setSinkId` routing) with PulseAudio fallback.
 */
export function createPiperTtsEngine(config: PiperTtsConfig): TtsEngine {
  const synthesize = config.synthesize ?? defaultPiperSynthesize;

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
    id: 'piper-local',
    label: 'Piper Neural Voice',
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
        emitVoiceTrace(`piperTts: speak start (${clean.length} chars)`);
        const wavBlob = await synthesize(clean, options?.onStage);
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
            emitVoiceTrace('piperTts: no Audio element, playing via pacat');
            options?.onStart?.();
            const raw = new Uint8Array(await wavBlob.arrayBuffer());
            await backendApi.playNativeWavBytes(raw);
            if (epoch === activeEpoch) options?.onEnd?.();
            return;
          }
          options?.onError?.('HTMLAudioElement is unavailable for Piper playback.');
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

        audio.onended = () => {
          emitVoiceTrace('piperTts: HTMLAudio playback ended');
          finish(options?.onEnd);
        };
        audio.onerror = async () => {
          if (isTauriRuntime() && epoch === activeEpoch) {
            try {
              emitVoiceTrace('piperTts: HTMLAudio error -> falling back to pacat');
              cleanupAudio();
              const raw = new Uint8Array(await wavBlob.arrayBuffer());
              await backendApi.playNativeWavBytes(raw);
              emitVoiceTrace('piperTts: pacat playback completed');
              finish(options?.onEnd);
              return;
            } catch (nativePlayErr) {
              emitVoiceTrace(
                `piperTts: pacat fallback failed -> ${
                  nativePlayErr instanceof Error ? nativePlayErr.message : String(nativePlayErr)
                }`
              );
            }
          }
          finish(() => {
            options?.onError?.('Failed playing synthesized Piper audio.');
            options?.onEnd?.();
          });
        };

        options?.onStart?.();
        try {
          emitVoiceTrace('piperTts: calling audio.play()');
          await audio.play();
          emitVoiceTrace('piperTts: audio.play() started cleanly');
        } catch (playErr: unknown) {
          if (isTauriRuntime() && epoch === activeEpoch) {
            emitVoiceTrace(
              `piperTts: audio.play() rejected (${
                playErr instanceof Error ? playErr.message : String(playErr)
              }) -> falling back to pacat`
            );
            cleanupAudio();
            const raw = new Uint8Array(await wavBlob.arrayBuffer());
            await backendApi.playNativeWavBytes(raw);
            emitVoiceTrace('piperTts: pacat fallback completed');
            finish(options?.onEnd);
            return;
          }
          throw playErr;
        }
      } catch (err: unknown) {
        if (epoch === activeEpoch) {
          cleanupAudio();
          options?.onError?.(
            err instanceof Error ? err.message : 'Piper neural voice synthesis failed.'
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
