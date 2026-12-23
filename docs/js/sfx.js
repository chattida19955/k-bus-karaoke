/**
 * Synthesized Web Audio API Sound Effects & AudioWorklet Vocal-Cut Helper
 * Zero external MP3 dependencies — plays reliably in every modern browser.
 */
window.KaraokeAudio = (() => {
  let ctx = null;
  let workletReady = false;

  function getCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  async function ensureWorklet() {
    const ac = getCtx();
    if (!ac || !ac.audioWorklet) return null;
    if (!workletReady) {
      try {
        await ac.audioWorklet.addModule('./js/voice-worklet.js');
        workletReady = true;
      } catch (err) {
        console.warn('[audio] AudioWorklet load skipped:', err.message);
        return null;
      }
    }
    return ac;
  }

  function createNoiseBuffer(ac, seconds = 1.2) {
    const length = Math.floor(ac.sampleRate * seconds);
    const buf = ac.createBuffer(1, length, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  function playSfx(kind) {
    const ac = getCtx();
    if (!ac) return;
    const now = ac.currentTime;

    if (kind === 'chime') {
      const notes = [587.33, 880];
      notes.forEach((freq, idx) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        g.gain.setValueAtTime(0.001, now + idx * 0.08);
        g.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.08 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.32);
        osc.connect(g).connect(ac.destination);
        osc.start(now + idx * 0.08);
        osc.stop(now + idx * 0.08 + 0.34);
      });
      return;
    }

    if (kind === 'applause') {
      const buf = createNoiseBuffer(ac, 1.8);
      for (let i = 0; i < 6; i++) {
        const src = ac.createBufferSource();
        src.buffer = buf;
        const filter = ac.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1100 + i * 240;
        filter.Q.value = 1.6;
        const g = ac.createGain();
        const start = now + i * 0.06;
        g.gain.setValueAtTime(0.001, start);
        g.gain.linearRampToValueAtTime(0.09, start + 0.15);
        g.gain.exponentialRampToValueAtTime(0.001, start + 1.5);
        src.connect(filter).connect(g).connect(ac.destination);
        src.start(start);
        src.stop(start + 1.55);
      }
      return;
    }

    if (kind === 'rimshot') {
      // ตึง-โป๊ะ!
      const freqs = [160, 120];
      freqs.forEach((f, idx) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        const t = now + idx * 0.14;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t);
        osc.frequency.exponentialRampToValueAtTime(55, t + 0.12);
        g.gain.setValueAtTime(0.32, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.connect(g).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.16);
      });
      // Cymbal crash
      const src = ac.createBufferSource();
      src.buffer = createNoiseBuffer(ac, 0.7);
      const hp = ac.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 4200;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.22, now + 0.32);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      src.connect(hp).connect(g).connect(ac.destination);
      src.start(now + 0.32);
      src.stop(now + 0.98);
      return;
    }

    if (kind === 'airhorn') {
      const ratios = [1, 1.007, 1.5, 2.01];
      ratios.forEach((r) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(392 * r, now);
        osc.frequency.exponentialRampToValueAtTime(440 * r, now + 0.05);
        osc.frequency.setValueAtTime(440 * r, now + 0.55);
        g.gain.setValueAtTime(0.001, now);
        g.gain.linearRampToValueAtTime(0.06, now + 0.03);
        g.gain.setValueAtTime(0.06, now + 0.52);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.78);
        osc.connect(g).connect(ac.destination);
        osc.start(now);
        osc.stop(now + 0.8);
      });
      return;
    }

    if (kind === 'fanfare' || kind === 'cheer') {
      const chord = kind === 'fanfare' ? [523.25, 659.25, 783.99, 1046.5] : [440, 554.37, 659.25, 880];
      chord.forEach((f, idx) => {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        const t = now + idx * 0.09;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(f, t);
        g.gain.setValueAtTime(0.001, t);
        g.gain.linearRampToValueAtTime(0.14, t + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
        osc.connect(g).connect(ac.destination);
        osc.start(t);
        osc.stop(t + 0.68);
      });
    }
  }

  return {
    getCtx,
    ensureWorklet,
    playSfx,
  };
})();
