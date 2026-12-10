import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AiPartnerPanel, AiPartnerService } from '@/components/workspace/AiPartnerPanel';
import type { VerifiedLlmConfig } from '@/components/setup/Step3AiProvider';
import type { ProjectRecord } from '@/features/backend/types';
import { createKokoroTtsEngine } from '@/features/voice/kokoroTts';
import {
  disposeNeuralVoiceWorker,
  isKokoroModelReady,
  isWhisperModelReady,
  mapHuggingFaceUrlToVoiceAsset,
  subscribeNeuralModelReadiness,
  warmupNeuralVoiceWorker,
} from '@/features/voice/neuralWorkerClient';
import {
  createVadSegmenter,
  createWhisperSttEngine,
  downsampleTo16kHz,
} from '@/features/voice/whisperStt';

describe('Neural Voice Pack Adapters (Stage 5.4b: Kokoro-82M + Whisper)', () => {
  afterEach(() => {
    disposeNeuralVoiceWorker();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('maps Hugging Face Hub URLs to local voice cache asset paths cleanly', () => {
    expect(
      mapHuggingFaceUrlToVoiceAsset(
        'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model_quantized.onnx'
      )
    ).toBe('kokoro/onnx/model_quantized.onnx');
    expect(
      mapHuggingFaceUrlToVoiceAsset(
        'https://huggingface.co/Xenova/whisper-tiny.en/resolve/main/onnx/encoder_model_quantized.onnx'
      )
    ).toBe('whisper/onnx/encoder_model_quantized.onnx');
    expect(mapHuggingFaceUrlToVoiceAsset('https://example.com/other.bin')).toBeNull();
  });

  it('binds KokoroTtsEngine playback to selected output speaker via setSinkId and stops cleanly on barge-in', async () => {
    let packReady = false;
    const setSinkIdSpy = vi.fn().mockResolvedValue(undefined);
    const playSpy = vi.fn().mockResolvedValue(undefined);
    const pauseSpy = vi.fn();

    let createdAudio: any = null;
    const createObjectURL = vi.fn().mockReturnValue('blob:kokoro-test-wav');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', { ...globalThis.URL, createObjectURL, revokeObjectURL });

    const tts = createKokoroTtsEngine({
      isPackReady: () => packReady,
      synthesize: vi.fn().mockResolvedValue(new Blob(['RIFF'], { type: 'audio/wav' })),
      createAudioElement: () => {
        createdAudio = {
          src: '',
          currentTime: 0,
          onended: null as (() => void) | null,
          onerror: null as (() => void) | null,
          setSinkId: setSinkIdSpy,
          play: playSpy,
          pause: pauseSpy,
        };
        return createdAudio;
      },
    });

    expect(tts.isAvailable()).toBe(false);
    packReady = true;
    expect(tts.isAvailable()).toBe(true);

    const events: string[] = [];
    await tts.speak('## Summary\nCheck `tx.rs`.\n<bankai_action>{"type":"open_file"}</bankai_action>', {
      outputDeviceId: 'desk-spk-2',
      onStart: () => events.push('start'),
      onEnd: () => events.push('end'),
    });

    expect(setSinkIdSpy).toHaveBeenCalledWith('desk-spk-2');
    expect(playSpy).toHaveBeenCalledTimes(1);
    expect(events).toEqual(['start']);

    // Barge-in stop pauses audio immediately & revokes blob URL cleanly
    tts.stop();
    expect(pauseSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:kokoro-test-wav');
  });

  it('aborts pending Kokoro playback if stop() fires mid-synthesis', async () => {
    let resolveSynth!: (blob: Blob) => void;
    const playSpy = vi.fn().mockResolvedValue(undefined);

    const tts = createKokoroTtsEngine({
      isPackReady: () => true,
      synthesize: () =>
        new Promise<Blob>((resolve) => {
          resolveSynth = resolve;
        }),
      createAudioElement: () =>
        ({
          play: playSpy,
          pause: vi.fn(),
        }) as unknown as HTMLAudioElement,
    });

    const onEnd = vi.fn();
    const speakPromise = tts.speak('Long explanation sentence.', { onEnd });
    tts.stop();
    resolveSynth(new Blob(['RIFF'], { type: 'audio/wav' }));
    await speakPromise;

    expect(playSpy).not.toHaveBeenCalled();
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('downsamples 48kHz audio to 16kHz, segments VAD utterances, and emits filtered Whisper transcripts', async () => {
    const input48k = new Float32Array(480).fill(0.25);
    const downsampled = downsampleTo16kHz(input48k, 48000);
    expect(downsampled.length).toBe(160);
    expect(downsampled[0]).toBeCloseTo(0.25, 4);

    const capturedUtterances: Float32Array[] = [];
    const vad = createVadSegmenter({
      sampleRate: 16000,
      minSpeechMs: 100,
      silenceCommitMs: 100,
      onUtterance: (pcm) => capturedUtterances.push(pcm),
    });

    vad.push(new Float32Array(2000).fill(0.2)); // 125ms active speech
    vad.push(new Float32Array(2000).fill(0.0)); // 125ms silence -> commits
    expect(capturedUtterances).toHaveLength(1);
    expect(capturedUtterances[0].length).toBe(4000);

    let pushedSamplesCb: ((chunk: Float32Array) => void) | null = null;
    const captureStopSpy = vi.fn();
    const transcribeSpy = vi.fn().mockResolvedValue(' [BLANK_AUDIO]  Check mempool fee logic ');

    const stt = createWhisperSttEngine({
      isPackReady: () => true,
      transcribe: transcribeSpy,
      startAudioCapture: async ({ onSamples16k }) => {
        pushedSamplesCb = onSamples16k;
        return { stop: captureStopSpy };
      },
    });

    const finals: string[] = [];
    const levels: number[] = [];
    const states: string[] = [];
    const started = await stt.start({
      inputDeviceId: 'usb-mic-1',
      onLevel: (lvl) => levels.push(lvl),
      onStateChange: (state) => states.push(state),
      onFinal: (txt) => finals.push(txt),
    });
    expect(started).toBe(true);

    // Feed voiced PCM then call stop() -> VAD flushes buffer and emits clean final transcript
    pushedSamplesCb!(new Float32Array(6000).fill(0.3));
    expect(levels.some((l) => l > 0)).toBe(true);

    stt.stop();
    expect(captureStopSpy).toHaveBeenCalledTimes(1);

    await vi.waitFor(() => {
      expect(transcribeSpy).toHaveBeenCalledTimes(1);
      expect(finals).toEqual(['Check mempool fee logic']);
    });
    expect(states).toContain('listening');
    expect(states).toContain('speech-detected');
    expect(states).toContain('transcribing');
  });

  it('activates Neural Voice (Kokoro + Whisper) label inside AiPartnerPanel for non-realtime providers when voicePackReady is true', () => {
    const project: ProjectRecord = {
      id: 'p1',
      name: 'bankai',
      localPath: '/tmp/bankai',
      remoteUrl: null,
      provider: 'github',
      isGitRepo: true,
      activeBranch: 'main',
      status: 'ready',
      isActive: true,
      astSymbolCount: 0,
      lastOpenedAt: Date.now(),
      createdAt: Date.now(),
    };
    const anthropicLlm: VerifiedLlmConfig = {
      provider: 'anthropic',
      endpointUrl: 'https://api.anthropic.com/v1',
      apiKey: 'sk-ant-test',
      selectedModel: 'claude-sonnet-4-5',
      explanationModel: 'claude-sonnet-4-5',
      voicePartnerMode: 'Speech bridge (no native voice API)',
      voiceSupported: false,
    };
    const aiService: AiPartnerService = {
      listChatSessions: vi.fn().mockResolvedValue([]),
      createChatSession: vi.fn(),
      listChatMessages: vi.fn().mockResolvedValue([]),
      appendChatMessage: vi.fn(),
      queryIndexedSymbols: vi.fn().mockResolvedValue([]),
      getSymbolReferences: vi.fn().mockResolvedValue([]),
      getGitDiff: vi.fn().mockResolvedValue(''),
    };

    render(
      <AiPartnerPanel
        project={project}
        profile={null}
        llmConfig={anthropicLlm}
        fileTree={[]}
        openTabs={[]}
        activeFile={null}
        highlightRange={null}
        audioPreferences={{ voiceGuidanceEnabled: true }}
        voicePackReady={true}
        onOpenAndHighlight={() => {}}
        onOpenSettings={() => {}}
        onCollapsePanel={() => {}}
        service={aiService}
      />
    );

    expect(screen.getByText(/Neural Voice \(Kokoro \+ Whisper\)/i)).toBeInTheDocument();
  });

  it('deduplicates sequential warmup, tracks Whisper/Kokoro readiness, and resets on dispose', async () => {
    const posted: Array<{ type: string; id?: number }> = [];
    const terminateSpy = vi.fn();
    let activeWorker: { onmessage: ((ev: MessageEvent) => void) | null } | null = null;

    class MockWorker {
      onmessage: ((ev: MessageEvent) => void) | null = null;
      onerror: ((ev: ErrorEvent) => void) | null = null;
      onmessageerror: (() => void) | null = null;
      constructor() {
        activeWorker = this;
      }
      postMessage(data: { type: string; id?: number }) {
        posted.push(data);
      }
      terminate() {
        terminateSpy();
      }
    }

    vi.stubGlobal('Worker', MockWorker);

    const readinessEvents: Array<{ whisperReady: boolean; kokoroReady: boolean }> = [];
    const unsub = subscribeNeuralModelReadiness((state) => readinessEvents.push(state));

    try {
      const stages: string[] = [];
      const p1 = warmupNeuralVoiceWorker((s) => stages.push(s));
      const p2 = warmupNeuralVoiceWorker();

      expect(p1).toBe(p2);
      expect(posted).toHaveLength(1);
      expect(posted[0].type).toBe('warmup');
      const jobId = posted[0].id;

      activeWorker!.onmessage?.({
        data: { type: 'stage', id: jobId, stage: 'Loading Whisper tiny.en ONNX...' },
      } as MessageEvent);
      expect(stages).toContain('Loading Whisper tiny.en ONNX...');

      activeWorker!.onmessage?.({
        data: { type: 'model-ready', model: 'whisper' },
      } as MessageEvent);
      expect(isWhisperModelReady()).toBe(true);
      expect(isKokoroModelReady()).toBe(false);

      activeWorker!.onmessage?.({
        data: { type: 'model-ready', model: 'kokoro' },
      } as MessageEvent);
      expect(isKokoroModelReady()).toBe(true);

      activeWorker!.onmessage?.({
        data: { type: 'warmup-result', id: jobId },
      } as MessageEvent);

      await expect(p1).resolves.toBeUndefined();
      expect(readinessEvents).toEqual([
        { whisperReady: true, kokoroReady: false },
        { whisperReady: true, kokoroReady: true },
      ]);

      // Already warm -> resolves immediately without posting another job
      await expect(warmupNeuralVoiceWorker()).resolves.toBeUndefined();
      expect(posted).toHaveLength(1);

      disposeNeuralVoiceWorker();
      expect(terminateSpy).toHaveBeenCalledTimes(1);
      expect(isWhisperModelReady()).toBe(false);
      expect(isKokoroModelReady()).toBe(false);
    } finally {
      unsub();
    }
  });
});
