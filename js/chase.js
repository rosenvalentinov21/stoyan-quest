/* =========================================================
   CHALLENGE 2 — THE CHASE
   You are the can. The cat wants the can. Survive 120 s.
   Geometry spawns over time and BLOCKS BOTH you and the cat —
   use it to wall the cat off, but don't get cornered yourself.
   ========================================================= */
"use strict";

(function () {
  const DURATION = 120;              // seconds to survive
  const COUNTDOWN = 3;               // seconds before cat wakes up
  const PLAYER_SPEED = 430;          // px/s the can can travel
  const PLAYER_R = 20;
  const CAT_R = 26;

  const canvas = document.getElementById("chase-canvas");
  const ctx = canvas.getContext("2d");
  const timeEl = document.getElementById("chase-time");
  const dangerEl = document.getElementById("danger-fill");
  const statusEl = document.getElementById("chase-status");
  const overlay = document.getElementById("chase-overlay");
  const overlayText = document.getElementById("chase-overlay-text");
  const startBtn = document.getElementById("chase-start-btn");

  const catImg = new Image();
  catImg.src = "assets/cat.png";
  const catHardImg = new Image();          // pixel-art rage cat for the endgame
  catHardImg.src = "assets/cat-hard.png";
  const HARD_AT = 0.7;                     // switch at 70% of the run (~last 36 s)
  const canImg = new Image();
  canImg.src = "assets/can.png";

  let W = 0, H = 0, dpr = 1;
  let speedScale = 1; // normalizes speeds for small/mobile vs large screens
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let running = false, finished = false;
  let lastTs = 0;
  let elapsed = 0;          // survival time (starts after countdown)
  let countdownLeft = COUNTDOWN;
  let spawnTimer = 0;
  let obstacles = [];
  let hardAnnounced = false;
  let meowDone = false;
  let audioCtx = null;
  const mouse = { x: 0, y: 0, has: false };
  const player = { x: 0, y: 0 };
  const cat = { x: 0, y: 0 };
  let stuckTimer = 0;
  let catPath = [];        // A* waypoints around geometry
  let repathTimer = 0;
  let leapTimer = 0;       // >0: the cat is leaping THROUGH an obstacle
  let prevCatX = 0, prevCatY = 0, stuckWatch = 0; // last-resort anti-stuck watchdog

  /* short synthesized "meow" when the chase begins */
  function playMeow() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      osc.type = "sawtooth";
      // meow pitch contour: rise, wail, fall
      osc.frequency.setValueAtTime(480, t0);
      osc.frequency.linearRampToValueAtTime(780, t0 + 0.15);
      osc.frequency.setValueAtTime(780, t0 + 0.28);
      osc.frequency.linearRampToValueAtTime(320, t0 + 0.6);
      const filter = audioCtx.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = 1100;
      filter.Q.value = 1.2;
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.3, t0 + 0.06);
      gain.gain.setValueAtTime(0.25, t0 + 0.35);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.65);
      osc.connect(filter).connect(gain).connect(audioCtx.destination);
      osc.start(t0); osc.stop(t0 + 0.7);
    } catch (_) { /* audio unavailable — game still works */ }
  }

  /* dramatic synthesized growl when the rage cat appears (no audio file needed) */
  function playRageSound() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const t0 = audioCtx.currentTime;
      // low growl: detuned saws sliding down
      [0, 7].forEach((detune) => {
        const osc = audioCtx.createOscillator();
        osc.type = "sawtooth";
        osc.frequency.setValueAtTime(160, t0);
        osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.9);
        osc.detune.value = detune * 10;
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.25, t0 + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 1.1);
        osc.connect(gain).connect(audioCtx.destination);
        osc.start(t0); osc.stop(t0 + 1.2);
      });
      // short noise burst for the "hiss"
      const len = Math.floor(audioCtx.sampleRate * 0.4);
      const buf = audioCtx.createBuffer(1, len, audioCtx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const noise = audioCtx.createBufferSource();
      noise.buffer = buf;
      const nGain = audioCtx.createGain();
      nGain.gain.value = 0.12;
      const filter = audioCtx.createBiquadFilter();
      filter.type = "highpass";
      filter.frequency.value = 2000;
      noise.connect(filter).connect(nGain).connect(audioCtx.destination);
      noise.start(t0);
    } catch (_) { /* audio unavailable — game still works */ }
  }

  function resize() {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    dpr = window.devicePixelRatio || 1;
    W = rect.width; H = rect.height;
    speedScale = Math.max(0.55, Math.min(1.25, Math.min(W, H) / 560));
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    keepInside(player, PLAYER_R + 4);
    keepInside(cat, CAT_R + 4);
  }
  function keepInside(ent, r) {
    ent.x = clamp(ent.x, r, Math.max(r, W - r));
    ent.y = clamp(ent.y, r, Math.max(r, H - r));
  }
  window.addEventListener("resize", resize);

  canvas.addEventListener("mousemove", (e) => {
    const r = canvas.getBoundingClientRect();
    mouse.x = e.clientX - r.left;
    mouse.y = e.clientY - r.top;
    mouse.has = true;
  });
  const onTouch = (e) => {
    const r = canvas.getBoundingClientRect();
    const t = e.touches[0];
    if (!t) return;
    mouse.x = t.clientX - r.left;
    mouse.y = t.clientY - r.top;
    mouse.has = true;
    e.preventDefault();
  };
  canvas.addEventListener("touchstart", onTouch, { passive: false });
  canvas.addEventListener("touchmove", onTouch, { passive: false });

  /* difficulty curves — tougher opening, tougher finale, plus the last-20 s burst */
  const FINAL_RUSH_P = (120 - 20) / 120; // last 20 seconds
  const catSpeed = (p) => (110 + 170 * p * p) * (1.089 - 0.198 * p * p) * (p >= FINAL_RUSH_P ? 1.1 : 1);
  const spawnEvery = (p) => (3.2 - 1.6 * p) * (isMobileArena() ? 2.2 / 1.15 : 1) * (0.99 + 0.18 * p);       // denser early, sparser late
  const maxObstacles = (p) => {
    const base = Math.max(2, Math.round((4 + 22 * p) * areaRatio()));
    return isMobileArena() ? Math.max(2, Math.round(base * 0.45 * 1.15)) : base;
  };

  function reset() {
    resize();
    obstacles = [];
    elapsed = 0;
    countdownLeft = COUNTDOWN;
    spawnTimer = 1.2;
    hardAnnounced = false;
    meowDone = false;
    player.x = W * 0.25; player.y = H * 0.5;
    cat.x = W * 0.85; cat.y = H * 0.5;
    mouse.x = player.x; mouse.y = player.y; mouse.has = true;
    finished = false;
    catPath = [];
    leapTimer = 0;
    stuckTimer = 0;
    repathTimer = 0;
    prevCatX = cat.x; prevCatY = cat.y; stuckWatch = 0;
    statusEl.textContent = "ПРИГОТВИ СЕ…";
    dangerEl.style.width = "0%";
  }

  /* density and spawn pacing adapt to the arena size — phones get few, tiny blocks */
  function isMobileArena() { return W < 600 || Math.min(W, H) < 450; }
  function areaRatio() {
    return Math.max(0.22, Math.min(1, (W * H) / (950 * 600)));
  }
  function sizeScale() {
    return Math.max(0.42, Math.min(1, Math.min(W, H) / 620));
  }

  /* the arena must never be split: after adding a candidate obstacle,
     every free cell must still be reachable — AND passages must be wide
     enough for the can (checked with 1.4x player radius on a finer grid) */
  function freeSpaceConnected() {
    const C = 20; // finer grid so narrow corridors are measured accurately
    const cols = Math.ceil(W / C), rows = Math.ceil(H / C);
    const free = new Uint8Array(cols * rows);
    let total = 0, start = -1;
    const px = Math.floor(player.x / C), py = Math.floor(player.y / C);
    const gapR = PLAYER_R * 1.4;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      if (!pointBlocked(i * C + C / 2, j * C + C / 2, gapR)) {
        free[j * cols + i] = 1;
        total++;
        if (start === -1 || (i === px && j === py)) start = j * cols + i;
      }
    }
    if (total < 40) return false; // never leave tiny pockets of space
    const seen = new Uint8Array(cols * rows);
    const queue = [start];
    seen[start] = 1;
    let reached = 0;
    while (queue.length) {
      const k = queue.pop();
      reached++;
      const i = k % cols, j = Math.floor(k / cols);
      const nb = [];
      if (i > 0) nb.push(k - 1);
      if (i < cols - 1) nb.push(k + 1);
      if (j > 0) nb.push(k - cols);
      if (j < rows - 1) nb.push(k + cols);
      for (const n of nb) if (free[n] && !seen[n]) { seen[n] = 1; queue.push(n); }
    }
    return reached === total;
  }

  function spawnObstacle(p) {
    const s = sizeScale();
    const occupiedArea = obstacles.reduce((sum, o) => sum + o.w * o.h, 0);
    for (let attempt = 0; attempt < 30; attempt++) {
      const w = Math.min(W * 0.28, (34 + Math.random() * (50 + 45 * p)) * s);
      const h = Math.min(H * 0.25, (34 + Math.random() * (50 + 45 * p)) * s);
      // never cover too much of the arena — plenty of room to run (12% cap on phones)
      const cap = W * H * (isMobileArena() ? 0.12 : 0.2);
      if (occupiedArea + w * h > cap) return;
      const x = Math.random() * Math.max(1, W - w - 20) + 10;
      const y = Math.random() * Math.max(1, H - h - 20) + 10;
      const cx = x + w / 2, cy = y + h / 2;
      const dPlayer = Math.hypot(cx - player.x, cy - player.y);
      const dCat = Math.hypot(cx - cat.x, cy - cat.y);
      const dMouse = Math.hypot(cx - mouse.x, cy - mouse.y);
      const minDP = Math.min(170, Math.min(W, H) * 0.34);
      if (dPlayer < minDP || dCat < Math.min(120, minDP) || dMouse < minDP * 0.9) continue;
      obstacles.push({ x, y, w, h, born: elapsed });
      if (!freeSpaceConnected()) { obstacles.pop(); continue; } // would seal off or narrow an exit — reject
      return;
    }
  }

  function pointBlocked(x, y, r) {
    for (const o of obstacles) {
      const nx = Math.max(o.x, Math.min(x, o.x + o.w));
      const ny = Math.max(o.y, Math.min(y, o.y + o.h));
      if (Math.hypot(x - nx, y - ny) < r) return true;
    }
    return false;
  }

  /* move the can toward the cursor, sliding along obstacle walls */
  function movePlayer(dt) {
    if (!mouse.has) return;
    const dx = mouse.x - player.x, dy = mouse.y - player.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 1) return;
    const step = Math.min(dist, PLAYER_SPEED * speedScale * dt);
    const ux = dx / dist, uy = dy / dist;
    let nx = player.x + ux * step, ny = player.y + uy * step;
    if (!pointBlocked(nx, ny, PLAYER_R)) { player.x = nx; player.y = ny; return; }
    nx = player.x + ux * step; ny = player.y;                       // try x only
    if (!pointBlocked(nx, ny, PLAYER_R)) { player.x = nx; return; }
    nx = player.x; ny = player.y + uy * step;                       // try y only
    if (!pointBlocked(nx, ny, PLAYER_R)) { player.y = ny; }
    /* fully blocked — the trap has sprung */
  }

  /* ---------- A* grid pathfinding so the cat never stays stuck ---------- */
  const CELL = 28;
  const cellBlocked = (x, y) => pointBlocked(x, y, CAT_R + 2); // only paths the cat truly fits through

  function findPath() {
    const cols = Math.ceil(W / CELL), rows = Math.ceil(H / CELL);
    const idx = (i, j) => j * cols + i;
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const si = clamp(Math.floor(cat.x / CELL), 0, cols - 1);
    const sj = clamp(Math.floor(cat.y / CELL), 0, rows - 1);
    let gi = clamp(Math.floor(player.x / CELL), 0, cols - 1);
    let gj = clamp(Math.floor(player.y / CELL), 0, rows - 1);
    // if the goal cell is blocked for the cat, aim for a free neighbour
    if (cellBlocked(gi * CELL + CELL / 2, gj * CELL + CELL / 2)) {
      let best = null, bestD = Infinity;
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const i = gi + di, j = gj + dj;
        if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
        if (cellBlocked(i * CELL + CELL / 2, j * CELL + CELL / 2)) continue;
        const d = di * di + dj * dj;
        if (d < bestD) { bestD = d; best = [i, j]; }
      }
      if (!best) return null;
      [gi, gj] = best;
    }
    const open = [{ i: si, j: sj, g: 0, f: 0 }];
    const came = new Map(), gScore = new Map([[idx(si, sj), 0]]);
    const closed = new Set();
    const h = (i, j) => Math.hypot(i - gi, j - gj);
    let found = false, guard = 0;
    while (open.length && guard++ < 4000) {
      open.sort((a, b) => a.f - b.f);
      const cur = open.shift();
      const ck = idx(cur.i, cur.j);
      if (closed.has(ck)) continue;
      closed.add(ck);
      if (cur.i === gi && cur.j === gj) { found = true; break; }
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = cur.i + di, j = cur.j + dj;
        if (i < 0 || j < 0 || i >= cols || j >= rows) continue;
        if (cellBlocked(i * CELL + CELL / 2, j * CELL + CELL / 2)) continue;
        // no cutting corners diagonally through two blocked cells
        if (di && dj && (cellBlocked((cur.i + di) * CELL + CELL / 2, cur.j * CELL + CELL / 2)
                      || cellBlocked(cur.i * CELL + CELL / 2, (cur.j + dj) * CELL + CELL / 2))) continue;
        const k = idx(i, j);
        if (closed.has(k)) continue;
        const g = cur.g + Math.hypot(di, dj);
        if (gScore.has(k) && gScore.get(k) <= g) continue;
        gScore.set(k, g);
        came.set(k, ck);
        open.push({ i, j, g, f: g + h(i, j) });
      }
    }
    if (!found) return null;
    const path = [];
    let k = idx(gi, gj);
    while (k !== undefined && k !== idx(si, sj)) {
      path.unshift({ x: (k % cols) * CELL + CELL / 2, y: Math.floor(k / cols) * CELL + CELL / 2 });
      k = came.get(k);
    }
    return path.length ? path : null;
  }

  /* move with wall sliding; returns true if the cat actually moved */
  function catStep(ux, uy, step, ignoreWalls) {
    let nx = cat.x + ux * step, ny = cat.y + uy * step;
    if (ignoreWalls || pointBlocked(cat.x, cat.y, CAT_R) || !pointBlocked(nx, ny, CAT_R)) {
      cat.x = nx; cat.y = ny; return true;
    }
    nx = cat.x + ux * step; ny = cat.y;                             // try x only
    if (!pointBlocked(nx, ny, CAT_R)) { cat.x = nx; return true; }
    nx = cat.x; ny = cat.y + uy * step;                             // try y only
    if (!pointBlocked(nx, ny, CAT_R)) { cat.y = ny; return true; }
    return false;
  }

  function moveCat(dt, p) {
    const speed = catSpeed(p) * speedScale;
    // leaping through an obstacle — nothing can stop this jump
    if (leapTimer > 0) {
      leapTimer -= dt;
      const dx = player.x - cat.x, dy = player.y - cat.y;
      const dist = Math.hypot(dx, dy) || 1;
      catStep(dx / dist, dy / dist, speed * 1.6 * dt, true);
      stuckTimer = 0;
      return;
    }

    // follow a computed path if we have one
    if (catPath.length) {
      repathTimer -= dt;
      if (repathTimer <= 0) { const fresh = findPath(); if (fresh) catPath = fresh; repathTimer = 0.8; }
      const wp = catPath[0];
      const dx = wp.x - cat.x, dy = wp.y - cat.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 8) { catPath.shift(); return; }
      const moved = catStep(dx / dist, dy / dist, speed * dt, false);
      if (!moved) {
        stuckTimer += dt;
        if (stuckTimer > 0.5) { const fresh = findPath(); catPath = fresh || []; stuckTimer = 0; if (!fresh) leapTimer = 0.8; }
      } else stuckTimer = 0;
      // clear line to the can again? drop the detour
      if (!catPath.length) return;
      return;
    }

    // direct chase with wall sliding
    const dx = player.x - cat.x, dy = player.y - cat.y;
    const dist = Math.hypot(dx, dy) || 1;
    const moved = catStep(dx / dist, dy / dist, speed * dt, false);
    if (!moved || Math.hypot(dx, dy) > 200) {
      // only count as stuck when barely progressing
      if (!moved) stuckTimer += dt; else stuckTimer = Math.max(0, stuckTimer - dt);
    } else stuckTimer = 0;

    if (stuckTimer > 0.5) {
      const path = findPath();     // shortest way around…
      if (path) { catPath = path; repathTimer = 0.8; }
      else { leapTimer = 0.8; }    // …or jump straight through!
      stuckTimer = 0;
    }
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    // backdrop grid
    ctx.strokeStyle = "rgba(255,255,255,0.05)";
    ctx.lineWidth = 1;
    for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let y = 0; y < H; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // obstacles (glowing geometry — solid for YOU)
    for (const o of obstacles) {
      const age = Math.min(1, (elapsed - o.born) * 3);
      ctx.save();
      ctx.globalAlpha = 0.35 + 0.4 * age;
      ctx.fillStyle = "#845ef7";
      ctx.shadowColor = "#845ef7";
      ctx.shadowBlur = 18;
      const r = 8;
      ctx.beginPath();
      ctx.roundRect(o.x, o.y, o.w, o.h, r);
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = "rgba(255,255,255,0.35)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(o.x, o.y, o.w, o.h, r);
      ctx.stroke();
    }

    // can (player)
    const pSize = PLAYER_R * 2.6;
    if (canImg.complete && canImg.naturalWidth) {
      ctx.drawImage(canImg, player.x - pSize / 2, player.y - pSize / 2, pSize, pSize);
    } else {
      ctx.fillStyle = "#ffa94d";
      ctx.beginPath(); ctx.arc(player.x, player.y, PLAYER_R, 0, Math.PI * 2); ctx.fill();
    }

    // cat (chaser) — normal photo first, pixel-art rage cat in the endgame
    const cSize = CAT_R * 2.8 * (leapTimer > 0 ? 1.3 : 1); // puffs up mid-leap
    const hard = elapsed / DURATION >= HARD_AT;
    const img = hard ? catHardImg : catImg;
    const ang = Math.atan2(player.y - cat.y, player.x - cat.x)
              + (hard ? Math.PI / 2 : 0);  // normal photo faces right, rage photo faces up
    ctx.save();
    if (img.complete && img.naturalWidth) {
      ctx.shadowColor = hard ? "rgba(255,49,49,0.95)" : "rgba(255,107,107,0.7)";
      ctx.shadowBlur = hard ? 26 : 16;
      ctx.beginPath();
      ctx.arc(cat.x, cat.y, cSize / 2, 0, Math.PI * 2);
      ctx.fillStyle = "#212529";
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.translate(cat.x, cat.y);
      if (hard) {
        ctx.rotate(ang); // rage head spins toward the can
      } else if (player.x < cat.x) {
        ctx.scale(-1, 1); // normal photo stays upright — just mirror to face the can
      }
      ctx.beginPath();
      ctx.arc(0, 0, cSize / 2, 0, Math.PI * 2);
      ctx.clip();
      ctx.drawImage(img, -cSize / 2, -cSize / 2, cSize, cSize);
      ctx.restore();
      ctx.strokeStyle = hard ? "#ff3131" : "#ff6b6b";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cat.x, cat.y, cSize / 2, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.fillStyle = "#ff6b6b";
      ctx.beginPath(); ctx.arc(cat.x, cat.y, CAT_R, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }

  function fmt(t) {
    const s = Math.max(0, Math.ceil(t));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }

  function endRun(win) {
    running = false;
    finished = true;
    overlay.classList.remove("hidden");
    if (win) {
      overlayText.className = "chase-overlay-text win";
      overlayText.textContent = "Браво, но Нуф не е доволен";
      startBtn.classList.add("hidden");
      setTimeout(() => window.__quest.goTo("pushups"), 2200);
    } else {
      overlayText.className = "chase-overlay-text fail";
      overlayText.textContent = "Нуф те покори! 😼";
      startBtn.textContent = "ОПИТАЙ ПАК";
      startBtn.classList.remove("hidden");
    }
  }

  function frame(ts) {
    if (!running) return;
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;

    if (countdownLeft > 0) {
      countdownLeft -= dt;
      if (countdownLeft <= 0 && !meowDone) { meowDone = true; playMeow(); }
      statusEl.textContent = countdownLeft > 0 ? Math.ceil(countdownLeft) + "…" : "БЯГАЙ!";
      draw();
      requestAnimationFrame(frame);
      return;
    }

    elapsed += dt;
    const p = Math.min(1, elapsed / DURATION);

    spawnTimer -= dt;
    if (spawnTimer <= 0 && obstacles.length < maxObstacles(p)) {
      spawnObstacle(p);
      spawnTimer = spawnEvery(p);
    }

    movePlayer(dt);
    moveCat(dt, p);
    keepInside(player, PLAYER_R);
    keepInside(cat, CAT_R);

    // watchdog: if the cat barely moves for 1.2 s (whatever the reason),
    // abandon any detour and leap straight through the geometry
    const catMoved = Math.hypot(cat.x - prevCatX, cat.y - prevCatY);
    prevCatX = cat.x; prevCatY = cat.y;
    if (leapTimer <= 0) {
      const farFromCan = Math.hypot(cat.x - player.x, cat.y - player.y) > CAT_R + PLAYER_R;
      if (catMoved < 0.5 && farFromCan) stuckWatch += dt; else stuckWatch = 0;
      if (stuckWatch > 1.2) { catPath = []; leapTimer = 0.8; stuckWatch = 0; }
    } else stuckWatch = 0;
    draw();

    dangerEl.style.width = Math.round(p * 100) + "%";
    timeEl.textContent = fmt(DURATION - elapsed);
    statusEl.textContent = p >= HARD_AT ? "БЕСНА КОТКА! 😾" : "БЯГАЙ!";
    if (window.__music) window.__music.setIntensity(p);
    if (p >= HARD_AT && !hardAnnounced) { hardAnnounced = true; playRageSound(); }

    if (Math.hypot(cat.x - player.x, cat.y - player.y) < CAT_R + PLAYER_R - 12) {
      endRun(false);
      return;
    }
    if (elapsed >= DURATION) { endRun(true); return; }
    requestAnimationFrame(frame);
  }

  startBtn.addEventListener("click", () => {
    overlay.classList.add("hidden");
    reset();
    running = true;
    lastTs = performance.now();
    requestAnimationFrame(frame);
  });

  // prepare a clean canvas when the screen is shown
  window.__chasePrepare = () => { resize(); if (!running) { reset(); draw(); } };
})();
