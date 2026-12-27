/**
 * iOS Safari Audio & Wake Lock Bridge
 *
 * Handles iOS-specific Web Audio API restrictions:
 * 1. Synchronous AudioContext creation/resume inside a user gesture.
 * 2. Setting navigator.audioSession.type = 'playback' (iOS 17+) so sound
 *    bypasses the hardware Ring/Silent mute switch.
 * 3. Playing a tiny dynamically-generated silent WAV loop on an HTML5 <audio>
 *    element (fallback for iOS < 17 and Safari mute-switch bypass).
 * 4. Acquiring and re-acquiring Screen Wake Lock across visibility changes.
 */

function encodeBase64(bytes) {
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  return '';
}

/**
 * Generates a minimal valid 16-bit mono PCM silent WAV data URI (~0.1s at 8 kHz).
 * Because samples are digital silence (0x0000), it is inaudible while keeping
 * the iOS playback audio session active.
 */
function createSilentWavDataUri() {
  const sampleRate = 8000;
  const numChannels = 1;
  const bitsPerSample = 16;
  const numSamples = 800; // 100 ms
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeString = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeString(36, 'data');
  view.setUint32(40, dataSize, true);
  // PCM payload is already zero-initialized (silence)

  const base64 = encodeBase64(new Uint8Array(buffer));
  return `data:audio/wav;base64,${base64}`;
}

export class IOSAudioBridge {
  constructor() {
    this._ctx = null;
    this._silentAudio = null;
    this._silentWavUri = null;
    this._wakeLock = null;
    this._wakeLockActive = false;
    this._wakeLockListeners = new Set();
    this._playbackActive = false;
    this._visibilityListenerAttached = false;
    this._disposed = false;

    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
    this._handleWakeLockRelease = this._handleWakeLockRelease.bind(this);
  }

  /**
   * Must be called synchronously inside a user gesture (click / touchend).
   * Creates or resumes AudioContext, configures iOS 17+ audioSession, and
   * primes the silent HTML5 <audio> playback channel.
   */
  unlock() {
    if (this._disposed) {
      return null;
    }

    // 1. iOS 17+ Audio Session API: bypass hardware mute switch
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.audioSession &&
        'type' in navigator.audioSession
      ) {
        navigator.audioSession.type = 'playback';
      }
    } catch {
      // Ignore unsupported or restricted audioSession environments
    }

    // 2. Create or resume Web AudioContext
    const AudioCtx =
      typeof globalThis !== 'undefined'
        ? globalThis.AudioContext || globalThis.webkitAudioContext
        : null;

    if (!this._ctx && AudioCtx) {
      try {
        this._ctx = new AudioCtx();
      } catch {
        this._ctx = null;
      }
    }

    if (this._ctx) {
      try {
        if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
          const resumePromise = this._ctx.resume();
          if (resumePromise && typeof resumePromise.catch === 'function') {
            resumePromise.catch(() => {});
          }
        }
        // Classic iOS Safari WebAudio unlock: play a 1-sample silent buffer
        if (
          typeof this._ctx.createBuffer === 'function' &&
          typeof this._ctx.createBufferSource === 'function'
        ) {
          const silentBuf = this._ctx.createBuffer(1, 1, 22050);
          const source = this._ctx.createBufferSource();
          source.buffer = silentBuf;
          if (this._ctx.destination && typeof source.connect === 'function') {
            source.connect(this._ctx.destination);
          }
          if (typeof source.start === 'function') {
            source.start(0);
          }
        }
      } catch {
        // Ignore unlock errors on restricted or mocked contexts
      }
    }

    // 3. Prime silent <audio loop playsinline> to route through playback channel
    this._ensureSilentAudio();
    this._playSilentAudio();

    return this._ctx;
  }

  getContext() {
    return this._ctx;
  }

  /**
   * Starts or stops the silent keep-alive audio loop and Screen Wake Lock.
   * Also attaches a visibilitychange listener to recover after backgrounding.
   */
  setPlaybackActive(active) {
    if (this._disposed) {
      return;
    }

    const nextActive = Boolean(active);
    this._playbackActive = nextActive;

    if (nextActive) {
      this._attachVisibilityListener();
      this._ensureSilentAudio();
      this._playSilentAudio();
      this._resumeContextIfNeeded();
      this._requestWakeLock();
    } else {
      this._pauseSilentAudio();
      this._releaseWakeLock();
    }
  }

  isWakeLockActive() {
    return Boolean(this._wakeLockActive && this._wakeLock && !this._wakeLock.released);
  }

  onWakeLockChange(cb) {
    if (typeof cb !== 'function') {
      return () => {};
    }
    this._wakeLockListeners.add(cb);
    return () => {
      this._wakeLockListeners.delete(cb);
    };
  }

  dispose() {
    if (this._disposed) {
      return;
    }
    this._disposed = true;
    this._playbackActive = false;

    this._detachVisibilityListener();
    this._releaseWakeLock();
    this._pauseSilentAudio();

    if (this._silentAudio) {
      try {
        this._silentAudio.removeAttribute?.('src');
        this._silentAudio.load?.();
      } catch {
        // Ignore cleanup errors
      }
      this._silentAudio = null;
    }

    if (this._ctx && typeof this._ctx.close === 'function') {
      try {
        const closePromise = this._ctx.close();
        if (closePromise && typeof closePromise.catch === 'function') {
          closePromise.catch(() => {});
        }
      } catch {
        // Ignore close errors
      }
    }
    this._ctx = null;
    this._wakeLockListeners.clear();
  }

  _ensureSilentAudio() {
    if (this._silentAudio || typeof document === 'undefined' || typeof document.createElement !== 'function') {
      return;
    }

    try {
      const audio = document.createElement('audio');
      if (!audio) {
        return;
      }
      if (!this._silentWavUri) {
        this._silentWavUri = createSilentWavDataUri();
      }
      audio.loop = true;
      audio.playsInline = true;
      audio.preload = 'auto';
      if (typeof audio.setAttribute === 'function') {
        audio.setAttribute('playsinline', '');
        audio.setAttribute('webkit-playsinline', '');
      }
      audio.src = this._silentWavUri;
      this._silentAudio = audio;
    } catch {
      this._silentAudio = null;
    }
  }

  _playSilentAudio() {
    if (!this._silentAudio || typeof this._silentAudio.play !== 'function') {
      return;
    }
    try {
      const playPromise = this._silentAudio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {});
      }
    } catch {
      // Ignore autoplay errors
    }
  }

  _pauseSilentAudio() {
    if (!this._silentAudio || typeof this._silentAudio.pause !== 'function') {
      return;
    }
    try {
      this._silentAudio.pause();
    } catch {
      // Ignore pause errors
    }
  }

  _resumeContextIfNeeded() {
    if (this._ctx && this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
      try {
        const p = this._ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      } catch {
        // Ignore resume errors
      }
    }
  }

  async _requestWakeLock() {
    if (
      this._disposed ||
      !this._playbackActive ||
      typeof navigator === 'undefined' ||
      !navigator.wakeLock ||
      typeof navigator.wakeLock.request !== 'function'
    ) {
      return;
    }

    if (this._wakeLock && !this._wakeLock.released) {
      return;
    }

    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!sentinel) {
        return;
      }

      if (this._disposed || !this._playbackActive) {
        try {
          await sentinel.release();
        } catch {
          // Ignore release errors
        }
        return;
      }

      this._wakeLock = sentinel;
      if (typeof sentinel.addEventListener === 'function') {
        sentinel.addEventListener('release', this._handleWakeLockRelease);
      }
      this._setWakeLockState(true);
    } catch {
      this._setWakeLockState(false);
    }
  }

  _releaseWakeLock() {
    const sentinel = this._wakeLock;
    this._wakeLock = null;
    if (sentinel) {
      if (typeof sentinel.removeEventListener === 'function') {
        sentinel.removeEventListener('release', this._handleWakeLockRelease);
      }
      if (typeof sentinel.release === 'function') {
        try {
          const p = sentinel.release();
          if (p && typeof p.catch === 'function') {
            p.catch(() => {});
          }
        } catch {
          // Ignore release errors
        }
      }
    }
    this._setWakeLockState(false);
  }

  _handleWakeLockRelease() {
    this._wakeLock = null;
    this._setWakeLockState(false);
  }

  _setWakeLockState(active) {
    const next = Boolean(active);
    if (this._wakeLockActive === next) {
      return;
    }
    this._wakeLockActive = next;
    for (const listener of this._wakeLockListeners) {
      try {
        listener(next);
      } catch {
        // Isolate listener errors
      }
    }
  }

  _attachVisibilityListener() {
    if (
      this._visibilityListenerAttached ||
      typeof document === 'undefined' ||
      typeof document.addEventListener !== 'function'
    ) {
      return;
    }
    document.addEventListener('visibilitychange', this._handleVisibilityChange);
    this._visibilityListenerAttached = true;
  }

  _detachVisibilityListener() {
    if (
      !this._visibilityListenerAttached ||
      typeof document === 'undefined' ||
      typeof document.removeEventListener !== 'function'
    ) {
      return;
    }
    document.removeEventListener('visibilitychange', this._handleVisibilityChange);
    this._visibilityListenerAttached = false;
  }

  _handleVisibilityChange() {
    if (this._disposed || !this._playbackActive) {
      return;
    }
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this._resumeContextIfNeeded();
      this._playSilentAudio();
      this._requestWakeLock();
    }
  }
}
