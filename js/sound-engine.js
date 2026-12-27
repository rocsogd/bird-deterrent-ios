/**
 * Zero-dependency Web Audio API bio-acoustic bird/pigeon deterrent synthesizer.
 *
 * Scientific note:
 * Pigeons (Columba livia) hear roughly 50 Hz–10 kHz with peak sensitivity
 * around 1–4 kHz, and cannot hear ultrasound (> 20 kHz). Effective deterrence
 * therefore targets the 1.3–5.4 kHz range with naturalistic predator, alarm,
 * and startle acoustics plus anti-habituation pitch/tempo variation.
 */

export const SOUND_MODES = {
  SMART: 'smart',
  REAL_RAPTOR: 'real_raptor',
  WING_CLAP: 'wing_clap',
  SHOCK_CRACK: 'shock_crack',
  RAPTOR: 'raptor',
  ALARM: 'alarm',
  STARTLE: 'startle',
  HIGH_FREQ: 'high_freq',
};

export const MODE_META = {
  [SOUND_MODES.SMART]: {
    id: SOUND_MODES.SMART,
    name: '智能破免疫（推薦）',
    subtitle: '自動混播真實猛禽原聲（遊隼／麻鷹／紅尾鵟）、拍翼驚飛、爆響衝擊與自訂錄音，徹底打破白鴿免疫',
    freqLabel: '真實原聲＋全頻混播',
    effective: '最強綜合：真實天敵錄音＋穿窗低中頻衝擊＋防適應輪播',
    warning: '',
  },
  [SOUND_MODES.REAL_RAPTOR]: {
    id: SOUND_MODES.REAL_RAPTOR,
    name: '真實猛禽原聲（3款輪播）',
    subtitle: '直接輪播內置真實自然錄音：香港頭號白鴿天敵「遊隼」、本地「麻鷹」及「紅尾鵟」原聲尖嘯',
    freqLabel: '真實 MP3 錄音（無電子味）',
    effective: '極高：100% 真實天敵叫聲，經過穿窗響度強化與微幅變速防適應',
    warning: '',
  },
  [SOUND_MODES.WING_CLAP]: {
    id: SOUND_MODES.WING_CLAP,
    name: '白鴿驚飛拍翼',
    subtitle: '還原白鴿受驚起飛時的翼尖互拍爆音與 9–12 Hz 急促拍翼氣流聲，觸發同類本能起飛反射',
    freqLabel: '0.6–3.5 kHz（強穿窗）',
    effective: '極高（最難免疫）：鳥類學證實同類驚飛拍翼聲屬硬編碼逃生訊號',
    warning: '',
  },
  [SOUND_MODES.SHOCK_CRACK]: {
    id: SOUND_MODES.SHOCK_CRACK,
    name: '超瞬態爆響衝擊',
    subtitle: '極速 <1.5ms 上升沿寬頻爆裂＋不規則金屬猛擊連發，專破隔窗衰減與深度免疫',
    freqLabel: '0.65–4.2 kHz（極強穿窗）',
    effective: '極高（隔窗首選）：強低中頻瞬態聲壓，有效穿透玻璃觸發驚嚇反射',
    warning: '衝擊聲較突兀響亮，建議先用中音量測試避免嚇到家人或鄰居',
  },
  [SOUND_MODES.RAPTOR]: {
    id: SOUND_MODES.RAPTOR,
    name: '猛禽天敵叫聲',
    subtitle: '模擬鷹隼俯衝嘶啞尖嘯（3.6→1.5 kHz 滑降配粗礪顫音與氣流共鳴），觸發天敵逃避本能',
    freqLabel: '1.5–3.6 kHz',
    effective: '高：精準命中白鴿聽覺敏感帶（白鴿聽力 50 Hz–10 kHz，峰值 1–4 kHz）',
    warning: '',
  },
  [SOUND_MODES.ALARM]: {
    id: SOUND_MODES.ALARM,
    name: '鳥群警戒急鳴',
    subtitle: '6–10 連發短促都市雀鳥驚慌警報叫聲，模擬同類發出危險撤離訊號',
    freqLabel: '2.2–5.4 kHz',
    effective: '高：白鴿對同類警戒聲反應敏捷，適合開窗或配合室外喇叭使用',
    warning: '',
  },
  [SOUND_MODES.STARTLE]: {
    id: SOUND_MODES.STARTLE,
    name: '瞬間驚嚇脈衝',
    subtitle: '清脆高通白噪音爆裂聲配不諧和雙音掃頻，即時驚飛停棲白鴿',
    freqLabel: '1.3–4.8 kHz',
    effective: '高（即時）：適合目擊白鴿停落時手動點按即時趕走',
    warning: '聲效較突然，建議先以中等音量測試，避免驚嚇旁人或影響鄰居',
  },
  [SOUND_MODES.HIGH_FREQ]: {
    id: SOUND_MODES.HIGH_FREQ,
    name: '高頻脈衝驅離',
    subtitle: '7–14 kHz 柔和包絡脈衝掃頻（註：白鴿聽力上限約 10 kHz，且玻璃會嚴重阻隔高頻）',
    freqLabel: '7–14 kHz',
    effective: '中低：僅作輔助模式，隔窗使用時穿透力弱於低中頻模式',
    warning: '寵物與兒童安全提示：貓狗及幼童對 7–14 kHz 高頻極為敏感，附近有寵物或小朋友時請勿使用',
  },
};

const SMART_POOL = [
  SOUND_MODES.WING_CLAP,
  SOUND_MODES.SHOCK_CRACK,
  SOUND_MODES.RAPTOR,
  SOUND_MODES.ALARM,
  SOUND_MODES.STARTLE,
];

function createSoftClipCurve(drive = 2.4) {
  const samples = 256;
  const curve = new Float32Array(samples);
  const norm = Math.tanh(drive);
  for (let i = 0; i < samples; i += 1) {
    const x = (i * 2) / (samples - 1) - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}

function clamp(val, min, max) {
  if (typeof val !== 'number' || Number.isNaN(val)) {
    return min;
  }
  return Math.min(max, Math.max(min, val));
}

function setParamValueAtTime(param, value, time) {
  if (!param) return;
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(value, time);
  } else {
    param.value = value;
  }
}

function linearRampParam(param, value, time) {
  if (!param) return;
  if (typeof param.linearRampToValueAtTime === 'function') {
    param.linearRampToValueAtTime(value, time);
  } else {
    setParamValueAtTime(param, value, time);
  }
}

function expRampParam(param, value, time) {
  if (!param) return;
  const safeVal = Math.max(0.0001, value);
  if (typeof param.exponentialRampToValueAtTime === 'function') {
    param.exponentialRampToValueAtTime(safeVal, time);
  } else {
    linearRampParam(param, safeVal, time);
  }
}

function setTargetParam(param, value, startTime, timeConstant) {
  if (!param) return;
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(value, startTime, timeConstant);
  } else {
    setParamValueAtTime(param, value, startTime);
  }
}

function cancelParam(param, time) {
  if (!param) return;
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(time);
  }
}

export class BirdDeterrentEngine {
  constructor(audioContext = null) {
    this._ctx = null;
    this._voiceBus = null;
    this._windowEQ = null;
    this._shaper = null;
    this._masterGain = null;
    this._compressor = null;
    this._analyser = null;
    this._noiseBuffer = null;
    this._volume = 0.85;
    this._windowBoost = true;
    this._activeVoices = new Set();
    this._lastSmartMode = null;
    this._builtInClips = [];
    this._lastBuiltInClipId = null;
    this._customClips = [];
    this._lastCustomClipId = null;

    if (audioContext) {
      this.setContext(audioContext);
    }
  }

  setContext(ctx) {
    if (ctx === this._ctx && this._masterGain) {
      return;
    }

    this.stopAll();
    this._ctx = ctx || null;
    this._voiceBus = null;
    this._windowEQ = null;
    this._shaper = null;
    this._masterGain = null;
    this._compressor = null;
    this._analyser = null;
    this._noiseBuffer = null;

    if (this._ctx) {
      this._ensureMasterChain();
    }
  }

  _ensureMasterChain() {
    if (!this._ctx || this._masterGain) {
      return Boolean(this._masterGain);
    }

    const ctx = this._ctx;
    const now = ctx.currentTime || 0;
    const voiceBus = ctx.createGain();
    setParamValueAtTime(voiceBus.gain, this._windowBoost ? 1.35 : 1.0, now);

    let lastNode = voiceBus;

    // Window-Penetration EQ: boost 1.4 kHz lower-mid band that penetrates glass best
    if (typeof ctx.createBiquadFilter === 'function') {
      const eq = ctx.createBiquadFilter();
      eq.type = 'peaking';
      setParamValueAtTime(eq.frequency, 1400, now);
      setParamValueAtTime(eq.Q, 0.9, now);
      setParamValueAtTime(eq.gain, this._windowBoost ? 6.5 : 0, now);
      lastNode.connect(eq);
      lastNode = eq;
      this._windowEQ = eq;
    }

    // Soft-clipping loudness maximizer (WaveShaperNode)
    if (typeof ctx.createWaveShaper === 'function') {
      const shaper = ctx.createWaveShaper();
      shaper.curve = createSoftClipCurve(this._windowBoost ? 2.6 : 1.2);
      shaper.oversample = '2x';
      lastNode.connect(shaper);
      lastNode = shaper;
      this._shaper = shaper;
    }

    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      setParamValueAtTime(comp.threshold, -10, now);
      setParamValueAtTime(comp.knee, 10, now);
      setParamValueAtTime(comp.ratio, 12, now);
      setParamValueAtTime(comp.attack, 0.001, now);
      setParamValueAtTime(comp.release, 0.12, now);
      lastNode.connect(comp);
      lastNode = comp;
      this._compressor = comp;
    }

    const masterGain = ctx.createGain();
    setParamValueAtTime(masterGain.gain, this._volume, now);
    lastNode.connect(masterGain);
    lastNode = masterGain;

    if (typeof ctx.createAnalyser === 'function') {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.8;
      lastNode.connect(analyser);
      lastNode = analyser;
      this._analyser = analyser;
    }

    if (ctx.destination && typeof lastNode.connect === 'function') {
      lastNode.connect(ctx.destination);
    }

    this._voiceBus = voiceBus;
    this._masterGain = masterGain;
    return true;
  }

  setWindowBoost(enabled) {
    this._windowBoost = Boolean(enabled);
    if (this._ctx) {
      const now = this._ctx.currentTime || 0;
      if (this._voiceBus) {
        setTargetParam(this._voiceBus.gain, this._windowBoost ? 1.35 : 1.0, now, 0.02);
      }
      if (this._windowEQ) {
        setTargetParam(this._windowEQ.gain, this._windowBoost ? 6.5 : 0, now, 0.02);
      }
      if (this._shaper) {
        this._shaper.curve = createSoftClipCurve(this._windowBoost ? 2.6 : 1.2);
      }
    }
    return this._windowBoost;
  }

  isWindowBoostEnabled() {
    return this._windowBoost;
  }

  setBuiltInClips(clips) {
    if (!Array.isArray(clips)) {
      this._builtInClips = [];
      return;
    }
    this._builtInClips = clips.filter((c) => c && c.id && c.buffer);
  }

  getBuiltInClips() {
    return this._builtInClips.slice();
  }

  playBuiltInClip(clipId, { randomize = true, intensity = 1 } = {}) {
    const clip = this._builtInClips.find((c) => c.id === clipId);
    if (!clip) {
      return { mode: SOUND_MODES.REAL_RAPTOR, clipName: '', durationMs: 0 };
    }
    return this._playAudioBufferClip(clip, SOUND_MODES.REAL_RAPTOR, { randomize, intensity });
  }

  setCustomClips(clips) {
    if (!Array.isArray(clips)) {
      this._customClips = [];
      return;
    }
    this._customClips = clips.filter((c) => c && c.id && c.buffer);
  }

  getCustomClips() {
    return this._customClips.slice();
  }

  playCustomClip(clipId, { randomize = true, intensity = 1 } = {}) {
    const clip = this._customClips.find((c) => c.id === clipId);
    if (!clip) {
      return { mode: 'custom', clipName: '', durationMs: 0 };
    }
    return this._playAudioBufferClip(clip, 'custom', { randomize, intensity });
  }

  _playAudioBufferClip(clip, modeTag, { randomize = true, intensity = 1 } = {}) {
    if (!clip || !this._ctx || typeof this._ctx.createBufferSource !== 'function') {
      return { mode: modeTag, clipName: clip?.name || '', durationMs: 0 };
    }

    if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
      try {
        const p = this._ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => {});
      } catch {
        // Ignore
      }
    }

    this._ensureMasterChain();
    const ctx = this._ctx;
    const now = (ctx.currentTime || 0) + 0.005;
    const src = ctx.createBufferSource();
    src.buffer = clip.buffer;

    const rate = randomize ? 1 + (Math.random() * 2 - 1) * 0.045 : 1;
    if (src.playbackRate) {
      setParamValueAtTime(src.playbackRate, rate, now);
    }

    const voiceGain = ctx.createGain();
    setParamValueAtTime(voiceGain.gain, clamp(Number(intensity), 0.1, 1.5), now);
    src.connect(voiceGain);
    voiceGain.connect(this._voiceBus || this._masterGain);

    const rawDur = Number(clip.buffer.duration) || 1.5;
    const maxPlaySec = Number(clip.maxPlaySec) > 0 ? Number(clip.maxPlaySec) : 4.2;
    const playDur = Math.min(maxPlaySec, rawDur / rate);
    src.start(now);
    src.stop(now + playDur + 0.02);

    this._registerVoice(voiceGain, [src]);
    return {
      mode: modeTag,
      clipId: clip.id,
      clipName: clip.name || '真實猛禽原聲',
      durationMs: Math.round(playDur * 1000),
    };
  }

  setVolume(level) {
    const clamped = clamp(Number(level), 0, 1);
    this._volume = clamped;
    if (this._masterGain && this._ctx) {
      const now = this._ctx.currentTime || 0;
      setTargetParam(this._masterGain.gain, clamped, now, 0.015);
    }
    return this._volume;
  }

  getVolume() {
    return this._volume;
  }

  getAnalyser() {
    if (this._ctx && !this._masterGain) {
      this._ensureMasterChain();
    }
    return this._analyser;
  }

  playMode(mode, { randomize = true, intensity = 1 } = {}) {
    const clampedIntensity = clamp(Number(intensity), 0.1, 1.5);
    let resolvedMode = mode;
    let isSmart = false;

    if (mode === SOUND_MODES.REAL_RAPTOR) {
      if (this._builtInClips.length > 0) {
        const pool = this._builtInClips.length > 1
          ? this._builtInClips.filter((c) => c.id !== this._lastBuiltInClipId)
          : this._builtInClips;
        const chosen = pool[Math.floor(Math.random() * pool.length)] || this._builtInClips[0];
        this._lastBuiltInClipId = chosen.id;
        return this._playAudioBufferClip(chosen, SOUND_MODES.REAL_RAPTOR, {
          randomize,
          intensity: clampedIntensity,
        });
      }
      // Fallback if MP3s are still decoding on the very first tap
      resolvedMode = SOUND_MODES.RAPTOR;
    } else if (mode === SOUND_MODES.SMART) {
      isSmart = true;
      const realPool = [
        ...this._customClips.map((c) => ({ clip: c, tag: 'custom' })),
        ...this._builtInClips.map((c) => ({ clip: c, tag: SOUND_MODES.REAL_RAPTOR })),
      ];
      if (realPool.length > 0 && Math.random() < 0.55) {
        const filtered = realPool.length > 1
          ? realPool.filter((item) => item.clip.id !== this._lastCustomClipId && item.clip.id !== this._lastBuiltInClipId)
          : realPool;
        const pick = filtered[Math.floor(Math.random() * filtered.length)] || realPool[0];
        if (pick.tag === 'custom') {
          this._lastCustomClipId = pick.clip.id;
        } else {
          this._lastBuiltInClipId = pick.clip.id;
        }
        return this._playAudioBufferClip(pick.clip, pick.tag, {
          randomize,
          intensity: clampedIntensity,
        });
      }

      const candidates = SMART_POOL.filter((m) => m !== this._lastSmartMode);
      resolvedMode = candidates[Math.floor(Math.random() * candidates.length)] || SOUND_MODES.WING_CLAP;
      this._lastSmartMode = resolvedMode;
    } else if (!Object.values(SOUND_MODES).includes(mode)) {
      resolvedMode = SOUND_MODES.WING_CLAP;
    }

    if (!this._ctx) {
      return { mode: resolvedMode, durationMs: 0 };
    }

    if (this._ctx.state === 'suspended' && typeof this._ctx.resume === 'function') {
      try {
        const p = this._ctx.resume();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {});
        }
      } catch {
        // Ignore resume errors
      }
    }

    this._ensureMasterChain();

    const now = this._ctx.currentTime || 0;
    const variation = isSmart ? 0.12 : randomize ? 0.08 : 0;
    const pitchScale = variation > 0 ? 1 + (Math.random() * 2 - 1) * variation : 1;
    const tempoScale = variation > 0 ? 1 + (Math.random() * 2 - 1) * variation : 1;

    let totalDurationSec = this._dispatchSynthesis(resolvedMode, {
      startTime: now + 0.005,
      pitchScale,
      tempoScale,
      intensity: clampedIntensity,
    });

    // In smart mode, optionally chain a short complementary burst
    if (isSmart && randomize && Math.random() < 0.45) {
      const others = SMART_POOL.filter((m) => m !== resolvedMode);
      const secondaryMode = others[Math.floor(Math.random() * others.length)];
      const gapSec = 0.12 + Math.random() * 0.12;
      const secondaryPitch = 1 + (Math.random() * 2 - 1) * 0.12;
      const secondaryTempo = 0.72 + Math.random() * 0.18;
      const secondaryDur = this._dispatchSynthesis(secondaryMode, {
        startTime: now + 0.005 + totalDurationSec + gapSec,
        pitchScale: secondaryPitch,
        tempoScale: secondaryTempo,
        intensity: clampedIntensity * 0.75,
      });
      totalDurationSec += gapSec + secondaryDur;
    }

    return {
      mode: resolvedMode,
      durationMs: Math.round(totalDurationSec * 1000),
    };
  }

  stopAll() {
    const now = this._ctx ? this._ctx.currentTime || 0 : 0;
    const fadeSec = 0.025;

    for (const voice of this._activeVoices) {
      try {
        if (voice.gain && voice.gain.gain) {
          cancelParam(voice.gain.gain, now);
          const currentGain =
            typeof voice.gain.gain.value === 'number' && voice.gain.gain.value > 0.0001
              ? voice.gain.gain.value
              : 0.5;
          setParamValueAtTime(voice.gain.gain, currentGain, now);
          linearRampParam(voice.gain.gain, 0.0001, now + fadeSec);
        }
        for (const src of voice.sources) {
          try {
            if (typeof src.stop === 'function') {
              src.stop(now + fadeSec + 0.005);
            }
          } catch {
            // Source may already be stopped
          }
        }
      } catch {
        // Ignore cleanup errors
      }
    }
    this._activeVoices.clear();
  }

  _dispatchSynthesis(mode, opts) {
    switch (mode) {
      case SOUND_MODES.WING_CLAP:
        return this._playWingClap(opts);
      case SOUND_MODES.SHOCK_CRACK:
        return this._playShockCrack(opts);
      case SOUND_MODES.RAPTOR:
        return this._playRaptor(opts);
      case SOUND_MODES.ALARM:
        return this._playAlarm(opts);
      case SOUND_MODES.STARTLE:
        return this._playStartle(opts);
      case SOUND_MODES.HIGH_FREQ:
        return this._playHighFreq(opts);
      default:
        return this._playWingClap(opts);
    }
  }

  _getOutputNode() {
    return this._voiceBus || this._masterGain;
  }

  /**
   * Conspecific Pigeon Wing-Clap Flush:
   * Sharp wing-tip clap (<2ms transient) followed by rapid 9-12 Hz frantic
   * wing-flap air-whoosh bursts mimicking a startled pigeon flock taking off.
   */
  _playWingClap({ startTime, pitchScale, tempoScale, intensity }) {
    const ctx = this._ctx;
    const voiceGain = ctx.createGain();
    setParamValueAtTime(voiceGain.gain, 1, startTime);
    voiceGain.connect(this._getOutputNode());

    const sources = [];
    const noiseBuf = this._getWhiteNoiseBuffer();
    let cursor = startTime;

    // 1. Sharp wing-tip clap(s) (1-2 dry percussive snaps)
    const clapCount = Math.random() < 0.5 ? 2 : 1;
    for (let c = 0; c < clapCount; c += 1) {
      const clapDur = 0.048 * tempoScale;
      if (noiseBuf && typeof ctx.createBufferSource === 'function') {
        const snap = ctx.createBufferSource();
        snap.buffer = noiseBuf;
        const snapGain = ctx.createGain();
        setParamValueAtTime(snapGain.gain, 0.0001, cursor);
        linearRampParam(snapGain.gain, 1.0 * intensity, cursor + 0.0018);
        expRampParam(snapGain.gain, 0.0001, cursor + clapDur);

        if (typeof ctx.createBiquadFilter === 'function') {
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          setParamValueAtTime(bp.frequency, (1650 + c * 350) * pitchScale, cursor);
          setParamValueAtTime(bp.Q, 0.9, cursor);
          snap.connect(bp);
          bp.connect(snapGain);
        } else {
          snap.connect(snapGain);
        }

        snapGain.connect(voiceGain);
        snap.start(cursor);
        snap.stop(cursor + clapDur + 0.01);
        sources.push(snap);
      }

      // Low-mid percussive body punch (glass-penetrating)
      const punch = ctx.createOscillator();
      punch.type = 'triangle';
      setParamValueAtTime(punch.frequency, 420 * pitchScale, cursor);
      expRampParam(punch.frequency, 140 * pitchScale, cursor + clapDur);
      const punchGain = ctx.createGain();
      setParamValueAtTime(punchGain.gain, 0.0001, cursor);
      linearRampParam(punchGain.gain, 0.72 * intensity, cursor + 0.002);
      expRampParam(punchGain.gain, 0.0001, cursor + clapDur);
      punch.connect(punchGain);
      punchGain.connect(voiceGain);
      punch.start(cursor);
      punch.stop(cursor + clapDur + 0.01);
      sources.push(punch);

      cursor += (0.065 + Math.random() * 0.025) * tempoScale;
    }

    // 2. Rapid frantic wing-flap flutter (6-9 flaps at ~9-12 Hz)
    const flapCount = 6 + Math.floor(Math.random() * 4);
    for (let i = 0; i < flapCount; i += 1) {
      const progress = i / flapCount;
      const flapDur = (0.055 + progress * 0.02) * tempoScale;
      const gapDur = (0.032 + Math.random() * 0.018) * tempoScale;
      const amp = (0.85 - progress * 0.35) * intensity;

      if (noiseBuf && typeof ctx.createBufferSource === 'function') {
        const whoosh = ctx.createBufferSource();
        whoosh.buffer = noiseBuf;
        const wGain = ctx.createGain();
        setParamValueAtTime(wGain.gain, 0.0001, cursor);
        linearRampParam(wGain.gain, amp, cursor + flapDur * 0.22);
        expRampParam(wGain.gain, 0.0001, cursor + flapDur);

        if (typeof ctx.createBiquadFilter === 'function') {
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          setParamValueAtTime(bp.frequency, (950 + (i % 2) * 450) * pitchScale, cursor);
          setParamValueAtTime(bp.Q, 1.3, cursor);
          whoosh.connect(bp);
          bp.connect(wGain);
        } else {
          whoosh.connect(wGain);
        }

        wGain.connect(voiceGain);
        whoosh.start(cursor);
        whoosh.stop(cursor + flapDur + 0.01);
        sources.push(whoosh);
      }

      // Subtle low-frequency wing thump
      const thump = ctx.createOscillator();
      thump.type = 'sine';
      setParamValueAtTime(thump.frequency, (260 - progress * 60) * pitchScale, cursor);
      expRampParam(thump.frequency, 110 * pitchScale, cursor + flapDur);
      const tGain = ctx.createGain();
      setParamValueAtTime(tGain.gain, 0.0001, cursor);
      linearRampParam(tGain.gain, amp * 0.45, cursor + 0.008);
      expRampParam(tGain.gain, 0.0001, cursor + flapDur);
      thump.connect(tGain);
      tGain.connect(voiceGain);
      thump.start(cursor);
      thump.stop(cursor + flapDur + 0.01);
      sources.push(thump);

      cursor += flapDur + gapDur;
    }

    this._registerVoice(voiceGain, sources);
    return Math.max(0.2, cursor - startTime);
  }

  /**
   * Ultra-Transient Acoustic Startle Shock:
   * 2-3 irregular <1.5ms broadband dry cracks + chaotic inharmonic metallic
   * bursts focused in 650 Hz - 4.2 kHz for maximum window penetration & ASR.
   */
  _playShockCrack({ startTime, pitchScale, tempoScale, intensity }) {
    const ctx = this._ctx;
    const voiceGain = ctx.createGain();
    setParamValueAtTime(voiceGain.gain, 1, startTime);
    voiceGain.connect(this._getOutputNode());

    const sources = [];
    const noiseBuf = this._getWhiteNoiseBuffer();
    const hitCount = 2 + (Math.random() < 0.55 ? 1 : 0); // 2 or 3 irregular cracks
    let cursor = startTime;

    for (let h = 0; h < hitCount; h += 1) {
      const crackDur = (0.09 + Math.random() * 0.04) * tempoScale;
      const gap = (0.08 + Math.random() * 0.16) * tempoScale; // intentionally irregular

      // Broadband razor-sharp crack
      if (noiseBuf && typeof ctx.createBufferSource === 'function') {
        const burst = ctx.createBufferSource();
        burst.buffer = noiseBuf;
        const bGain = ctx.createGain();
        setParamValueAtTime(bGain.gain, 0.0001, cursor);
        linearRampParam(bGain.gain, 1.0 * intensity, cursor + 0.0012);
        expRampParam(bGain.gain, 0.0001, cursor + crackDur);

        if (typeof ctx.createBiquadFilter === 'function') {
          const bp = ctx.createBiquadFilter();
          bp.type = 'bandpass';
          setParamValueAtTime(bp.frequency, (1450 + h * 320) * pitchScale, cursor);
          setParamValueAtTime(bp.Q, 0.7, cursor);
          burst.connect(bp);
          bp.connect(bGain);
        } else {
          burst.connect(bGain);
        }

        bGain.connect(voiceGain);
        burst.start(cursor);
        burst.stop(cursor + crackDur + 0.01);
        sources.push(burst);
      }

      // Chaotic inharmonic metallic slap pair (ratios 1 : 1.732)
      const baseF = (780 + Math.random() * 480) * pitchScale;
      for (const ratio of [1, 1.732]) {
        const osc = ctx.createOscillator();
        osc.type = ratio === 1 ? 'sawtooth' : 'square';
        setParamValueAtTime(osc.frequency, baseF * ratio * 1.45, cursor);
        expRampParam(osc.frequency, baseF * ratio * 0.78, cursor + crackDur);

        const oGain = ctx.createGain();
        setParamValueAtTime(oGain.gain, 0.0001, cursor);
        linearRampParam(oGain.gain, (ratio === 1 ? 0.65 : 0.45) * intensity, cursor + 0.0015);
        expRampParam(oGain.gain, 0.0001, cursor + crackDur);

        osc.connect(oGain);
        oGain.connect(voiceGain);
        osc.start(cursor);
        osc.stop(cursor + crackDur + 0.01);
        sources.push(osc);
      }

      cursor += crackDur + gap;
    }

    this._registerVoice(voiceGain, sources);
    return Math.max(0.15, cursor - startTime);
  }

  _registerVoice(gain, sources) {
    const voice = { gain, sources };
    this._activeVoices.add(voice);

    let remaining = sources.length;
    const onSourceEnded = () => {
      remaining -= 1;
      if (remaining <= 0) {
        this._activeVoices.delete(voice);
        try {
          gain.disconnect?.();
        } catch {
          // Ignore disconnect errors
        }
      }
    };

    for (const src of sources) {
      if (src && typeof src === 'object') {
        src.onended = onSourceEnded;
      }
    }

    return voice;
  }

  _getWhiteNoiseBuffer() {
    if (this._noiseBuffer || !this._ctx || typeof this._ctx.createBuffer !== 'function') {
      return this._noiseBuffer;
    }
    const sampleRate = this._ctx.sampleRate || 44100;
    const length = Math.floor(sampleRate * 1.5);
    const buffer = this._ctx.createBuffer(1, length, sampleRate);
    if (buffer && typeof buffer.getChannelData === 'function') {
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
    }
    this._noiseBuffer = buffer;
    return buffer;
  }

  /**
   * Hawk/falcon descending screech (3.6 kHz -> 1.5 kHz) using Sawtooth + Triangle
   * oscillators with FM vibrato + bandpass-filtered noise formant.
   */
  _playRaptor({ startTime, pitchScale, tempoScale, intensity }) {
    const ctx = this._ctx;
    const duration = 0.95 * tempoScale;
    const endTime = startTime + duration;
    const voiceGain = ctx.createGain();
    voiceGain.connect(this._getOutputNode());

    setParamValueAtTime(voiceGain.gain, 0.0001, startTime);
    linearRampParam(voiceGain.gain, 0.72 * intensity, startTime + 0.035);
    linearRampParam(voiceGain.gain, 0.58 * intensity, startTime + duration * 0.65);
    expRampParam(voiceGain.gain, 0.0001, endTime);

    const startFreq = 3600 * pitchScale;
    const midFreq = 2650 * pitchScale;
    const endFreq = 1500 * pitchScale;

    // Primary Sawtooth oscillator
    const saw = ctx.createOscillator();
    saw.type = 'sawtooth';
    setParamValueAtTime(saw.frequency, startFreq, startTime);
    expRampParam(saw.frequency, midFreq, startTime + duration * 0.35);
    expRampParam(saw.frequency, endFreq, endTime);

    // Harmonic Triangle oscillator
    const tri = ctx.createOscillator();
    tri.type = 'triangle';
    setParamValueAtTime(tri.frequency, startFreq * 0.5, startTime);
    expRampParam(tri.frequency, midFreq * 0.5, startTime + duration * 0.35);
    expRampParam(tri.frequency, endFreq * 0.5, endTime);

    // FM vibrato LFO
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    setParamValueAtTime(lfo.frequency, 32 * pitchScale, startTime);
    const lfoGain = ctx.createGain();
    setParamValueAtTime(lfoGain.gain, 95 * pitchScale, startTime);
    lfo.connect(lfoGain);
    if (saw.frequency) lfoGain.connect(saw.frequency);
    if (tri.frequency) lfoGain.connect(tri.frequency);

    const sawGain = ctx.createGain();
    setParamValueAtTime(sawGain.gain, 0.55, startTime);
    const triGain = ctx.createGain();
    setParamValueAtTime(triGain.gain, 0.45, startTime);

    // Syrinx resonant bandpass filter for oscillator blend
    if (typeof ctx.createBiquadFilter === 'function') {
      const formant = ctx.createBiquadFilter();
      formant.type = 'bandpass';
      setParamValueAtTime(formant.frequency, 2600 * pitchScale, startTime);
      expRampParam(formant.frequency, 1800 * pitchScale, endTime);
      setParamValueAtTime(formant.Q, 2.2, startTime);

      saw.connect(sawGain);
      tri.connect(triGain);
      sawGain.connect(formant);
      triGain.connect(formant);
      formant.connect(voiceGain);
    } else {
      saw.connect(sawGain);
      tri.connect(triGain);
      sawGain.connect(voiceGain);
      triGain.connect(voiceGain);
    }

    const sources = [saw, tri, lfo];

    // Bandpass-filtered noise formant for breathy avian cry
    const noiseBuf = this._getWhiteNoiseBuffer();
    if (noiseBuf && typeof ctx.createBufferSource === 'function') {
      const noise = ctx.createBufferSource();
      noise.buffer = noiseBuf;

      const noiseGain = ctx.createGain();
      setParamValueAtTime(noiseGain.gain, 0.28, startTime);
      expRampParam(noiseGain.gain, 0.0001, endTime);

      if (typeof ctx.createBiquadFilter === 'function') {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        setParamValueAtTime(bp.frequency, 2800 * pitchScale, startTime);
        expRampParam(bp.frequency, 1750 * pitchScale, endTime);
        setParamValueAtTime(bp.Q, 3.8, startTime);
        noise.connect(bp);
        bp.connect(noiseGain);
      } else {
        noise.connect(noiseGain);
      }

      noiseGain.connect(voiceGain);
      noise.start(startTime);
      noise.stop(endTime + 0.01);
      sources.push(noise);
    }

    saw.start(startTime);
    tri.start(startTime);
    lfo.start(startTime);
    saw.stop(endTime + 0.01);
    tri.stop(endTime + 0.01);
    lfo.stop(endTime + 0.01);

    this._registerVoice(voiceGain, sources);
    return duration;
  }

  /**
   * Rapid staccato urban bird distress/alarm chirps (6-10 chirps sweeping
   * 2.2-5.4 kHz with crisp envelopes).
   */
  _playAlarm({ startTime, pitchScale, tempoScale, intensity }) {
    const ctx = this._ctx;
    const chirpCount = 6 + Math.floor(Math.random() * 5); // 6..10
    const voiceGain = ctx.createGain();
    setParamValueAtTime(voiceGain.gain, 1, startTime);
    voiceGain.connect(this._getOutputNode());

    const sources = [];
    let cursor = startTime;

    for (let i = 0; i < chirpCount; i += 1) {
      const chirpDur = (0.055 + Math.random() * 0.025) * tempoScale;
      const gapDur = (0.035 + Math.random() * 0.03) * tempoScale;
      const chirpEnd = cursor + chirpDur;

      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'sawtooth';

      const baseLow = (2200 + Math.random() * 700) * pitchScale;
      const baseHigh = (4300 + Math.random() * 1100) * pitchScale; // up to ~5.4 kHz
      const peakFreq = Math.min(5400 * pitchScale, baseHigh);

      // Alternate up-down urgency contour
      setParamValueAtTime(osc.frequency, baseLow, cursor);
      expRampParam(osc.frequency, peakFreq, cursor + chirpDur * 0.45);
      expRampParam(osc.frequency, baseLow * 1.12, chirpEnd);

      const env = ctx.createGain();
      setParamValueAtTime(env.gain, 0.0001, cursor);
      linearRampParam(env.gain, 0.68 * intensity, cursor + 0.007);
      expRampParam(env.gain, 0.0001, chirpEnd);

      if (typeof ctx.createBiquadFilter === 'function') {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        setParamValueAtTime(bp.frequency, 3600 * pitchScale, cursor);
        setParamValueAtTime(bp.Q, 1.5, cursor);
        osc.connect(bp);
        bp.connect(env);
      } else {
        osc.connect(env);
      }

      env.connect(voiceGain);
      osc.start(cursor);
      osc.stop(chirpEnd + 0.008);
      sources.push(osc);

      cursor = chirpEnd + gapDur;
    }

    this._registerVoice(voiceGain, sources);
    return Math.max(0.1, cursor - startTime);
  }

  /**
   * Crisp high-pass white-noise crack impulse + dissonant dual-tone sweep
   * (1.3-4.8 kHz) to startle perched pigeons immediately.
   */
  _playStartle({ startTime, pitchScale, tempoScale, intensity }) {
    const ctx = this._ctx;
    const duration = 0.48 * tempoScale;
    const endTime = startTime + duration;

    const voiceGain = ctx.createGain();
    setParamValueAtTime(voiceGain.gain, 1, startTime);
    voiceGain.connect(this._getOutputNode());

    const sources = [];

    // 1. Crisp high-pass white-noise crack impulse
    const noiseBuf = this._getWhiteNoiseBuffer();
    if (noiseBuf && typeof ctx.createBufferSource === 'function') {
      const crack = ctx.createBufferSource();
      crack.buffer = noiseBuf;

      const crackGain = ctx.createGain();
      const crackDur = Math.min(0.14 * tempoScale, duration);
      setParamValueAtTime(crackGain.gain, 0.0001, startTime);
      linearRampParam(crackGain.gain, 0.95 * intensity, startTime + 0.003);
      expRampParam(crackGain.gain, 0.0001, startTime + crackDur);

      if (typeof ctx.createBiquadFilter === 'function') {
        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        setParamValueAtTime(hpf.frequency, 2400 * pitchScale, startTime);
        setParamValueAtTime(hpf.Q, 1.2, startTime);
        crack.connect(hpf);
        hpf.connect(crackGain);
      } else {
        crack.connect(crackGain);
      }

      crackGain.connect(voiceGain);
      crack.start(startTime);
      crack.stop(startTime + crackDur + 0.01);
      sources.push(crack);
    }

    // 2. Dissonant dual-tone sweep (1.3-4.8 kHz, tritone ratio ~1.414)
    const toneEnv = ctx.createGain();
    setParamValueAtTime(toneEnv.gain, 0.0001, startTime);
    linearRampParam(toneEnv.gain, 0.65 * intensity, startTime + 0.012);
    expRampParam(toneEnv.gain, 0.0001, endTime);
    toneEnv.connect(voiceGain);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    setParamValueAtTime(oscA.frequency, 1300 * pitchScale, startTime);
    expRampParam(oscA.frequency, 3400 * pitchScale, startTime + duration * 0.45);
    expRampParam(oscA.frequency, 1900 * pitchScale, endTime);

    const oscB = ctx.createOscillator();
    oscB.type = 'square';
    setParamValueAtTime(oscB.frequency, 1840 * pitchScale, startTime);
    expRampParam(oscB.frequency, 4800 * pitchScale, startTime + duration * 0.45);
    expRampParam(oscB.frequency, 2680 * pitchScale, endTime);

    const gainA = ctx.createGain();
    setParamValueAtTime(gainA.gain, 0.55, startTime);
    const gainB = ctx.createGain();
    setParamValueAtTime(gainB.gain, 0.35, startTime);

    oscA.connect(gainA);
    oscB.connect(gainB);
    gainA.connect(toneEnv);
    gainB.connect(toneEnv);

    oscA.start(startTime);
    oscB.start(startTime);
    oscA.stop(endTime + 0.01);
    oscB.stop(endTime + 0.01);
    sources.push(oscA, oscB);

    this._registerVoice(voiceGain, sources);
    return duration;
  }

  /**
   * Smoothly enveloped 7-14 kHz pulsed frequency sweep.
   */
  _playHighFreq({ startTime, pitchScale, tempoScale, intensity }) {
    const ctx = this._ctx;
    const pulseCount = 4;
    const pulseDur = 0.22 * tempoScale;
    const gapDur = 0.06 * tempoScale;

    const voiceGain = ctx.createGain();
    setParamValueAtTime(voiceGain.gain, 1, startTime);
    voiceGain.connect(this._getOutputNode());

    const sources = [];
    let cursor = startTime;

    for (let i = 0; i < pulseCount; i += 1) {
      const pulseEnd = cursor + pulseDur;
      const osc = ctx.createOscillator();
      osc.type = 'sine';

      const lowFreq = clamp(7000 * pitchScale, 6500, 9000);
      const highFreq = clamp(14000 * pitchScale, 11000, 15000);

      if (i % 2 === 0) {
        setParamValueAtTime(osc.frequency, lowFreq, cursor);
        expRampParam(osc.frequency, highFreq, pulseEnd);
      } else {
        setParamValueAtTime(osc.frequency, highFreq, cursor);
        expRampParam(osc.frequency, lowFreq, pulseEnd);
      }

      const env = ctx.createGain();
      const attack = Math.min(0.035, pulseDur * 0.25);
      const releaseStart = Math.max(cursor + attack, pulseEnd - 0.04);

      setParamValueAtTime(env.gain, 0.0001, cursor);
      linearRampParam(env.gain, 0.45 * intensity, cursor + attack);
      setParamValueAtTime(env.gain, 0.45 * intensity, releaseStart);
      linearRampParam(env.gain, 0.0001, pulseEnd);

      osc.connect(env);
      env.connect(voiceGain);

      osc.start(cursor);
      osc.stop(pulseEnd + 0.01);
      sources.push(osc);

      cursor = pulseEnd + gapDur;
    }

    this._registerVoice(voiceGain, sources);
    return Math.max(0.1, cursor - startTime);
  }
}
