/**
 * Real-time browser PCM audio engine for Gemini Live API:
 * - Captures microphone audio, resamples accurately to 16kHz 16-bit PCM little-endian
 * - Plays back 24kHz 16-bit PCM chunks gaplessly with nextStartTime scheduling
 * - Supports live playbackRate control (0.8x - 1.5x)
 * - Supports instant barge-in queue stop & live RMS level meters
 */

function floatToInt16Base64(samples: Float32Array): string {
  const int16 = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function downsampleTo16k(input: Float32Array, sourceRate: number): Float32Array {
  const targetRate = 16000;
  if (Math.abs(sourceRate - targetRate) < 100) return input;
  const ratio = sourceRate / targetRate;
  const outLength = Math.max(1, Math.round(input.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const nextIdx = Math.min(input.length - 1, idx + 1);
    const frac = pos - idx;
    out[i] = input[idx] * (1 - frac) + input[nextIdx] * frac;
  }
  return out;
}

function base64Pcm24kToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const sampleCount = Math.floor(bytes.byteLength / 2);
  const view = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return float32;
}

function computeRms(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    sum += samples[i] * samples[i];
  }
  return Math.min(1, Math.sqrt(sum / samples.length) * 3.8);
}

export interface LiveAudioEngineCallbacks {
  onMicPcmChunk: (base64Pcm16k: string, rmsLevel: number) => void;
  onUserSpeechDetected?: (rmsLevel: number) => void;
  onPlaybackStateChange?: (isPlaying: boolean) => void;
  onOutputLevel?: (level: number) => void;
}

export class LiveAudioEngine {
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private outputGain: GainNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private processorNode: ScriptProcessorNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private isMicMuted = false;
  private isSpeakerMuted = false;
  private playbackRate = 1.0;
  private isRunning = false;
  private outputRafId: number | null = null;
  private outputTimeData: Uint8Array<ArrayBuffer> | null = null;
  private callbacks: LiveAudioEngineCallbacks;

  constructor(callbacks: LiveAudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  async startMic(): Promise<void> {
    if (this.isRunning) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error('Browser ini tidak mendukung akses mikrofon (Web Audio API).');
    }

    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    this.mediaStream = stream;

    // Input AudioContext for mic capture (resamples safely if hardware enforces 44.1/48kHz)
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const inputCtx = new AudioCtx({ sampleRate: 16000 });
    if (inputCtx.state === 'suspended') await inputCtx.resume();
    this.inputCtx = inputCtx;

    // Dedicated 24kHz Output AudioContext for pitch-accurate Gemini Live playback
    const outputCtx = new AudioCtx({ sampleRate: 24000 });
    if (outputCtx.state === 'suspended') await outputCtx.resume();
    const gain = outputCtx.createGain();
    gain.gain.value = this.isSpeakerMuted ? 0 : 1;
    const analyser = outputCtx.createAnalyser();
    analyser.fftSize = 256;
    gain.connect(analyser);
    analyser.connect(outputCtx.destination);
    this.outputCtx = outputCtx;
    this.outputGain = gain;
    this.outputAnalyser = analyser;
    this.outputTimeData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.nextStartTime = outputCtx.currentTime;

    const source = inputCtx.createMediaStreamSource(stream);
    // 2048 buffer @ 16kHz (~128ms) for snappy voice turn detection and low latency
    const processor = inputCtx.createScriptProcessor(2048, 1, 1);
    const silentGain = inputCtx.createGain();
    silentGain.gain.value = 0; // Prevents mic loopback echo into local speakers

    processor.onaudioprocess = (event) => {
      if (!this.isRunning) return;
      const raw = event.inputBuffer.getChannelData(0);
      const resampled = downsampleTo16k(raw, inputCtx.sampleRate);
      const rms = computeRms(resampled);

      if (this.isMicMuted) {
        this.callbacks.onMicPcmChunk('', 0);
        return;
      }

      if (rms > 0.14 && this.callbacks.onUserSpeechDetected) {
        this.callbacks.onUserSpeechDetected(rms);
      }

      const b64 = floatToInt16Base64(resampled);
      this.callbacks.onMicPcmChunk(b64, rms);
    };

    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(inputCtx.destination);

    this.sourceNode = source;
    this.processorNode = processor;
    this.isRunning = true;
    this.startOutputMeterLoop();
  }

  private startOutputMeterLoop(): void {
    const tick = () => {
      if (!this.isRunning) return;
      if (this.outputAnalyser && this.outputTimeData) {
        if (this.activeSources.size > 0 && !this.isSpeakerMuted) {
          this.outputAnalyser.getByteTimeDomainData(this.outputTimeData);
          let sum = 0;
          for (let i = 0; i < this.outputTimeData.length; i++) {
            const v = (this.outputTimeData[i] - 128) / 128;
            sum += v * v;
          }
          const level = Math.min(1, Math.sqrt(sum / this.outputTimeData.length) * 4.2);
          this.callbacks.onOutputLevel?.(level);
        } else {
          this.callbacks.onOutputLevel?.(0);
        }
      }
      this.outputRafId = window.requestAnimationFrame(tick);
    };
    this.outputRafId = window.requestAnimationFrame(tick);
  }

  async ensureOutputReady(): Promise<void> {
    if (!this.outputCtx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const outputCtx = new AudioCtx({ sampleRate: 24000 });
      const gain = outputCtx.createGain();
      gain.gain.value = this.isSpeakerMuted ? 0 : 1;
      const analyser = outputCtx.createAnalyser();
      analyser.fftSize = 256;
      gain.connect(analyser);
      analyser.connect(outputCtx.destination);
      this.outputCtx = outputCtx;
      this.outputGain = gain;
      this.outputAnalyser = analyser;
      this.outputTimeData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
      this.nextStartTime = outputCtx.currentTime;
    }
    if (this.outputCtx.state === 'suspended') {
      await this.outputCtx.resume();
    }
  }

  playPcm24kChunk(base64: string): void {
    if (!this.outputCtx || !this.outputGain) return;
    const samples = base64Pcm24kToFloat32(base64);
    if (samples.length === 0) return;

    const buffer = this.outputCtx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = this.outputCtx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = this.playbackRate;
    source.connect(this.outputGain);

    const now = this.outputCtx.currentTime;
    if (this.nextStartTime < now + 0.02) {
      this.nextStartTime = now + 0.04;
    }

    const wasEmpty = this.activeSources.size === 0;
    this.activeSources.add(source);
    if (wasEmpty) {
      this.callbacks.onPlaybackStateChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.callbacks.onPlaybackStateChange?.(false);
        this.callbacks.onOutputLevel?.(0);
      }
    };

    source.start(this.nextStartTime);
    const scaledDuration = buffer.duration / Math.max(0.5, this.playbackRate);
    this.nextStartTime += scaledDuration;
  }

  stopPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Already ended
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
    this.callbacks.onPlaybackStateChange?.(false);
    this.callbacks.onOutputLevel?.(0);
  }

  setMicMuted(muted: boolean): void {
    this.isMicMuted = muted;
  }

  setSpeakerMuted(muted: boolean): void {
    this.isSpeakerMuted = muted;
    if (this.outputGain && this.outputCtx) {
      this.outputGain.gain.setTargetAtTime(muted ? 0 : 1, this.outputCtx.currentTime, 0.02);
    }
  }

  setPlaybackRate(rate: number): void {
    this.playbackRate = Math.max(0.75, Math.min(1.5, rate));
  }

  getIsPlaying(): boolean {
    return this.activeSources.size > 0;
  }

  destroy(): void {
    this.isRunning = false;
    if (this.outputRafId !== null) {
      window.cancelAnimationFrame(this.outputRafId);
      this.outputRafId = null;
    }
    this.stopPlayback();

    try {
      this.processorNode?.disconnect();
      this.sourceNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.processorNode = null;
    this.sourceNode = null;

    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }

    if (this.inputCtx) {
      void this.inputCtx.close().catch(() => {});
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      void this.outputCtx.close().catch(() => {});
      this.outputCtx = null;
    }
    this.outputGain = null;
    this.outputAnalyser = null;
  }
}
