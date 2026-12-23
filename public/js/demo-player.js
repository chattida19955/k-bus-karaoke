/**
 * Built-in Web Audio API Karaoke Backing Track Synthesizer
 * Activates automatically if external YouTube embeds are blocked (e.g. inside sandboxed preview webviews)
 * so users can test real sound output, volume, mute, play/pause, seek, next song, and vocal-guide cut immediately!
 */
window.BuiltInKaraokePlayer = (() => {
  let ctx = null;
  let masterGain = null;
  let timer = null;
  let playing = false;
  let muted = false;
  let volume = 0.85;
  let vocalCut = false;
  let stepIndex = 0;
  let elapsedSec = 0;
  let totalSec = 180;
  let songSeed = 0;
  let onEndedCb = null;
  let onTickCb = null;

  // Pleasant Thai pop ballad / party chord progressions (Hz)
  const PROGRESSIONS = [
    // C - G - Am - F (classic Thai pop)
    [
      { bass: 130.81, chord: [261.63, 329.63, 392.0], mel: [523.25, 587.33, 659.25, 523.25] },
      { bass: 98.0,   chord: [246.94, 293.66, 392.0], mel: [587.33, 659.25, 783.99, 587.33] },
      { bass: 110.0,  chord: [220.0,  261.63, 329.63], mel: [659.25, 587.33, 523.25, 440.0] },
      { bass: 87.31,  chord: [220.0,  261.63, 349.23], mel: [523.25, 440.0,  392.0,  523.25] },
    ],
    // G - D - Em - C (uplifting rock/pop)
    [
      { bass: 98.0,   chord: [246.94, 293.66, 392.0], mel: [392.0,  493.88, 587.33, 493.88] },
      { bass: 146.83, chord: [293.66, 369.99, 440.0], mel: [587.33, 659.25, 587.33, 440.0] },
      { bass: 82.41,  chord: [246.94, 329.63, 392.0], mel: [493.88, 587.33, 659.25, 587.33] },
      { bass: 130.81, chord: [261.63, 329.63, 392.0], mel: [523.25, 493.88, 440.0,  392.0] },
    ],
    // F - G - Em - Am (emotional Thai ballad)
    [
      { bass: 87.31,  chord: [220.0,  261.63, 349.23], mel: [523.25, 587.33, 659.25, 587.33] },
      { bass: 98.0,   chord: [246.94, 293.66, 392.0], mel: [587.33, 659.25, 783.99, 659.25] },
      { bass: 82.41,  chord: [246.94, 329.63, 392.0], mel: [659.25, 587.33, 493.88, 523.25] },
      { bass: 110.0,  chord: [220.0,  261.63, 329.63], mel: [440.0,  523.25, 587.33, 523.25] },
    ],
  ];

  function ensureAudio() {
    if (!ctx) {
      ctx = window.KaraokeAudio?.getCtx?.() || new (window.AudioContext || window.webkitAudioContext)();
      masterGain = ctx.createGain();
      masterGain.gain.value = muted ? 0 : volume;
      masterGain.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function updateMasterGain() {
    if (!masterGain || !ctx) return;
    const target = muted ? 0 : volume;
    masterGain.gain.setTargetAtTime(target, ctx.currentTime, 0.04);
  }

  function playTone(freq, start, dur, type, vol) {
    if (!ctx || !masterGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    g.gain.setValueAtTime(0.0001, start);
    g.gain.linearRampToValueAtTime(vol, start + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
    osc.connect(g).connect(masterGain);
    osc.start(start);
    osc.stop(start + dur + 0.02);
  }

  function playKick(start) {
    if (!ctx || !masterGain) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, start);
    osc.frequency.exponentialRampToValueAtTime(42, start + 0.14);
    g.gain.setValueAtTime(0.28, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.18);
    osc.connect(g).connect(masterGain);
    osc.start(start);
    osc.stop(start + 0.2);
  }

  function playHiHat(start) {
    if (!ctx || !masterGain) return;
    const bufLen = Math.floor(ctx.sampleRate * 0.04);
    const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) data[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.055, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.04);
    src.connect(hp).connect(g).connect(masterGain);
    src.start(start);
    src.stop(start + 0.05);
  }

  function tickStep() {
    if (!playing) return;
    const ac = ensureAudio();
    if (!ac) return;
    const now = ac.currentTime;
    const prog = PROGRESSIONS[songSeed % PROGRESSIONS.length];
    const barIdx = Math.floor(stepIndex / 4) % prog.length;
    const beat = stepIndex % 4;
    const bar = prog[barIdx];

    // Beat 0: lush electric-piano pad chord + bass + kick
    if (beat === 0) {
      bar.chord.forEach((f) => playTone(f, now, 1.55, 'triangle', 0.065));
      playTone(bar.bass, now, 1.5, 'sine', 0.18);
      playKick(now);
    } else if (beat === 2) {
      playKick(now);
      playTone(bar.bass, now, 0.7, 'sine', 0.12);
    }
    playHiHat(now);

    // Guide vocal melody (muted when Vocal Cut is active!)
    if (!vocalCut) {
      const note = bar.mel[beat];
      if (note) playTone(note, now, 0.36, 'sine', 0.11);
    }

    stepIndex++;
    elapsedSec += 0.42;
    onTickCb?.(elapsedSec, totalSec, beat);
    if (elapsedSec >= totalSec) {
      stop();
      onEndedCb?.();
    }
  }

  function parseDuration(str) {
    const m = String(str || '').match(/(\d+):(\d+)/);
    if (!m) return 180;
    return Math.max(30, Number(m[1]) * 60 + Number(m[2]));
  }

  function start(song, { onEnded, onTick } = {}) {
    stop();
    onEndedCb = onEnded || null;
    onTickCb = onTick || null;
    totalSec = parseDuration(song?.duration);
    elapsedSec = 0;
    stepIndex = 0;
    songSeed = String(song?.videoId || song?.title || '0')
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

    ensureAudio();
    playing = true;
    tickStep();
    timer = setInterval(tickStep, 420);
  }

  function pause() {
    playing = false;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function resume() {
    if (playing) return;
    ensureAudio();
    playing = true;
    tickStep();
    timer = setInterval(tickStep, 420);
  }

  function stop() {
    pause();
    elapsedSec = 0;
    stepIndex = 0;
  }

  function seek(sec) {
    elapsedSec = Math.max(0, Math.min(totalSec, Number(sec) || 0));
    stepIndex = Math.floor(elapsedSec / 0.42);
    onTickCb?.(elapsedSec, totalSec, stepIndex % 4);
  }

  function setVolume(volPercent, isMuted) {
    volume = Math.max(0, Math.min(1, (Number(volPercent) || 0) / 100));
    muted = Boolean(isMuted);
    updateMasterGain();
  }

  function setVocalCut(enabled) {
    vocalCut = Boolean(enabled);
  }

  function isAudioSuspended() {
    return !ctx || ctx.state !== 'running';
  }

  return {
    start,
    pause,
    resume,
    stop,
    seek,
    setVolume,
    setVocalCut,
    isAudioSuspended,
    getState: () => ({ playing, elapsedSec, totalSec }),
  };
})();
