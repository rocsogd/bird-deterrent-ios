import test from 'node:test';
import assert from 'node:assert/strict';

import {
  INTERVAL_PRESETS,
  pickNextMode,
  pickIntervalSec,
  AntiHabituationScheduler,
} from '../js/scheduler.js';
import {
  SOUND_MODES,
  MODE_META,
  BirdDeterrentEngine,
} from '../js/sound-engine.js';
import { IOSAudioBridge } from '../js/ios-audio.js';
import { CustomAudioStore } from '../js/custom-audio.js';

function createMockAudioParam(initialValue = 0) {
  const calls = [];
  return {
    value: initialValue,
    calls,
    setValueAtTime(val, time) {
      this.value = val;
      calls.push({ op: 'setValueAtTime', val, time });
    },
    linearRampToValueAtTime(val, time) {
      this.value = val;
      calls.push({ op: 'linearRampToValueAtTime', val, time });
    },
    exponentialRampToValueAtTime(val, time) {
      this.value = val;
      calls.push({ op: 'exponentialRampToValueAtTime', val, time });
    },
    setTargetAtTime(val, startTime, tc) {
      this.value = val;
      calls.push({ op: 'setTargetAtTime', val, startTime, tc });
    },
    cancelScheduledValues(time) {
      calls.push({ op: 'cancelScheduledValues', time });
    },
  };
}

function createMockAudioContext() {
  const created = {
    gains: [],
    oscillators: [],
    bufferSources: [],
    filters: [],
    shapers: [],
    compressors: [],
    analysers: [],
    buffers: [],
  };
  let resumeCalls = 0;

  const destination = { kind: 'destination' };

  const makeConnectable = (node) => {
    node.connections = [];
    node.disconnected = false;
    node.connect = (target) => {
      node.connections.push(target);
      return target;
    };
    node.disconnect = () => {
      node.disconnected = true;
    };
    return node;
  };

  return {
    state: 'running',
    currentTime: 10.0,
    sampleRate: 44100,
    destination,
    created,
    get resumeCalls() {
      return resumeCalls;
    },
    resume() {
      resumeCalls += 1;
      this.state = 'running';
      return Promise.resolve();
    },
    close() {
      this.state = 'closed';
      return Promise.resolve();
    },
    createGain() {
      const node = makeConnectable({
        kind: 'gain',
        gain: createMockAudioParam(1),
      });
      created.gains.push(node);
      return node;
    },
    createOscillator() {
      const node = makeConnectable({
        kind: 'oscillator',
        type: 'sine',
        frequency: createMockAudioParam(440),
        startedAt: null,
        stoppedAt: [],
        onended: null,
        start(t = 0) {
          this.startedAt = t;
        },
        stop(t = 0) {
          this.stoppedAt.push(t);
        },
      });
      created.oscillators.push(node);
      return node;
    },
    createBuffer(channels, length, sampleRate) {
      const data = new Float32Array(length);
      const buf = {
        numberOfChannels: channels,
        length,
        sampleRate,
        getChannelData() {
          return data;
        },
      };
      created.buffers.push(buf);
      return buf;
    },
    createBufferSource() {
      const node = makeConnectable({
        kind: 'bufferSource',
        buffer: null,
        startedAt: null,
        stoppedAt: [],
        onended: null,
        start(t = 0) {
          this.startedAt = t;
        },
        stop(t = 0) {
          this.stoppedAt.push(t);
        },
      });
      created.bufferSources.push(node);
      return node;
    },
    createBiquadFilter() {
      const node = makeConnectable({
        kind: 'biquadFilter',
        type: 'lowpass',
        frequency: createMockAudioParam(350),
        Q: createMockAudioParam(1),
      });
      created.filters.push(node);
      return node;
    },
    createWaveShaper() {
      const node = makeConnectable({
        kind: 'waveShaper',
        curve: null,
        oversample: 'none',
      });
      created.shapers.push(node);
      return node;
    },
    createDynamicsCompressor() {
      const node = makeConnectable({
        kind: 'compressor',
        threshold: createMockAudioParam(-24),
        knee: createMockAudioParam(30),
        ratio: createMockAudioParam(12),
        attack: createMockAudioParam(0.003),
        release: createMockAudioParam(0.25),
      });
      created.compressors.push(node);
      return node;
    },
    createAnalyser() {
      const node = makeConnectable({
        kind: 'analyser',
        fftSize: 2048,
        smoothingTimeConstant: 0.8,
      });
      created.analysers.push(node);
      return node;
    },
  };
}

test('pickNextMode avoids immediate repetition in smart mode', () => {
  const validPool = new Set(['wing_clap', 'shock_crack', 'raptor', 'alarm', 'startle']);
  let last = null;
  for (let i = 0; i < 100; i += 1) {
    const next = pickNextMode('smart', last);
    assert.ok(validPool.has(next), `unexpected mode: ${next}`);
    assert.notEqual(next, last, 'smart mode must not repeat lastMode');
    last = next;
  }

  // Deterministic boundary rng checks
  assert.equal(pickNextMode('smart', 'wing_clap', () => 0), 'shock_crack');
  assert.equal(pickNextMode('smart', 'wing_clap', () => 0.999999), 'startle');
  assert.equal(pickNextMode('smart', 'shock_crack', () => 0), 'wing_clap');
  assert.equal(pickNextMode('smart', 'startle', () => 0.999999), 'alarm');
});

test('pickNextMode passes through specific modes verbatim', () => {
  for (const mode of ['wing_clap', 'shock_crack', 'raptor', 'alarm', 'startle', 'high_freq']) {
    assert.equal(pickNextMode(mode, mode), mode);
    assert.equal(pickNextMode(mode, null), mode);
  }
});

test('pickIntervalSec stays within [minSec, maxSec] for all presets', () => {
  for (const [presetId, preset] of Object.entries(INTERVAL_PRESETS)) {
    // Boundary values
    assert.equal(pickIntervalSec(presetId, () => 0), preset.minSec);
    assert.equal(pickIntervalSec(presetId, () => 0.999999), preset.maxSec);
    assert.equal(pickIntervalSec(presetId, () => -0.5), preset.minSec);
    assert.equal(pickIntervalSec(presetId, () => 1.5), preset.maxSec);

    // Random sampling
    for (let i = 0; i < 200; i += 1) {
      const sec = pickIntervalSec(presetId);
      assert.ok(Number.isInteger(sec), 'interval must be an integer');
      assert.ok(
        sec >= preset.minSec && sec <= preset.maxSec,
        `${presetId} interval ${sec} out of [${preset.minSec}, ${preset.maxSec}]`
      );
    }
  }

  // Unknown preset falls back to balanced
  const fallback = pickIntervalSec('nonexistent', () => 0);
  assert.equal(fallback, INTERVAL_PRESETS.balanced.minSec);
});

test('AntiHabituationScheduler lifecycle: immediate trigger, tick countdown, burst increment, timer auto-stop, manual stop', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });

  const triggers = [];
  const ticks = [];
  const stops = [];

  // Deterministic rng returning 0 -> always picks minSec (4s for aggressive) and first available smart mode
  const scheduler = new AntiHabituationScheduler({
    onTrigger: (mode, state) => triggers.push({ mode, state }),
    onTick: (state) => ticks.push(state),
    onStop: (reason, state) => stops.push({ reason, state }),
    rng: () => 0,
  });

  scheduler.configure({
    mode: 'smart',
    preset: 'aggressive', // minSec: 4, maxSec: 10
    timerMinutes: 0.1, // 6 seconds
  });

  assert.equal(scheduler.isRunning(), false);
  scheduler.start();
  assert.equal(scheduler.isRunning(), true);

  // Immediate first trigger
  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].mode, 'wing_clap');
  assert.equal(triggers[0].state.burstCount, 1);
  assert.equal(triggers[0].state.nextBurstInSec, 4);
  assert.equal(triggers[0].state.remainingTimerSec, 6);

  // Tick 1..3: countdown 3, 2, 1
  t.mock.timers.tick(3000);
  assert.equal(ticks.length, 3);
  assert.equal(ticks[0].nextBurstInSec, 3);
  assert.equal(ticks[1].nextBurstInSec, 2);
  assert.equal(ticks[2].nextBurstInSec, 1);
  assert.equal(ticks[2].remainingTimerSec, 3);
  assert.equal(triggers.length, 1);

  // Tick 4: nextBurstInSec hits 0 -> second burst fires (non-repeating: 'shock_crack'), resets nextBurstInSec to 4
  t.mock.timers.tick(1000);
  assert.equal(triggers.length, 2);
  assert.equal(triggers[1].mode, 'shock_crack');
  assert.notEqual(triggers[1].mode, triggers[0].mode);
  assert.equal(triggers[1].state.burstCount, 2);
  assert.equal(scheduler.getState().remainingTimerSec, 2);

  // Tick 5 & 6: remainingTimerSec hits 0 -> auto-stop with reason 'timer'
  t.mock.timers.tick(2000);
  assert.equal(scheduler.isRunning(), false);
  assert.equal(stops.length, 1);
  assert.equal(stops[0].reason, 'timer');
  assert.equal(stops[0].state.running, false);

  // Manual stop flow
  scheduler.configure({ mode: 'alarm', preset: 'balanced', timerMinutes: 0 });
  scheduler.start();
  assert.equal(scheduler.isRunning(), true);
  assert.equal(scheduler.getState().burstCount, 1);
  assert.equal(scheduler.getState().lastMode, 'alarm');

  t.mock.timers.tick(2000);
  scheduler.stop('manual');
  assert.equal(scheduler.isRunning(), false);
  assert.equal(stops.length, 2);
  assert.equal(stops[1].reason, 'manual');

  // Calling stop again while already stopped should be a no-op
  scheduler.stop('manual');
  assert.equal(stops.length, 2);
});

test('BirdDeterrentEngine plays all 5 modes with mock AudioContext, clamps volume, and supports stopAll()', () => {
  const ctx = createMockAudioContext();
  const engine = new BirdDeterrentEngine(ctx);

  // Master chain verification
  const analyser = engine.getAnalyser();
  assert.ok(analyser, 'analyser should be created');
  assert.equal(analyser.fftSize, 256);
  assert.equal(ctx.created.compressors.length, 1);
  assert.ok(analyser.connections.includes(ctx.destination), 'analyser should connect to destination');

  // Volume clamping
  assert.equal(engine.setVolume(-0.5), 0);
  assert.equal(engine.getVolume(), 0);
  assert.equal(engine.setVolume(2.5), 1);
  assert.equal(engine.getVolume(), 1);
  assert.equal(engine.setVolume(0.65), 0.65);
  assert.equal(engine.getVolume(), 0.65);
  assert.equal(engine.setVolume(Number.NaN), 0);
  assert.equal(engine.getVolume(), 0);
  engine.setVolume(0.8);

  // Play each explicit mode
  const explicitModes = [
    SOUND_MODES.WING_CLAP,
    SOUND_MODES.SHOCK_CRACK,
    SOUND_MODES.RAPTOR,
    SOUND_MODES.ALARM,
    SOUND_MODES.STARTLE,
    SOUND_MODES.HIGH_FREQ,
  ];
  for (const mode of explicitModes) {
    const oscBefore = ctx.created.oscillators.length;
    const res = engine.playMode(mode, { randomize: false, intensity: 1 });
    assert.equal(res.mode, mode);
    assert.ok(res.durationMs > 0, `${mode} should have positive durationMs`);
    assert.ok(
      ctx.created.oscillators.length > oscBefore,
      `${mode} should create oscillator nodes`
    );
  }

  // Window-Penetration EQ & Soft-Clipper toggle
  assert.equal(engine.isWindowBoostEnabled(), true);
  assert.equal(ctx.created.shapers.length, 1);
  assert.equal(engine.setWindowBoost(false), false);
  assert.equal(engine.setWindowBoost(true), true);

  // Custom real-audio clip playback
  const fakeBuf = { duration: 1.4, numberOfChannels: 1, length: 61740, sampleRate: 44100 };
  engine.setCustomClips([{ id: 'c1', name: '大力拍手', buffer: fakeBuf }]);
  assert.equal(engine.getCustomClips().length, 1);
  const customRes = engine.playCustomClip('c1', { randomize: false, intensity: 1 });
  assert.equal(customRes.mode, 'custom');
  assert.equal(customRes.clipName, '大力拍手');
  assert.ok(customRes.durationMs >= 1300);
  engine.setCustomClips([]);

  // Play smart mode multiple times: must resolve to pool without immediate repeat
  const smartPool = new Set([
    SOUND_MODES.WING_CLAP,
    SOUND_MODES.SHOCK_CRACK,
    SOUND_MODES.RAPTOR,
    SOUND_MODES.ALARM,
    SOUND_MODES.STARTLE,
  ]);
  let prevSmart = null;
  for (let i = 0; i < 15; i += 1) {
    const res = engine.playMode(SOUND_MODES.SMART);
    assert.ok(smartPool.has(res.mode), `smart mode resolved unexpectedly to ${res.mode}`);
    assert.notEqual(res.mode, prevSmart, 'smart mode should not repeat immediately');
    assert.ok(res.durationMs > 0);
    prevSmart = res.mode;
  }

  // stopAll() should stop active sources and clear voices cleanly
  const stopCountsBefore = ctx.created.oscillators.reduce((n, o) => n + o.stoppedAt.length, 0);
  engine.stopAll();
  const stopCountsAfter = ctx.created.oscillators.reduce((n, o) => n + o.stoppedAt.length, 0);
  assert.ok(stopCountsAfter > stopCountsBefore, 'stopAll() should schedule stop on active oscillators');

  // Calling stopAll() again with no active voices should not throw
  assert.doesNotThrow(() => engine.stopAll());

  // Without AudioContext, playMode returns durationMs 0 gracefully
  const noCtxEngine = new BirdDeterrentEngine();
  assert.equal(noCtxEngine.getAnalyser(), null);
  const res = noCtxEngine.playMode(SOUND_MODES.RAPTOR);
  assert.deepEqual(res, { mode: SOUND_MODES.RAPTOR, durationMs: 0 });
});

test('MODE_META covers all SOUND_MODES with Traditional Chinese metadata and high_freq safety warning', () => {
  for (const modeId of Object.values(SOUND_MODES)) {
    const meta = MODE_META[modeId];
    assert.ok(meta, `Missing MODE_META entry for ${modeId}`);
    assert.equal(meta.id, modeId);
    assert.ok(meta.name.length > 0);
    assert.ok(meta.subtitle.length > 0);
    assert.ok(meta.freqLabel.length > 0);
    assert.ok(meta.effective.length > 0);
    assert.equal(typeof meta.warning, 'string');
  }
  assert.ok(
    MODE_META[SOUND_MODES.HIGH_FREQ].warning.length > 0,
    'high_freq mode must include a pet/child safety warning'
  );
});

test('IOSAudioBridge handles unlock, wakeLock listeners, and dispose cleanly in headless environment', () => {
  const bridge = new IOSAudioBridge();
  assert.equal(bridge.getContext(), null);
  assert.equal(bridge.isWakeLockActive(), false);

  const states = [];
  const unsubscribe = bridge.onWakeLockChange((active) => states.push(active));
  assert.equal(typeof unsubscribe, 'function');

  // In Node without window.AudioContext, unlock should not throw and returns null
  assert.doesNotThrow(() => bridge.unlock());
  assert.doesNotThrow(() => bridge.setPlaybackActive(true));
  assert.doesNotThrow(() => bridge.setPlaybackActive(false));

  unsubscribe();
  assert.doesNotThrow(() => bridge.dispose());
  assert.equal(bridge.getContext(), null);
});

test('AntiHabituationScheduler continuous preset fires every 5 seconds and respects stop()', (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });

  const triggers = [];
  const scheduler = new AntiHabituationScheduler({
    rng: () => 0,
    onTrigger: (mode, state) => {
      triggers.push({ mode, burstCount: state.burstCount, nextBurstInSec: state.nextBurstInSec });
    },
  });

  assert.equal(pickIntervalSec('continuous', () => 0.5), 5);

  scheduler.configure({ mode: 'smart', preset: 'continuous', timerMinutes: 0 });
  scheduler.start();

  assert.equal(triggers.length, 1);
  assert.equal(triggers[0].nextBurstInSec, 5);

  // 4 seconds elapsed: still waiting
  t.mock.timers.tick(4000);
  assert.equal(triggers.length, 1);

  // 5th second -> 2nd burst fires
  t.mock.timers.tick(1000);
  assert.equal(triggers.length, 2);
  assert.notEqual(triggers[1].mode, triggers[0].mode);

  // Another 5 seconds -> 3rd burst fires
  t.mock.timers.tick(5000);
  assert.equal(triggers.length, 3);

  // Stop clears timer
  scheduler.stop('manual');
  t.mock.timers.tick(10000);
  assert.equal(triggers.length, 3);
});

test('CustomAudioStore degrades gracefully in headless Node environment', async () => {
  const store = new CustomAudioStore();
  assert.equal(store.isSupported(), false);
  assert.equal(store.isRecordingSupported(), false);
  assert.equal(store.isRecording(), false);
  assert.deepEqual(await store.listClips(), []);
});
