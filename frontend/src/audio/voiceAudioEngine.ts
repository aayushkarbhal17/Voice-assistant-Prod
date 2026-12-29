/**
 * Real-time browser microphone capture (16 kHz 16-bit PCM mono, ~100ms chunks) and
 * playback engine (24 kHz 16-bit PCM mono with live playbackRate & instant barge-in).
 */

const WORKLET_CODE = `
class Pcm16CaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._targetRate = 16000;
    this._chunkSamples = 1600; // 100ms at 16 kHz
    this._accum = new Int16Array(this._chunkSamples);
    this._offset = 0;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;
    const channelData = input[0];
    const ratio = sampleRate / this._targetRate;
    const outputLength = Math.floor(channelData.length / ratio);

    for (let i = 0; i < outputLength; i++) {
      const idx = Math.min(channelData.length - 1, Math.floor(i * ratio));
      const clamped = Math.max(-1, Math.min(1, channelData[idx]));
      this._accum[this._offset++] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;

      if (this._offset >= this._chunkSamples) {
        const out = this._accum.slice(0, this._chunkSamples);
        this.port.postMessage(out.buffer, [out.buffer]);
        this._offset = 0;
      }
    }
    return true;
  }
}
registerProcessor('pcm16-capture-processor', Pcm16CaptureProcessor);
`;

export function describeMicrophoneError(err: unknown): string {
  if (!(err instanceof Error)) {
    return 'Unable to access microphone. Please check your browser audio permissions.';
  }
  switch (err.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Microphone access was denied. Allow microphone permission in your browser address bar and try again.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No microphone was detected on this device. Connect a microphone and retry.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Your microphone is currently in use by another application. Close other audio apps and retry.';
    case 'SecurityError':
      return 'Microphone capture requires localhost or an HTTPS connection.';
    default:
      return err.message || 'Failed to initialize browser microphone.';
  }
}

export class VoiceAudioEngine {
  private captureCtx: AudioContext | null = null;
  private playbackCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private outAnalyser: AnalyserNode | null = null;
  private activeSources: Set<AudioBufferSourceNode> = new Set();
  private nextPlaybackTime = 0;
  private playbackRate = 1.0;
  private workletState: 'idle' | 'running' | 'stopped' | 'error' = 'idle';

  getDiagnostics(): {
    micTrackState: string;
    workletState: string;
    playbackContextState: string;
    activeOutputBuffers: number;
  } {
    const track = this.micStream?.getAudioTracks()[0];
    return {
      micTrackState: track ? `${track.readyState} (enabled=${track.enabled})` : 'none',
      workletState: this.workletState,
      playbackContextState: this.playbackCtx?.state ?? 'closed',
      activeOutputBuffers: this.activeSources.size,
    };
  }

  async startCapture(onPcmChunk: (pcm16Buffer: ArrayBuffer) => void): Promise<void> {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.workletState = 'error';
      throw new Error('This browser does not support Web Audio microphone capture.');
    }

    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.captureCtx = new AudioContext();
    await this.captureCtx.resume();

    const source = this.captureCtx.createMediaStreamSource(this.micStream);
    this.micAnalyser = this.captureCtx.createAnalyser();
    this.micAnalyser.fftSize = 128;
    source.connect(this.micAnalyser);

    const blob = new Blob([WORKLET_CODE], { type: 'application/javascript' });
    const workletUrl = URL.createObjectURL(blob);

    try {
      await this.captureCtx.audioWorklet.addModule(workletUrl);
      this.workletNode = new AudioWorkletNode(this.captureCtx, 'pcm16-capture-processor');
      this.workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
        onPcmChunk(event.data);
      };
      source.connect(this.workletNode);
      const silentGain = this.captureCtx.createGain();
      silentGain.gain.value = 0;
      this.workletNode.connect(silentGain);
      silentGain.connect(this.captureCtx.destination);
      this.workletState = 'running';
    } catch (err) {
      this.workletState = 'error';
      throw err;
    } finally {
      URL.revokeObjectURL(workletUrl);
    }

    this.playbackCtx = new AudioContext({ sampleRate: 24000 });
    await this.playbackCtx.resume();
    this.outAnalyser = this.playbackCtx.createAnalyser();
    this.outAnalyser.fftSize = 128;
    this.outAnalyser.connect(this.playbackCtx.destination);
    this.nextPlaybackTime = this.playbackCtx.currentTime;
  }

  setPlaybackRate(rate: number): void {
    const clamped = Math.max(0.7, Math.min(1.3, rate));
    this.playbackRate = clamped;
    for (const src of this.activeSources) {
      try {
        src.playbackRate.value = clamped;
      } catch {
        // Ignore already-ended nodes
      }
    }
  }

  enqueueOutputPcm24k(rawBuffer: ArrayBuffer): void {
    if (!this.playbackCtx || !this.outAnalyser) return;
    if (this.playbackCtx.state === 'suspended') {
      void this.playbackCtx.resume();
    }

    const pcm16 = new Int16Array(rawBuffer);
    if (pcm16.length === 0) return;

    const float32 = new Float32Array(pcm16.length);
    for (let i = 0; i < pcm16.length; i++) {
      float32[i] = pcm16[i] / 32768.0;
    }

    const audioBuffer = this.playbackCtx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = this.playbackCtx.createBufferSource();
    source.buffer = audioBuffer;
    source.playbackRate.value = this.playbackRate;
    source.connect(this.outAnalyser);

    const now = this.playbackCtx.currentTime;
    if (this.nextPlaybackTime < now) {
      this.nextPlaybackTime = now + 0.02;
    }
    const startAt = this.nextPlaybackTime;
    const effectiveDuration = audioBuffer.duration / this.playbackRate;
    this.nextPlaybackTime = startAt + effectiveDuration;

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
    };
    source.start(startAt);
  }

  bargeInStop(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // Ignore if already stopped
      }
    }
    this.activeSources.clear();
    if (this.playbackCtx) {
      this.nextPlaybackTime = this.playbackCtx.currentTime;
    }
  }

  getAmplitudeBars(barCount: number, mode: 'listening' | 'speaking' | 'idle'): number[] {
    const analyser = mode === 'speaking' ? this.outAnalyser : this.micAnalyser;
    if (!analyser || mode === 'idle') {
      return Array.from({ length: barCount }, () => 0.08);
    }
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    const bars: number[] = [];
    const step = Math.max(1, Math.floor(data.length / barCount));
    for (let i = 0; i < barCount; i++) {
      const value = data[Math.min(data.length - 1, i * step)] / 255;
      bars.push(Math.max(0.08, Math.min(1, value * 1.35)));
    }
    return bars;
  }

  async stop(): Promise<void> {
    this.bargeInStop();
    this.workletState = 'stopped';
    if (this.workletNode) {
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
    if (this.captureCtx) {
      await this.captureCtx.close();
      this.captureCtx = null;
    }
    if (this.playbackCtx) {
      await this.playbackCtx.close();
      this.playbackCtx = null;
    }
    this.micAnalyser = null;
    this.outAnalyser = null;
  }
}
