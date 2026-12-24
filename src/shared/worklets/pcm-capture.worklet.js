const DEFAULT_CHUNK_SIZE = 2048;
const MIN_CHUNK_SIZE = 128;
const MAX_CHUNK_SIZE = 16384;
const DEFAULT_MAX_SECONDS = 90;
const FALLBACK_SAMPLE_RATE = 48000;

const resolveSampleRate = () => (
  typeof sampleRate === 'number' && Number.isFinite(sampleRate) && sampleRate > 0
    ? sampleRate
    : FALLBACK_SAMPLE_RATE
);

const clampChunkSize = (value) => {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric)) return DEFAULT_CHUNK_SIZE;
  return Math.max(MIN_CHUNK_SIZE, Math.min(MAX_CHUNK_SIZE, numeric));
};

const resolveChannelIndex = (value) => {
  const numeric = Math.floor(Number(value));
  if (!Number.isFinite(numeric) || numeric < 0) return 0;
  return numeric;
};

const resolveMaxSamples = (maxSeconds, sr) => {
  if (maxSeconds === Infinity) return Infinity;
  if (maxSeconds === undefined || maxSeconds === null) {
    return Math.floor(DEFAULT_MAX_SECONDS * sr);
  }
  const numeric = Number(maxSeconds);
  if (!Number.isFinite(numeric)) {
    return Math.floor(DEFAULT_MAX_SECONDS * sr);
  }
  if (numeric <= 0) return Infinity;
  return Math.max(1, Math.floor(numeric * sr));
};

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor(options = {}) {
    super();
    const processorOptions = options && typeof options.processorOptions === 'object'
      ? options.processorOptions
      : {};
    this.sampleRate = resolveSampleRate();
    this.chunkSize = clampChunkSize(processorOptions.chunkSize);
    this.maxSamples = resolveMaxSamples(processorOptions.maxSeconds, this.sampleRate);
    this.mixDown = Boolean(processorOptions.mixDown);
    this.channelIndex = resolveChannelIndex(processorOptions.channelIndex);
    this.buffer = new Float32Array(this.chunkSize);
    this.bufferOffset = 0;
    this.totalSamples = 0;
    this.truncated = false;
    this.active = true;
    this.paused = false;
    this.capturing = processorOptions.autoStart !== false;
    this.port.onmessage = (event) => this.handleMessage(event);
  }

  getStatus(type) {
    return {
      type,
      active: this.active,
      capturing: this.capturing,
      paused: this.paused,
      truncated: this.truncated,
      chunkSize: this.chunkSize,
      sampleRate: this.sampleRate,
      totalSamples: this.totalSamples,
      durationSec: this.sampleRate > 0 ? this.totalSamples / this.sampleRate : 0,
      maxSamples: Number.isFinite(this.maxSamples) ? this.maxSamples : null
    };
  }

  emitStatus(type) {
    this.port.postMessage(this.getStatus(type));
  }

  flushBuffer() {
    if (this.bufferOffset <= 0) return false;
    const frameCount = this.bufferOffset;
    const chunk = new Float32Array(frameCount);
    chunk.set(this.buffer.subarray(0, frameCount));
    this.bufferOffset = 0;
    this.port.postMessage(
      {
        type: 'chunk',
        buffer: chunk.buffer,
        frameCount,
        sampleRate: this.sampleRate,
        totalSamples: this.totalSamples,
        truncated: this.truncated
      },
      [chunk.buffer]
    );
    return true;
  }

  handleLimitReached() {
    if (this.truncated) return;
    this.truncated = true;
    this.capturing = false;
    this.flushBuffer();
    this.emitStatus('limit');
  }

  resetCapture(autoStart = undefined) {
    this.bufferOffset = 0;
    this.totalSamples = 0;
    this.truncated = false;
    this.paused = false;
    this.capturing = autoStart !== undefined ? Boolean(autoStart) : this.active;
    this.emitStatus('reset');
  }

  applyConfig(config) {
    if (!config || typeof config !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(config, 'mixDown')) {
      this.mixDown = Boolean(config.mixDown);
    }
    if (Object.prototype.hasOwnProperty.call(config, 'channelIndex')) {
      this.channelIndex = resolveChannelIndex(config.channelIndex);
    }
    if (Object.prototype.hasOwnProperty.call(config, 'chunkSize')) {
      const nextChunkSize = clampChunkSize(config.chunkSize);
      if (nextChunkSize !== this.chunkSize) {
        this.flushBuffer();
        this.chunkSize = nextChunkSize;
        this.buffer = new Float32Array(this.chunkSize);
      }
    }
    if (Object.prototype.hasOwnProperty.call(config, 'maxSeconds')) {
      this.maxSamples = resolveMaxSamples(config.maxSeconds, this.sampleRate);
      if (Number.isFinite(this.maxSamples) && this.totalSamples >= this.maxSamples) {
        this.handleLimitReached();
        return;
      }
      if (this.truncated) {
        this.truncated = false;
      }
    }
    this.emitStatus('state');
  }

  handleMessage(event) {
    const data = event && event.data;
    const msg = typeof data === 'string'
      ? { type: data }
      : (data && typeof data === 'object' ? data : null);
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'start':
        if (msg.reset) {
          this.bufferOffset = 0;
          this.totalSamples = 0;
          this.truncated = false;
        }
        this.active = true;
        this.paused = false;
        if (!this.truncated) {
          this.capturing = true;
        }
        this.emitStatus('state');
        break;
      case 'pause':
        this.paused = true;
        if (msg.flush) {
          this.flushBuffer();
        }
        this.emitStatus('state');
        break;
      case 'resume':
        this.paused = false;
        if (this.active && !this.truncated) {
          this.capturing = true;
        }
        this.emitStatus('state');
        break;
      case 'flush':
        this.flushBuffer();
        this.emitStatus('flushed');
        break;
      case 'reset':
        this.resetCapture(msg.autoStart);
        break;
      case 'configure':
        this.applyConfig(msg);
        break;
      case 'stop':
        this.flushBuffer();
        this.capturing = false;
        this.active = false;
        this.emitStatus('stopped');
        break;
      default:
        break;
    }
  }

  process(inputs) {
    if (!this.active) return false;
    if (!this.capturing || this.paused || this.truncated) return true;

    const input = inputs && inputs[0];
    if (!input || input.length === 0) return true;

    const selected = input[this.channelIndex] || input[0];
    const frameLength = this.mixDown
      ? input.reduce((maxLen, chan) => (chan && chan.length > maxLen ? chan.length : maxLen), 0)
      : (selected ? selected.length : 0);
    if (frameLength <= 0) return true;

    const remaining = this.maxSamples - this.totalSamples;
    if (remaining <= 0) {
      this.handleLimitReached();
      return true;
    }

    const totalToCopy = Math.min(frameLength, remaining);
    const chanCount = input.length;
    let srcIdx = 0;

    while (srcIdx < totalToCopy) {
      const space = this.buffer.length - this.bufferOffset;
      const take = Math.min(totalToCopy - srcIdx, space);

      if (this.mixDown && chanCount > 1) {
        for (let i = 0; i < take; i += 1) {
          const pos = srcIdx + i;
          let sum = 0;
          let used = 0;
          for (let c = 0; c < chanCount; c += 1) {
            const chan = input[c];
            if (chan && pos < chan.length) {
              sum += chan[pos];
              used += 1;
            }
          }
          this.buffer[this.bufferOffset + i] = used > 0 ? sum / used : 0;
        }
      } else {
        this.buffer.set(selected.subarray(srcIdx, srcIdx + take), this.bufferOffset);
      }

      srcIdx += take;
      this.bufferOffset += take;
      this.totalSamples += take;

      if (this.bufferOffset >= this.buffer.length) {
        this.flushBuffer();
      }
    }

    if (Number.isFinite(this.maxSamples) && this.totalSamples >= this.maxSamples) {
      this.handleLimitReached();
    }

    return true;
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor);
