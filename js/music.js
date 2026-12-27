/* =========================================================
   MUSIC — generative Web Audio soundtrack (no audio files)
   "party" : upbeat 124 BPM groove for the whole site
   "tense" : dark heartbeat pulse for the chase, speeds up
             with the danger level via setIntensity(0..1)
   ========================================================= */
"use strict";

window.__music = (function () {
  let ctx = null, master = null, modeGain = null;
  let mode = "party";
  let pendingMode = "party"; // desired mode even if set before first user tap
  let started = false;
  let muted = false;
  let timer = null;
  let step = 0;
  let nextTime = 0;
  let intensity = 0;          // 0..1, only used by the tense track

  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function init() {
    if (started) return;
    started = true;
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain();
    modeGain = ctx.createGain();
    modeGain.gain.value = 1;
    modeGain.connect(master);
    master.connect(ctx.destination);
    master.gain.value = pendingMode === "tense" ? 0.30 : 0.16;
    mode = pendingMode;
    nextTime = ctx.currentTime + 0.1;
    step = 0;
    timer = setInterval(scheduler, 25);
  }

  /* ---------- tiny synth voices ---------- */
  function tone(freq, t, dur, type, vol, slideTo) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(modeGain);
    o.start(t); o.stop(t + dur + 0.05);
  }
  function kick(t, vol) {
    tone(140, t, 0.22, "sine", vol, 45);
  }
  function noise(t, dur, vol, hp) {
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "highpass";
    f.frequency.value = hp;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(modeGain);
    src.start(t);
  }
  function drone(freq, t, dur, vol, cutoff) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(modeGain);
    o.start(t); o.stop(t + dur + 0.05);
  }

  /* ---------- party: C – G – Am – F, arpeggio + bass + drums ---------- */
  const CHORDS = [
    [60, 64, 67], // C
    [55, 59, 62], // G
    [57, 60, 64], // Am
    [53, 57, 60], // F
  ];
  function partyStep(s, t) {
    const bar = Math.floor(s / 16) % 4;
    const st = s % 16;
    const chord = CHORDS[bar];
    // bouncy arpeggio lead
    const note = chord[[0, 1, 2, 1][st % 4]] + 12;
    tone(midi(note), t, 0.14, "triangle", st % 4 === 0 ? 0.5 : 0.3);
    // bass on the beat
    if (st % 4 === 0) tone(midi(chord[0] - 24), t, 0.3, "sine", 0.65);
    // kick + hats + clap
    if (st % 4 === 0) kick(t, 0.8);
    if (st % 4 === 2) noise(t, 0.04, 0.18, 7000);
    if (st === 4 || st === 12) noise(t, 0.12, 0.3, 1500);
  }

  function bassPluck(freq, t, dur, vol, cutoffStart) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = freq;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(cutoffStart, t);
    f.frequency.exponentialRampToValueAtTime(160, t + dur); // snappy filter sweep
    f.Q.value = 7; // resonant, menacing bite
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(modeGain);
    o.start(t); o.stop(t + dur + 0.05);
  }

  /* ---------- tense: driving minor bass ostinato, heartbeat, metallic screech ---------- */
  function tenseStep(s, t) {
    const st = s % 16;
    const bar = Math.floor(s / 16);
    const bpm16 = (60 / (100 + 45 * intensity)) / 4;
    // relentless staccato bass riff — A minor with a menacing flat-2 (Bb)
    const OST = [33, 33, 36, 33, 34, 33, 31, 28]; // A1, C2, Bb1, G1, E1
    if (st % 2 === 0) {
      const note = OST[(st / 2 + bar) % OST.length];
      bassPluck(midi(note), t, bpm16 * 1.7, 0.55, 700 + 1100 * intensity);
    }
    // sub-bass pedal root (A / Eb tritone) every bar
    if (st === 0) {
      const root = (bar % 4 === 3) ? 39 : 33;
      drone(midi(root - 12), t, bpm16 * 14, 0.35, 140 + 200 * intensity);
    }
    // heartbeat: lub-dub, gets a third thump when things get desperate
    if (st === 0) kick(t, 1.0);
    if (st === 3) kick(t, 0.6);
    if (intensity > 0.6 && st === 10) kick(t, 0.5);
    // metallic hats / ticking, denser with danger
    if (st % 4 === 2 || (intensity > 0.5 && st % 2 === 1)) noise(t, 0.03, 0.12 + 0.12 * intensity, 8000);
    // cold metallic screech stabs (minor-2nd cluster)
    if ((st === 6 && bar % 2 === 1) || (intensity > 0.65 && st === 14)) {
      tone(midi(87), t, 0.22, "sawtooth", 0.06, midi(82));
      tone(midi(88), t, 0.22, "square", 0.04, midi(83));
    }
  }

  function scheduler() {
    if (!ctx || muted) return;
    const bpm = mode === "party" ? 124 : 100 + 45 * intensity;
    const sec16 = 60 / bpm / 4;
    while (nextTime < ctx.currentTime + 0.12) {
      if (mode === "party") partyStep(step, nextTime);
      else tenseStep(step, nextTime);
      nextTime += sec16;
      step++;
    }
  }

  function setMode(next) {
    pendingMode = next;
    if (!started || next === mode) return;
    // quick fade out, swap, fade back in
    modeGain.gain.cancelScheduledValues(ctx.currentTime);
    modeGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
    setTimeout(() => {
      mode = next;
      step = 0;
      master.gain.setTargetAtTime(next === "tense" ? 0.30 : 0.16, ctx.currentTime, 0.3); // tense plays louder
      modeGain.gain.setTargetAtTime(1, ctx.currentTime, 0.2);
    }, 350);
  }

  return {
    init,
    unlock() {
      if (!started) this.init();
      if (ctx && !muted && ctx.state === "suspended") {
        ctx.resume().then(() => { nextTime = Math.max(nextTime, ctx.currentTime + 0.05); }).catch(() => {});
      }
    },
    setMode,
    setIntensity(p) { intensity = Math.max(0, Math.min(1, p)); },
    toggleMute() {
      if (!started) return false;
      muted = !muted;
      if (muted) { if (ctx) ctx.suspend(); }
      else if (ctx) { ctx.resume(); nextTime = ctx.currentTime + 0.1; }
      return muted;
    },
    get started() { return started; },
  };
})();
