/**
 * Anti-habituation randomized burst scheduler with countdown timer.
 *
 * Prevents pigeons from adapting to fixed-interval sound patterns by varying
 * both the inter-burst delay and (in 'smart' mode) the bio-acoustic mode.
 */

export const INTERVAL_PRESETS = {
  continuous: { id: 'continuous', label: '不停播放', minSec: 0, maxSec: 0, continuous: true },
  aggressive: { id: 'aggressive', label: '強效驅離', minSec: 4, maxSec: 10 },
  balanced: { id: 'balanced', label: '標準防適應', minSec: 10, maxSec: 28 },
  gentle: { id: 'gentle', label: '低干擾巡航', minSec: 25, maxSec: 60 },
};

const SMART_MODES = ['raptor', 'alarm', 'startle'];

/**
 * Picks the next sound mode to play.
 * In 'smart' mode, chooses randomly from ['raptor', 'alarm', 'startle']
 * excluding lastMode to avoid immediate repetition.
 */
export function pickNextMode(selectedMode, lastMode, rng = Math.random) {
  if (selectedMode !== 'smart') {
    return selectedMode;
  }

  const candidates = SMART_MODES.filter((mode) => mode !== lastMode);
  const pool = candidates.length > 0 ? candidates : SMART_MODES;
  const r = Math.min(0.999999999, Math.max(0, Number(rng())));
  const index = Math.floor(r * pool.length);
  return pool[index];
}

/**
 * Picks an integer interval in seconds within [minSec, maxSec] inclusive.
 */
export function pickIntervalSec(presetId, rng = Math.random) {
  const preset = INTERVAL_PRESETS[presetId] || INTERVAL_PRESETS.balanced;
  const span = preset.maxSec - preset.minSec + 1;
  const r = Math.min(0.999999999, Math.max(0, Number(rng())));
  return preset.minSec + Math.floor(r * span);
}

export class AntiHabituationScheduler {
  constructor({ onTrigger, onTick, onStop, rng = Math.random } = {}) {
    this._onTrigger = typeof onTrigger === 'function' ? onTrigger : null;
    this._onTick = typeof onTick === 'function' ? onTick : null;
    this._onStop = typeof onStop === 'function' ? onStop : null;
    this._rng = typeof rng === 'function' ? rng : Math.random;

    this._running = false;
    this._mode = 'smart';
    this._preset = 'balanced';
    this._timerMinutes = 0; // 0 = unlimited
    this._nextBurstInSec = 0;
    this._remainingTimerSec = 0;
    this._burstCount = 0;
    this._lastMode = null;

    this._tickHandle = null;
    this._continuousHandle = null;
  }

  _clearContinuousHandle() {
    if (this._continuousHandle !== null) {
      clearTimeout(this._continuousHandle);
      this._continuousHandle = null;
    }
  }

  _isContinuousPreset() {
    return Boolean(INTERVAL_PRESETS[this._preset]?.continuous);
  }

  configure({ mode, preset, timerMinutes } = {}) {
    if (typeof mode === 'string' && mode.length > 0) {
      this._mode = mode;
    }

    if (typeof preset === 'string' && INTERVAL_PRESETS[preset]) {
      const wasContinuous = this._isContinuousPreset();
      this._preset = preset;
      const nowContinuous = this._isContinuousPreset();

      if (this._running) {
        if (nowContinuous && !wasContinuous) {
          this._clearContinuousHandle();
          this._nextBurstInSec = 0;
          this._continuousHandle = setTimeout(() => {
            this._continuousHandle = null;
            if (this._running && this._isContinuousPreset()) {
              this._fireBurst();
            }
          }, 150);
        } else if (!nowContinuous && wasContinuous) {
          this._clearContinuousHandle();
          this._nextBurstInSec = pickIntervalSec(this._preset, this._rng);
        } else if (!nowContinuous) {
          const maxSec = INTERVAL_PRESETS[this._preset].maxSec;
          if (this._nextBurstInSec > maxSec) {
            this._nextBurstInSec = maxSec;
          }
        }
      }
    }

    if (timerMinutes !== undefined && timerMinutes !== null) {
      const parsed = Number(timerMinutes);
      if (!Number.isNaN(parsed) && parsed >= 0) {
        this._timerMinutes = parsed;
        if (this._running) {
          this._remainingTimerSec = parsed > 0 ? Math.round(parsed * 60) : 0;
        }
      }
    }
  }

  start() {
    if (this._running) {
      return;
    }

    this._running = true;
    this._burstCount = 0;
    this._remainingTimerSec = this._timerMinutes > 0 ? Math.round(this._timerMinutes * 60) : 0;

    // Fire first burst immediately and schedule the next random interval
    this._fireBurst();

    this._tickHandle = setInterval(() => {
      this._tick();
    }, 1000);
  }

  stop(reason = 'manual') {
    if (this._tickHandle !== null) {
      clearInterval(this._tickHandle);
      this._tickHandle = null;
    }
    this._clearContinuousHandle();

    if (!this._running) {
      return;
    }

    this._running = false;
    this._nextBurstInSec = 0;

    if (this._onStop) {
      this._onStop(reason, this.getState());
    }
  }

  isRunning() {
    return this._running;
  }

  getState() {
    return {
      running: this._running,
      mode: this._mode,
      preset: this._preset,
      timerMinutes: this._timerMinutes,
      nextBurstInSec: this._nextBurstInSec,
      remainingTimerSec: this._remainingTimerSec,
      burstCount: this._burstCount,
      lastMode: this._lastMode,
    };
  }

  _fireBurst() {
    this._clearContinuousHandle();
    const resolvedMode = pickNextMode(this._mode, this._lastMode, this._rng);
    this._lastMode = resolvedMode;
    this._burstCount += 1;

    const isContinuous = this._isContinuousPreset();
    this._nextBurstInSec = isContinuous ? 0 : pickIntervalSec(this._preset, this._rng);

    let triggerResult = null;
    if (this._onTrigger) {
      triggerResult = this._onTrigger(resolvedMode, this.getState());
    }

    if (this._running && this._isContinuousPreset()) {
      const durationMs = Number(triggerResult?.durationMs);
      const delayMs = Number.isFinite(durationMs) && durationMs > 0
        ? Math.max(250, Math.round(durationMs + 120))
        : 1200;
      this._continuousHandle = setTimeout(() => {
        this._continuousHandle = null;
        if (this._running && this._isContinuousPreset()) {
          this._fireBurst();
        }
      }, delayMs);
    }
  }

  _tick() {
    if (!this._running) {
      return;
    }

    if (this._timerMinutes > 0) {
      this._remainingTimerSec = Math.max(0, this._remainingTimerSec - 1);
      if (this._remainingTimerSec <= 0) {
        this.stop('timer');
        return;
      }
    }

    if (!this._isContinuousPreset()) {
      this._nextBurstInSec = Math.max(0, this._nextBurstInSec - 1);
      if (this._nextBurstInSec <= 0) {
        this._fireBurst();
      }
    }

    if (this._onTick) {
      this._onTick(this.getState());
    }
  }
}
