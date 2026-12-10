import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyOutputDevice,
  createSpeechQueue,
  enumerateAudioDevices,
  matchesPushToTalkRelease,
  matchesPushToTalkShortcut,
  resolveAudioInputConstraint,
  resolveAudioOutputDeviceId,
  sanitizeSpeechText,
  splitIntoSpeechChunks,
  takeUnspokenSpeech,
  startMicStream,
  TtsEngine,
} from '@/features/voice/audioPipeline';

describe('audioPipeline (Stage 5.4a)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('enumerates and splits audioinput and audiooutput devices cleanly', async () => {
    const fakeDevices = [
      { kind: 'audioinput', deviceId: 'mic-usb-1', label: 'Blue Yeti Mic' },
      { kind: 'audiooutput', deviceId: 'spk-1', label: 'Sony WH-1000XM5' },
      { kind: 'videoinput', deviceId: 'cam-1', label: 'Webcam' },
    ] as unknown as MediaDeviceInfo[];

    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      mediaDevices: {
        enumerateDevices: vi.fn().mockResolvedValue(fakeDevices),
      },
    });

    const result = await enumerateAudioDevices();
    expect(result.inputs).toHaveLength(1);
    expect(result.inputs[0].deviceId).toBe('mic-usb-1');
    expect(result.outputs).toHaveLength(1);
    expect(result.outputs[0].deviceId).toBe('spk-1');
  });

  it('resolves exact deviceId constraints for custom input/output devices and falls back on defaults', () => {
    const inputs = [
      { kind: 'audioinput', deviceId: 'mic-usb-1', label: 'USB Podcast Mic' },
    ] as MediaDeviceInfo[];
    const outputs = [
      { kind: 'audiooutput', deviceId: 'spk-hd-2', label: 'Studio Monitors' },
    ] as MediaDeviceInfo[];

    expect(resolveAudioInputConstraint('System microphone', inputs)).toEqual({ audio: true });
    expect(resolveAudioInputConstraint('USB Podcast Mic', inputs)).toEqual({
      audio: { deviceId: { exact: 'mic-usb-1' } },
    });
    expect(resolveAudioInputConstraint('mic-usb-1', inputs)).toEqual({
      audio: { deviceId: { exact: 'mic-usb-1' } },
    });

    expect(resolveAudioOutputDeviceId('System speakers', outputs)).toBeUndefined();
    expect(resolveAudioOutputDeviceId('Studio Monitors', outputs)).toBe('spk-hd-2');
  });

  it('routes audio output device via setSinkId when supported', async () => {
    const setSinkId = vi.fn().mockResolvedValue(undefined);
    const audioEl = { setSinkId } as unknown as HTMLMediaElement & {
      setSinkId: (id: string) => Promise<void>;
    };
    const outputs = [{ kind: 'audiooutput', deviceId: 'spk-1', label: 'Headphones' }] as MediaDeviceInfo[];

    const applied = await applyOutputDevice(audioEl, 'Headphones', outputs);
    expect(applied).toBe(true);
    expect(setSinkId).toHaveBeenCalledWith('spk-1');
  });

  it('routes startMicStream to exact deviceId, polls RMS level, cleans up on stop, and propagates NotAllowedError', async () => {
    vi.useFakeTimers();
    const stopTrack = vi.fn();
    const fakeStream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream;
    const getUserMedia = vi.fn().mockResolvedValue(fakeStream);

    class FakeAudioContext {
      createMediaStreamSource = vi.fn().mockReturnValue({ connect: vi.fn() });
      createAnalyser = vi.fn().mockReturnValue({
        fftSize: 256,
        getByteTimeDomainData: (arr: Uint8Array) => {
          arr.fill(200);
        },
      });
      close = vi.fn().mockResolvedValue(undefined);
    }

    vi.stubGlobal('AudioContext', FakeAudioContext);
    vi.stubGlobal('navigator', {
      ...globalThis.navigator,
      mediaDevices: {
        getUserMedia,
        enumerateDevices: vi.fn().mockResolvedValue([
          { kind: 'audioinput', deviceId: 'usb-mic-42', label: 'Rode NT-USB' },
        ]),
      },
    });

    const levels: number[] = [];
    const handle = await startMicStream('Rode NT-USB', (lvl) => levels.push(lvl));
    expect(getUserMedia).toHaveBeenCalledWith({ audio: { deviceId: { exact: 'usb-mic-42' } } });

    vi.advanceTimersByTime(100);
    expect(levels.some((l) => l > 0)).toBe(true);

    handle.stop();
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(levels.at(-1)).toBe(0);

    // Propagates OS permission denials cleanly
    getUserMedia.mockRejectedValueOnce(new DOMException('Permission denied', 'NotAllowedError'));
    await expect(startMicStream('Rode NT-USB')).rejects.toThrow(/Permission denied/i);
  });

  it('sanitizes bankai_action tags and markdown and manages speech queue + barge-in cancellation', () => {
    const clean = sanitizeSpeechText(
      '## Summary\nLook at `src/lib.rs` **here**.\n<bankai_tool>{"tool":"read_file","args":{"path":"src/lib.rs"}}</bankai_tool>\n<bankai_action>{"type":"open_file","path":"src/lib.rs"}</bankai_action>'
    );
    expect(clean).toBe('Summary Look at src/lib.rs here.');

    const chunks = splitIntoSpeechChunks('First sentence is clear. Second sentence explains more details.', 35);
    expect(chunks).toEqual(['First sentence is clear.', 'Second sentence explains more details.']);

    const waiting = takeUnspokenSpeech('Hello there', 0, false);
    expect(waiting.piece).toBe('');
    const dottedPath = takeUnspokenSpeech('Check src/lib.rs before editing', 0, false);
    expect(dottedPath.piece).toBe('');
    const unclosedFence = takeUnspokenSpeech(
      'Here is code.\n```rust\nfn main() { a.b(); }',
      0,
      false
    );
    expect(unclosedFence.piece).toBe('Here is code.');
    const first = takeUnspokenSpeech('Hello there. More is coming', 0, false);
    expect(first.piece).toBe('Hello there.');
    const rest = takeUnspokenSpeech('Hello there. More is coming', first.spokenLength, true);
    expect(rest.piece).toBe('More is coming');

    const spoken: string[] = [];
    let pendingEnd: (() => void) | undefined;
    const stopSpy = vi.fn();

    const engine: TtsEngine = {
      id: 'browser-speech',
      label: 'Mock TTS',
      isAvailable: () => true,
      speak: (chunk, opts) => {
        spoken.push(`${opts?.outputDeviceId || 'default'}:${chunk}`);
        pendingEnd = opts?.onEnd;
      },
      stop: stopSpy,
    };

    const events: string[] = [];
    const queue = createSpeechQueue(engine, {
      outputDeviceId: 'spk-9',
      onQueueStart: () => events.push('start'),
      onQueueEnd: () => events.push('end'),
    });

    queue.enqueue('Sentence one! Sentence two! Sentence three!');
    expect(events).toEqual(['start']);
    expect(queue.isSpeaking()).toBe(true);

    // Trigger barge-in cancel before chunks finish
    queue.cancelAll();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(queue.isSpeaking()).toBe(false);
    expect(events).toEqual(['start', 'end']);
    pendingEnd?.(); // Stale callback from canceled chunk must not resume queue
    expect(spoken).toHaveLength(1);
  });

  it('matches Push-to-Talk shortcuts and prevents Hold Space from firing inside text inputs', () => {
    const textarea = document.createElement('textarea');
    const div = document.createElement('div');

    expect(
      matchesPushToTalkShortcut({ key: ' ', code: 'Space', target: div }, 'Hold Space')
    ).toBe(true);
    expect(
      matchesPushToTalkShortcut({ key: ' ', code: 'Space', target: textarea }, 'Hold Space')
    ).toBe(false);
    expect(
      matchesPushToTalkShortcut({ key: 'm', code: 'KeyM', altKey: true, target: textarea }, 'Alt + M')
    ).toBe(true);
    expect(
      matchesPushToTalkShortcut(
        { key: 'V', code: 'KeyV', ctrlKey: true, shiftKey: true, target: div },
        'Ctrl + Shift + V'
      )
    ).toBe(true);
    expect(matchesPushToTalkRelease({ key: 'm', code: 'KeyM' }, 'Alt + M')).toBe(true);
  });
});
