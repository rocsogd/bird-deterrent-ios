import { IOSAudioBridge } from './ios-audio.js';
import { BirdDeterrentEngine, SOUND_MODES, MODE_META } from './sound-engine.js';
import { AntiHabituationScheduler, INTERVAL_PRESETS } from './scheduler.js';
import { CustomAudioStore } from './custom-audio.js';

const STORAGE_KEY = 'bird_deterrent_settings_v1';
const HOLD_UNLOCK_MS = 1500;
const RING_CIRCUMFERENCE = 2 * Math.PI * 52; // ~326.73

const BUILT_IN_REAL_AUDIO = [
  { id: 'builtin_peregrine', name: '遊隼真實叫聲', url: './audio/peregrine-falcon.mp3', maxPlaySec: 4.0 },
  { id: 'builtin_black_kite', name: '香港麻鷹真實叫聲', url: './audio/black-kite.mp3', maxPlaySec: 4.0 },
  { id: 'builtin_red_tailed', name: '紅尾鵟真實尖嘯', url: './audio/red-tailed-hawk.mp3', maxPlaySec: 3.5 },
];

const MODE_ORDER = [
  SOUND_MODES.SMART,
  SOUND_MODES.REAL_RAPTOR,
  SOUND_MODES.WING_CLAP,
  SOUND_MODES.SHOCK_CRACK,
  SOUND_MODES.RAPTOR,
  SOUND_MODES.ALARM,
  SOUND_MODES.STARTLE,
  SOUND_MODES.HIGH_FREQ,
];

const DEFAULT_SETTINGS = {
  mode: SOUND_MODES.SMART,
  volume: 85, // 0..100
  preset: 'balanced',
  timerMinutes: 30,
  windowBoost: true,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    const mode = Object.values(SOUND_MODES).includes(parsed.mode)
      ? parsed.mode
      : DEFAULT_SETTINGS.mode;
    const volume = Number.isFinite(Number(parsed.volume))
      ? Math.min(100, Math.max(0, Math.round(Number(parsed.volume))))
      : DEFAULT_SETTINGS.volume;
    const preset = INTERVAL_PRESETS[parsed.preset]
      ? parsed.preset
      : DEFAULT_SETTINGS.preset;
    const timerMinutes = Number.isFinite(Number(parsed.timerMinutes)) && Number(parsed.timerMinutes) >= 0
      ? Number(parsed.timerMinutes)
      : DEFAULT_SETTINGS.timerMinutes;
    const windowBoost = typeof parsed.windowBoost === 'boolean'
      ? parsed.windowBoost
      : DEFAULT_SETTINGS.windowBoost;
    return { mode, volume, preset, timerMinutes, windowBoost };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function formatMMSS(totalSec) {
  const sec = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

class BirdDeterrentApp {
  constructor() {
    this.settings = loadSettings();
    this.bridge = new IOSAudioBridge();
    this.engine = new BirdDeterrentEngine();
    this.engine.setVolume(this.settings.volume / 100);
    this.engine.setWindowBoost(this.settings.windowBoost);
    this.customStore = new CustomAudioStore();
    this.customClipRecords = [];
    this.customClipsSynced = false;
    this.builtInLoadPromise = null;

    this.manualBurstCount = 0;
    this.isFiring = false;
    this.burstBannerTimer = null;
    this.lastPlayedMode = null;

    // Hold-to-unlock state
    this.holdRafId = null;
    this.holdStartMs = 0;
    this.isHoldingUnlock = false;

    // Visualizer state
    this.freqData = null;
    this.timeData = null;
    this.idlePhase = 0;

    this.scheduler = new AntiHabituationScheduler({
      onTrigger: (resolvedMode, state) => this.handleScheduledTrigger(resolvedMode, state),
      onTick: (state) => this.updateTelemetry(state),
      onStop: (reason, state) => this.handleSchedulerStop(reason, state),
    });

    this.scheduler.configure({
      mode: this.settings.mode,
      preset: this.settings.preset,
      timerMinutes: this.settings.timerMinutes,
    });

    this.cacheDom();
    this.renderModeCards();
    this.applySettingsToUI();
    this.bindEvents();
    this.updateWakeLockUI(this.bridge.isWakeLockActive());
    this.updateTelemetry(this.scheduler.getState());
    this.loadCustomClipList();
    this.startVisualizerLoop();
    this.registerServiceWorker();
  }

  cacheDom() {
    this.el = {
      statusPill: document.getElementById('statusPill'),
      statusText: document.getElementById('statusText'),
      wakeLockBadge: document.getElementById('wakeLockBadge'),
      wakeLockText: document.getElementById('wakeLockText'),
      timerBadge: document.getElementById('timerBadge'),
      timerBadgeText: document.getElementById('timerBadgeText'),

      dimModeBtn: document.getElementById('dimModeBtn'),
      infoBtn: document.getElementById('infoBtn'),

      activeModeBadge: document.getElementById('activeModeBadge'),
      burstCountValue: document.getElementById('burstCountValue'),
      nextBurstValue: document.getElementById('nextBurstValue'),
      canvas: document.getElementById('visualizerCanvas'),
      burstBanner: document.getElementById('burstBanner'),

      manualBurstBtn: document.getElementById('manualBurstBtn'),
      cruiseToggleBtn: document.getElementById('cruiseToggleBtn'),
      cruiseBtnIcon: document.getElementById('cruiseBtnIcon'),
      cruiseBtnTitle: document.getElementById('cruiseBtnTitle'),
      cruiseBtnSub: document.getElementById('cruiseBtnSub'),

      modeList: document.getElementById('modeList'),

      volumeSlider: document.getElementById('volumeSlider'),
      volumeValue: document.getElementById('volumeValue'),
      windowBoostToggle: document.getElementById('windowBoostToggle'),
      presetHint: document.getElementById('presetHint'),
      presetGroup: document.getElementById('presetGroup'),
      timerGroup: document.getElementById('timerGroup'),

      recordClipBtn: document.getElementById('recordClipBtn'),
      recordClipLabel: document.getElementById('recordClipLabel'),
      importClipBtn: document.getElementById('importClipBtn'),
      importClipInput: document.getElementById('importClipInput'),
      customAudioHint: document.getElementById('customAudioHint'),
      customClipList: document.getElementById('customClipList'),
      builtInClipChips: document.getElementById('builtInClipChips'),

      dimOverlay: document.getElementById('dimOverlay'),
      dimStatusDot: document.getElementById('dimStatusDot'),
      dimStateText: document.getElementById('dimStateText'),
      dimTelemetry: document.getElementById('dimTelemetry'),
      dimTimerText: document.getElementById('dimTimerText'),
      unlockHoldBtn: document.getElementById('unlockHoldBtn'),
      unlockRingProgress: document.getElementById('unlockRingProgress'),

      infoModal: document.getElementById('infoModal'),
      closeModalBtn: document.getElementById('closeModalBtn'),
    };
  }

  unlockAudioSync() {
    const ctx = this.bridge.unlock();
    if (ctx) {
      this.engine.setContext(ctx);
      this.engine.setVolume(this.settings.volume / 100);
      this.engine.setWindowBoost(this.settings.windowBoost);
      this.ensureBuiltInAudioLoaded(ctx);
      if (!this.customClipsSynced) {
        this.customClipsSynced = true;
        this.syncCustomClipsToEngine();
      }
    }
    return ctx;
  }

  ensureBuiltInAudioLoaded(ctx) {
    if (!ctx || this.builtInLoadPromise) {
      return this.builtInLoadPromise;
    }
    this.builtInLoadPromise = (async () => {
      const loaded = [];
      for (const item of BUILT_IN_REAL_AUDIO) {
        try {
          const resp = await fetch(item.url);
          if (!resp.ok) continue;
          const arrayBuf = await resp.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuf.slice(0));
          if (decoded) {
            loaded.push({
              id: item.id,
              name: item.name,
              maxPlaySec: item.maxPlaySec,
              buffer: decoded,
            });
          }
        } catch {
          // Ignore individual fetch/decode failures
        }
      }
      if (loaded.length > 0) {
        this.engine.setBuiltInClips(loaded);
      }
      return loaded;
    })();
    return this.builtInLoadPromise;
  }

  renderModeCards() {
    const container = this.el.modeList;
    if (!container) return;
    container.innerHTML = '';

    for (const modeId of MODE_ORDER) {
      const meta = MODE_META[modeId];
      if (!meta) continue;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mode-card';
      btn.dataset.mode = meta.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(this.settings.mode === meta.id));

      const topRow = document.createElement('div');
      topRow.className = 'mode-card-top';

      const title = document.createElement('span');
      title.className = 'mode-card-title';
      title.textContent = meta.name;

      if (meta.id === SOUND_MODES.SMART) {
        const rec = document.createElement('span');
        rec.className = 'mode-rec-pill';
        rec.textContent = '推薦';
        title.appendChild(rec);
      }

      const tag = document.createElement('span');
      tag.className = 'mode-tag';
      tag.textContent = meta.freqLabel;

      topRow.appendChild(title);
      topRow.appendChild(tag);
      btn.appendChild(topRow);

      const sub = document.createElement('div');
      sub.className = 'mode-card-sub';
      sub.textContent = meta.subtitle;
      btn.appendChild(sub);

      if (meta.effective) {
        const eff = document.createElement('div');
        eff.className = 'mode-card-effective';
        eff.textContent = meta.effective;
        btn.appendChild(eff);
      }

      if (meta.warning) {
        const warn = document.createElement('div');
        warn.className = 'mode-card-warning';
        warn.textContent = `⚠ ${meta.warning}`;
        btn.appendChild(warn);
      }

      container.appendChild(btn);
    }
  }

  applySettingsToUI() {
    // Mode cards
    const modeButtons = this.el.modeList.querySelectorAll('.mode-card');
    modeButtons.forEach((btn) => {
      const selected = btn.dataset.mode === this.settings.mode;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });

    const activeMeta = MODE_META[this.settings.mode];
    this.el.activeModeBadge.textContent = activeMeta ? activeMeta.name : this.settings.mode;

    // Volume & Window Boost
    this.el.volumeSlider.value = String(this.settings.volume);
    this.el.volumeValue.textContent = `${this.settings.volume}%`;
    this.engine.setVolume(this.settings.volume / 100);
    this.engine.setWindowBoost(this.settings.windowBoost);
    if (this.el.windowBoostToggle) {
      this.el.windowBoostToggle.classList.toggle('is-on', this.settings.windowBoost);
      this.el.windowBoostToggle.setAttribute('aria-checked', String(this.settings.windowBoost));
    }

    // Preset
    const presetButtons = this.el.presetGroup.querySelectorAll('.seg-btn');
    presetButtons.forEach((btn) => {
      const selected = btn.dataset.preset === this.settings.preset;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });
    const presetMeta = INTERVAL_PRESETS[this.settings.preset] || INTERVAL_PRESETS.balanced;
    this.el.presetHint.textContent = presetMeta.continuous
      ? '固定每 5 秒循環播放'
      : `${presetMeta.minSec}–${presetMeta.maxSec} 秒隨機`;
    this.updateCruiseButtonUI(this.scheduler.isRunning());

    // Timer chips
    const timerButtons = this.el.timerGroup.querySelectorAll('.chip-btn');
    timerButtons.forEach((btn) => {
      const selected = Number(btn.dataset.minutes) === this.settings.timerMinutes;
      btn.classList.toggle('is-selected', selected);
      btn.setAttribute('aria-checked', String(selected));
    });
  }

  bindEvents() {
    // Wake lock updates
    this.bridge.onWakeLockChange((active) => this.updateWakeLockUI(active));

    // Pre-unlock audio synchronously on first touchstart for iOS Safari reliability
    const primeUnlock = () => {
      this.unlockAudioSync();
    };
    this.el.manualBurstBtn.addEventListener('touchstart', primeUnlock, { passive: true });
    this.el.cruiseToggleBtn.addEventListener('touchstart', primeUnlock, { passive: true });

    // Instant manual burst
    this.el.manualBurstBtn.addEventListener('click', () => {
      this.unlockAudioSync();
      this.triggerManualBurst();
    });

    // Auto anti-habituation cruise toggle
    this.el.cruiseToggleBtn.addEventListener('click', () => {
      this.unlockAudioSync();
      if (this.scheduler.isRunning()) {
        this.stopCruise('manual');
      } else {
        this.startCruise();
      }
    });

    // Mode selection
    this.el.modeList.addEventListener('click', (event) => {
      const card = event.target.closest('.mode-card');
      if (!card) return;
      const mode = card.dataset.mode;
      if (!mode || !MODE_META[mode]) return;

      this.settings.mode = mode;
      saveSettings(this.settings);
      this.scheduler.configure({ mode });
      this.applySettingsToUI();
      this.updateTelemetry(this.scheduler.getState());
    });

    // Volume slider
    this.el.volumeSlider.addEventListener('input', (event) => {
      const value = Math.min(100, Math.max(0, Math.round(Number(event.target.value))));
      this.settings.volume = value;
      this.el.volumeValue.textContent = `${value}%`;
      this.engine.setVolume(value / 100);
      saveSettings(this.settings);
    });

    // Window-Penetration EQ toggle
    if (this.el.windowBoostToggle) {
      this.el.windowBoostToggle.addEventListener('click', () => {
        this.settings.windowBoost = !this.settings.windowBoost;
        saveSettings(this.settings);
        this.applySettingsToUI();
        this.showBanner(
          this.settings.windowBoost ? '已開啟穿窗響度強化' : '已切換為標準音色',
          1800
        );
      });
    }

    // Custom audio recording & import
    if (this.el.recordClipBtn) {
      this.el.recordClipBtn.addEventListener('click', () => this.handleRecordToggle());
    }
    if (this.el.importClipBtn && this.el.importClipInput) {
      this.el.importClipBtn.addEventListener('click', () => {
        this.unlockAudioSync();
        this.el.importClipInput.click();
      });
      this.el.importClipInput.addEventListener('change', (event) => this.handleImportFile(event));
    }
    if (this.el.customClipList) {
      this.el.customClipList.addEventListener('click', (event) => this.handleClipListClick(event));
    }
    if (this.el.builtInClipChips) {
      this.el.builtInClipChips.addEventListener('click', async (event) => {
        const btn = event.target.closest('button[data-builtin]');
        if (!btn) return;
        const clipId = btn.dataset.builtin;
        const ctx = this.unlockAudioSync();
        if (this.engine.getBuiltInClips().length === 0 && ctx) {
          this.showBanner('正在載入真實猛禽錄音…', 1200);
          await this.ensureBuiltInAudioLoaded(ctx);
        }
        const res = this.engine.playBuiltInClip(clipId, { randomize: false, intensity: 1 });
        if (res.durationMs > 0) {
          this.manualBurstCount += 1;
          this.showBurstFeedback(SOUND_MODES.REAL_RAPTOR, res.durationMs, res.clipName);
          this.updateTelemetry(this.scheduler.getState());
        }
      });
    }

    // Interval presets
    this.el.presetGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('.seg-btn');
      if (!btn) return;
      const preset = btn.dataset.preset;
      if (!INTERVAL_PRESETS[preset]) return;

      this.settings.preset = preset;
      saveSettings(this.settings);
      this.scheduler.configure({ preset });
      this.applySettingsToUI();
      this.updateTelemetry(this.scheduler.getState());
    });

    // Auto-stop timer chips
    this.el.timerGroup.addEventListener('click', (event) => {
      const btn = event.target.closest('.chip-btn');
      if (!btn) return;
      const minutes = Number(btn.dataset.minutes);
      if (Number.isNaN(minutes) || minutes < 0) return;

      this.settings.timerMinutes = minutes;
      saveSettings(this.settings);
      this.scheduler.configure({ timerMinutes: minutes });
      this.applySettingsToUI();
      this.updateTelemetry(this.scheduler.getState());
    });

    // Dim / Pocket mode overlay
    this.el.dimModeBtn.addEventListener('click', () => {
      this.openDimOverlay();
    });
    this.bindHoldToUnlock();

    // Info modal
    this.el.infoBtn.addEventListener('click', () => this.openModal());
    this.el.closeModalBtn.addEventListener('click', () => this.closeModal());
    this.el.infoModal.addEventListener('click', (event) => {
      if (event.target === this.el.infoModal) {
        this.closeModal();
      }
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !this.el.infoModal.classList.contains('is-hidden')) {
        this.closeModal();
      }
    });

    // Clean up on page unload
    window.addEventListener('beforeunload', () => {
      this.scheduler.stop('unload');
      this.engine.stopAll();
      this.bridge.dispose();
    });
  }

  triggerManualBurst() {
    const result = this.engine.playMode(this.settings.mode, {
      randomize: true,
      intensity: 1,
    });
    this.manualBurstCount += 1;
    this.showBurstFeedback(result.mode, result.durationMs, result.clipName);
    this.updateTelemetry(this.scheduler.getState());
  }

  startCruise() {
    this.bridge.setPlaybackActive(true);
    this.scheduler.configure({
      mode: this.settings.mode,
      preset: this.settings.preset,
      timerMinutes: this.settings.timerMinutes,
    });
    this.scheduler.start();
    this.updateCruiseButtonUI(true);
    this.updateTelemetry(this.scheduler.getState());
  }

  stopCruise(reason = 'manual') {
    this.scheduler.stop(reason);
    this.engine.stopAll();
    this.bridge.setPlaybackActive(false);
    this.isFiring = false;
    this.updateCruiseButtonUI(false);
    this.updateTelemetry(this.scheduler.getState());
  }

  handleScheduledTrigger(resolvedMode, state) {
    // In smart mode, delegate to engine so built-in & custom real recordings mix in cleanly;
    // in real_raptor mode, play built-in real recordings directly.
    const hasRealAudio =
      this.engine.getBuiltInClips().length > 0 || this.engine.getCustomClips().length > 0;
    const modeToPlay =
      state.mode === SOUND_MODES.SMART && hasRealAudio
        ? SOUND_MODES.SMART
        : resolvedMode;
    const result = this.engine.playMode(modeToPlay, {
      randomize: true,
      intensity: 1,
    });
    this.showBurstFeedback(result.mode, result.durationMs, result.clipName);
    this.updateTelemetry(state);
    return result;
  }

  handleSchedulerStop(reason, state) {
    this.engine.stopAll();
    this.bridge.setPlaybackActive(false);
    this.isFiring = false;
    this.updateCruiseButtonUI(false);
    this.updateTelemetry(state);

    if (reason === 'timer') {
      this.showBanner('計時已到，自動巡航已停止', 3500);
    }
  }

  showBurstFeedback(resolvedMode, durationMs, clipName = '') {
    this.lastPlayedMode = resolvedMode;
    this.isFiring = true;

    const meta = MODE_META[resolvedMode];
    const modeName = resolvedMode === 'custom'
      ? `真實音檔：${clipName || '自訂音效'}`
      : resolvedMode === SOUND_MODES.REAL_RAPTOR && clipName
        ? `真實原聲：${clipName}`
        : (meta ? meta.name : resolvedMode);
    const displayMs = Math.max(700, Number(durationMs) || 900);

    this.el.manualBurstBtn.classList.add('is-firing');
    this.showBanner(`正在發射：${modeName}`, displayMs);
    this.updateStatusPill(this.scheduler.isRunning());

    window.setTimeout(() => {
      this.isFiring = false;
      this.el.manualBurstBtn.classList.remove('is-firing');
      this.updateStatusPill(this.scheduler.isRunning());
    }, displayMs);
  }

  showBanner(text, durationMs) {
    if (this.burstBannerTimer) {
      clearTimeout(this.burstBannerTimer);
    }
    this.el.burstBanner.textContent = text;
    this.el.burstBanner.classList.add('is-visible');
    this.burstBannerTimer = window.setTimeout(() => {
      this.el.burstBanner.classList.remove('is-visible');
      this.burstBannerTimer = null;
    }, durationMs);
  }

  updateStatusPill(running) {
    const pill = this.el.statusPill;
    const isContinuous = this.settings.preset === 'continuous';
    pill.classList.remove('is-standby', 'is-active', 'is-firing');

    if (this.isFiring) {
      pill.classList.add('is-firing');
      this.el.statusText.textContent = running
        ? (isContinuous ? '不停播放中' : '巡航發射中')
        : '發射中';
    } else if (running) {
      pill.classList.add('is-active');
      this.el.statusText.textContent = isContinuous ? '不停播放中' : '自動巡航中';
    } else {
      pill.classList.add('is-standby');
      this.el.statusText.textContent = '待機中';
    }
  }

  updateCruiseButtonUI(running) {
    const btn = this.el.cruiseToggleBtn;
    const isContinuous = this.settings.preset === 'continuous';
    btn.classList.toggle('is-running', running);
    btn.setAttribute('aria-pressed', String(running));
    if (running) {
      this.el.cruiseBtnIcon.textContent = '■';
      this.el.cruiseBtnTitle.textContent = isContinuous ? '停止不停播放' : '停止巡航';
      this.el.cruiseBtnSub.textContent = isContinuous
        ? '點擊立即停止每 5 秒循環發射'
        : '點擊立即停止自動防適應發射';
    } else {
      this.el.cruiseBtnIcon.textContent = '▶';
      this.el.cruiseBtnTitle.textContent = isContinuous ? '啟動不停播放模式' : '啟動自動防適應巡航';
      this.el.cruiseBtnSub.textContent = isContinuous
        ? '固定每 5 秒循環播放，強力即時驅離'
        : '隨機間隔播放，防止白鴿習慣';
    }
  }

  updateWakeLockUI(active) {
    const supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    this.el.wakeLockBadge.classList.toggle('is-locked', active);
    if (active) {
      this.el.wakeLockText.textContent = '螢幕常亮中';
    } else if (!supported) {
      this.el.wakeLockText.textContent = '請保持亮屏';
    } else {
      this.el.wakeLockText.textContent = '常亮待命';
    }
  }

  updateTelemetry(state) {
    const totalBursts = this.manualBurstCount + (state.burstCount || 0);
    this.el.burstCountValue.textContent = String(totalBursts);

    this.updateStatusPill(state.running);

    const isContinuous = state.preset === 'continuous';

    if (state.running) {
      this.el.nextBurstValue.textContent = `${state.nextBurstInSec}s`;
      this.el.timerBadge.classList.remove('is-hidden');
      this.el.timerBadgeText.textContent =
        state.timerMinutes > 0 ? `剩餘 ${formatMMSS(state.remainingTimerSec)}` : '不限時';
    } else {
      this.el.nextBurstValue.textContent = '--';
      this.el.timerBadge.classList.add('is-hidden');
    }

    // Keep Dim/Pocket overlay telemetry in sync
    const modeName = MODE_META[this.settings.mode]?.name || this.settings.mode;
    this.el.dimStatusDot.classList.toggle('is-active', state.running);
    this.el.dimStateText.textContent = state.running
      ? (isContinuous ? '不停播放運行中（每 5 秒）' : '自動巡航運行中')
      : '待機省電黑屏';
    this.el.dimTelemetry.textContent = state.running
      ? `模式：${modeName} · 已發射 ${totalBursts} 次 · 下次：${state.nextBurstInSec}s`
      : `模式：${modeName} · 已發射 ${totalBursts} 次`;
    this.el.dimTimerText.textContent =
      state.running && state.timerMinutes > 0
        ? `自動停止剩餘：${formatMMSS(state.remainingTimerSec)}`
        : state.running
          ? '自動停止：不限時'
          : '';
  }

  /* ---- Fullscreen Dim / Pocket Mode (1.5s hold to unlock) ---- */
  openDimOverlay() {
    this.resetHoldUnlock();
    this.el.dimOverlay.classList.remove('is-hidden');
    this.updateTelemetry(this.scheduler.getState());
  }

  closeDimOverlay() {
    this.resetHoldUnlock();
    this.el.dimOverlay.classList.add('is-hidden');
  }

  bindHoldToUnlock() {
    const btn = this.el.unlockHoldBtn;
    if (!btn) return;

    const startHold = (event) => {
      if (event.cancelable) event.preventDefault();
      if (this.isHoldingUnlock) return;
      this.isHoldingUnlock = true;
      this.holdStartMs = performance.now();

      const step = (now) => {
        if (!this.isHoldingUnlock) return;
        const elapsed = now - this.holdStartMs;
        const progress = Math.min(1, elapsed / HOLD_UNLOCK_MS);
        const offset = RING_CIRCUMFERENCE * (1 - progress);
        this.el.unlockRingProgress.style.strokeDashoffset = String(offset);

        if (progress >= 1) {
          this.closeDimOverlay();
          return;
        }
        this.holdRafId = requestAnimationFrame(step);
      };

      this.holdRafId = requestAnimationFrame(step);
    };

    const cancelHold = () => {
      if (!this.isHoldingUnlock) return;
      this.resetHoldUnlock();
    };

    btn.addEventListener('contextmenu', (e) => e.preventDefault());

    if ('PointerEvent' in window) {
      btn.addEventListener('pointerdown', startHold);
      btn.addEventListener('pointerup', cancelHold);
      btn.addEventListener('pointercancel', cancelHold);
      btn.addEventListener('pointerleave', cancelHold);
    } else {
      btn.addEventListener('touchstart', startHold, { passive: false });
      btn.addEventListener('touchend', cancelHold);
      btn.addEventListener('touchcancel', cancelHold);
      btn.addEventListener('mousedown', startHold);
      btn.addEventListener('mouseup', cancelHold);
      btn.addEventListener('mouseleave', cancelHold);
    }
  }

  resetHoldUnlock() {
    this.isHoldingUnlock = false;
    if (this.holdRafId !== null) {
      cancelAnimationFrame(this.holdRafId);
      this.holdRafId = null;
    }
    if (this.el.unlockRingProgress) {
      this.el.unlockRingProgress.style.strokeDasharray = String(RING_CIRCUMFERENCE);
      this.el.unlockRingProgress.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
    }
  }

  /* ---- Info Modal ---- */
  openModal() {
    this.el.infoModal.classList.remove('is-hidden');
  }

  closeModal() {
    this.el.infoModal.classList.add('is-hidden');
  }

  /* ---- Real-time Canvas Visualizer ---- */
  startVisualizerLoop() {
    const canvas = this.el.canvas;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.floor(rect.width * dpr));
      const targetH = Math.max(1, Math.floor(rect.height * dpr));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = canvas.width;
      const h = canvas.height;

      // Clear background
      ctx2d.fillStyle = '#080d18';
      ctx2d.fillRect(0, 0, w, h);

      // Subtle horizontal reference grid
      ctx2d.strokeStyle = 'rgba(148, 163, 184, 0.1)';
      ctx2d.lineWidth = 1;
      for (let i = 1; i <= 3; i += 1) {
        const y = (h / 4) * i;
        ctx2d.beginPath();
        ctx2d.moveTo(0, y);
        ctx2d.lineTo(w, y);
        ctx2d.stroke();
      }

      const analyser = this.engine.getAnalyser();
      let hasEnergy = false;

      if (analyser) {
        const binCount = analyser.frequencyBinCount;
        if (!this.freqData || this.freqData.length !== binCount) {
          this.freqData = new Uint8Array(binCount);
          this.timeData = new Uint8Array(binCount);
        }
        analyser.getByteFrequencyData(this.freqData);
        analyser.getByteTimeDomainData(this.timeData);

        // Draw spectrum bars
        const barCount = Math.min(48, binCount);
        const gap = Math.max(2, Math.floor(w * 0.006));
        const barW = Math.max(2, (w - gap * (barCount + 1)) / barCount);

        const grad = ctx2d.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, '#059669');
        grad.addColorStop(0.55, '#34d399');
        grad.addColorStop(1, '#fbbf24');
        ctx2d.fillStyle = grad;

        for (let i = 0; i < barCount; i += 1) {
          const val = this.freqData[i] / 255;
          if (val > 0.02) hasEnergy = true;
          const barH = Math.max(2 * dpr, val * (h * 0.86));
          const x = gap + i * (barW + gap);
          const y = h - barH;
          ctx2d.fillRect(x, y, barW, barH);
        }

        // Draw crisp waveform overlay
        ctx2d.beginPath();
        ctx2d.lineWidth = 2 * dpr;
        ctx2d.strokeStyle = hasEnergy ? 'rgba(251, 191, 36, 0.92)' : 'rgba(52, 211, 153, 0.45)';
        const sliceW = w / this.timeData.length;
        for (let i = 0; i < this.timeData.length; i += 1) {
          const v = (this.timeData[i] - 128) / 128;
          const x = i * sliceW;
          const y = h * 0.5 + v * (h * 0.4);
          if (i === 0) ctx2d.moveTo(x, y);
          else ctx2d.lineTo(x, y);
        }
        ctx2d.stroke();
      } else {
        // Calm standby wave before AudioContext is unlocked
        this.idlePhase += 0.035;
        ctx2d.beginPath();
        ctx2d.lineWidth = 2 * dpr;
        ctx2d.strokeStyle = this.scheduler.isRunning()
          ? 'rgba(52, 211, 153, 0.65)'
          : 'rgba(148, 163, 184, 0.32)';
        for (let x = 0; x <= w; x += 6) {
          const norm = x / w;
          const y = h * 0.5 + Math.sin(norm * Math.PI * 4 + this.idlePhase) * (4 * dpr);
          if (x === 0) ctx2d.moveTo(x, y);
          else ctx2d.lineTo(x, y);
        }
        ctx2d.stroke();
      }

      requestAnimationFrame(draw);
    };

    requestAnimationFrame(draw);
  }

  /* ---- Custom Real-Audio Recording & Import ---- */
  setCustomHint(msg) {
    if (this.el.customAudioHint) {
      this.el.customAudioHint.textContent = msg || '';
    }
  }

  async loadCustomClipList() {
    try {
      this.customClipRecords = await this.customStore.listClips();
      this.renderCustomClipList();
      if (this.bridge.getContext()) {
        await this.syncCustomClipsToEngine();
      }
    } catch {
      this.customClipRecords = [];
      this.renderCustomClipList();
    }
  }

  async syncCustomClipsToEngine() {
    const ctx = this.bridge.getContext();
    if (!ctx) return;
    try {
      const decoded = await this.customStore.decodeAllForEngine(ctx);
      this.engine.setCustomClips(decoded);
    } catch {
      // Ignore decode failures
    }
  }

  renderCustomClipList() {
    const list = this.el.customClipList;
    if (!list) return;
    list.innerHTML = '';

    if (!this.customClipRecords.length) {
      const empty = document.createElement('div');
      empty.className = 'clip-empty';
      empty.textContent = '尚未有自訂音檔：錄一段「大力拍手」或匯入真實老鷹叫聲，即可自動混入防適應輪播';
      list.appendChild(empty);
      return;
    }

    for (const rec of this.customClipRecords) {
      const item = document.createElement('div');
      item.className = 'clip-item';

      const meta = document.createElement('div');
      meta.className = 'clip-meta';
      const name = document.createElement('span');
      name.className = 'clip-name';
      name.textContent = rec.name;
      const dur = document.createElement('span');
      dur.className = 'clip-dur';
      dur.textContent = rec.durationSec > 0 ? `${rec.durationSec.toFixed(1)} 秒 · 已離線儲存` : '已離線儲存';
      meta.appendChild(name);
      meta.appendChild(dur);

      const actions = document.createElement('div');
      actions.className = 'clip-actions';

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'clip-btn';
      playBtn.dataset.action = 'play';
      playBtn.dataset.id = rec.id;
      playBtn.textContent = '▶ 試聽';

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'clip-btn clip-btn-del';
      delBtn.dataset.action = 'delete';
      delBtn.dataset.id = rec.id;
      delBtn.textContent = '刪除';

      actions.appendChild(playBtn);
      actions.appendChild(delBtn);

      item.appendChild(meta);
      item.appendChild(actions);
      list.appendChild(item);
    }
  }

  async handleRecordToggle() {
    this.unlockAudioSync();
    if (this.customStore.isRecording()) {
      this.customStore.stopRecording();
      return;
    }

    this.setCustomHint('正在請求咪高峰權限…');
    try {
      this.el.recordClipBtn.classList.add('is-recording');
      await this.customStore.startRecording({
        maxSec: 6,
        onTick: (rem) => {
          this.el.recordClipLabel.textContent = `停止錄音（${rem}s）`;
          this.setCustomHint('錄音中：請發出清脆巨響（例如用力拍手或敲鐵器）…');
        },
        onComplete: async (saved) => {
          this.el.recordClipBtn.classList.remove('is-recording');
          this.el.recordClipLabel.textContent = '🎙 錄製驚嚇聲（6秒）';
          this.setCustomHint(`已儲存「${saved.name}」，將自動混入智能破免疫輪播！`);
          await this.loadCustomClipList();
          await this.syncCustomClipsToEngine();
        },
        onError: (err) => {
          this.el.recordClipBtn.classList.remove('is-recording');
          this.el.recordClipLabel.textContent = '🎙 錄製驚嚇聲（6秒）';
          this.setCustomHint(err?.message || '錄音失敗，請確認已允許咪高峰權限');
        },
      });
    } catch (err) {
      this.el.recordClipBtn.classList.remove('is-recording');
      this.el.recordClipLabel.textContent = '🎙 錄製驚嚇聲（6秒）';
      this.setCustomHint(err?.message || '無法開啟咪高峰，請改用「匯入真實音檔」');
    }
  }

  async handleImportFile(event) {
    const file = event.target?.files?.[0];
    if (!file) return;
    event.target.value = '';

    this.setCustomHint(`正在匯入「${file.name}」…`);
    try {
      const ctx = this.unlockAudioSync();
      const saved = await this.customStore.importFile(file, ctx);
      this.setCustomHint(`已匯入「${saved.name}」，將自動混入智能破免疫輪播！`);
      await this.loadCustomClipList();
      await this.syncCustomClipsToEngine();
    } catch (err) {
      this.setCustomHint(err?.message || '匯入音檔失敗');
    }
  }

  async handleClipListClick(event) {
    const btn = event.target.closest('button[data-action]');
    if (!btn) return;
    const { action, id } = btn.dataset;
    if (!id) return;

    if (action === 'play') {
      this.unlockAudioSync();
      if (!this.engine.getCustomClips().some((c) => c.id === id)) {
        await this.syncCustomClipsToEngine();
      }
      const res = this.engine.playCustomClip(id, { randomize: false, intensity: 1 });
      if (res.durationMs > 0) {
        this.showBurstFeedback('custom', res.durationMs, res.clipName);
      }
    } else if (action === 'delete') {
      await this.customStore.deleteClip(id);
      this.setCustomHint('已刪除自訂音檔');
      await this.loadCustomClipList();
      await this.syncCustomClipsToEngine();
    }
  }

  /* ---- Service Worker Registration ---- */
  registerServiceWorker() {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').then((reg) => {
        if (typeof reg.update === 'function') {
          reg.update().catch(() => {});
        }
      }).catch(() => {
        // Ignore registration errors on non-HTTPS LAN testing or file://
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.__birdDeterrentApp = new BirdDeterrentApp();
});
