/* =========================================================
   Stoyan's Quest — main logic
   Correct quiz answers and the password are stored ONLY as
   salted SHA-256 hashes. Plain text never ships to the page.
   ========================================================= */
"use strict";

const SALT = "stoyan-quest-2026";
const QUIZ_LOCK_MS = 5 * 60 * 1000;      // 5 minutes
const LOCK_KEY = "sq_quiz_lock_until";

/* ---------- tiny helpers ---------- */
const $ = (sel) => document.querySelector(sel);

async function sha256(text) {
  const data = new TextEncoder().encode(text);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const normalize = (s) => s.trim().replace(/\s+/g, " ").toLowerCase();
const H = (s) => sha256(SALT + normalize(s));

/* ---------- screen router ---------- */
const screens = ["hello", "quiz", "chase", "pushups", "video", "final"];
function goTo(name) {
  screens.forEach((s) => $("#screen-" + s).classList.toggle("active", s === name));
  window.scrollTo(0, 0);
  if (name === "chase" && typeof window.__chasePrepare === "function") window.__chasePrepare();
  if (name === "video") {
    // reload the embed fresh on every visit so autoplay fires right now, not in the background
    const f = $("#reel-frame");
    if (f) f.src = f.dataset.base.replace(/&amp;/g, "&");
  }
  if (window.__music && window.__music.started) window.__music.setMode(name === "chase" ? "tense" : "party");
}

/* ---------- confetti dots background ---------- */
(function confetti() {
  const layer = $("#confetti-layer");
  const colors = ["#ff6b6b", "#ffa94d", "#2ec4b6", "#845ef7", "#ffd43b"];
  for (let i = 0; i < 28; i++) {
    const d = document.createElement("div");
    d.className = "confetti-dot";
    const size = 6 + Math.random() * 12;
    d.style.width = d.style.height = size + "px";
    d.style.left = Math.random() * 100 + "vw";
    d.style.background = colors[i % colors.length];
    d.style.animationDuration = 9 + Math.random() * 14 + "s";
    d.style.animationDelay = -Math.random() * 20 + "s";
    layer.appendChild(d);
  }
})();

/* =========================================================
   CHALLENGE 1 — QUIZ
   ========================================================= */
const QUIZ = [
  { q: "С кой AI агент Росен си помогна за уникалния дизайн на този сайт?", opts: ["Claude Code", "ChatGPT", "Kimi", "Gemini", "BgGpt", "Росен не ползва такива неща"], a: "d3429fda3cff3bc5ab4470c2917d66384402dda7c18bcff4381002e010eac65f" },
  { q: "Кое от следните неща би изял доброволно Венци?", opts: ["Домат", "Патладжан", "Пица Маринара", "Пица Пеперони", "Пица Вегетариана"], a: "58077a5565c82160b0c113e9c42d7eb1772f2482b876c8bd41a2e35183d310e3" },
  { q: "Как се превежда буквално на български любимият анимационен герой на Ивончето?", opts: ["Шев", "Шеф", "Кръпката", "Тръпката", "Синеок от третия вид"], a: "c14d30833f44631505c70a4e994d6e65b4cb29031184289e0508b858394a4df4" },
  { q: "Каква паралелка е завършила вуйна ти?", opts: ["Физкултура", "Култура", "Биология", "Математика", "Физика", "Химия"], a: "8412323efbd5c782193e34beb7f93414d04788a3fa1b4c9a54726efabed75a2b" },
  { q: "Какво от следните гурмета не е ял вуйчо ти?", opts: ["Червей", "Котешка храна", "Болт", "Жабешки бутчета", "Гайка"], a: "e4534377fbc5d125a7a004269dfb7566ea981fcc6590ab042f9c00f6bd9043a8" },
  { q: "Какъв цвят коса се боядисала майка ти като млада преди сегашния?", opts: ["Русо", "Кестеняво", "Патладжанено", "Червен", "Сив"], a: "2517d8221f9ee41ae67d438ee98346a1b29d268446315e93955639f0f83e30ff" },
  { q: "Първата кола на Дечо?", opts: ["Лада", "Жигула", "Москвич", "Волга", "Пежо", "Донгфенг", "Варгбург"], a: "aadf96dc5b937622c7aefd59769afa4b36627d3b2da98dcb0754d8ca4ec7c96a" },
  { q: "В коя от следните дисциплини можеш да победиш баба ти?", opts: ["Ядрена физика", "Канадска борба", "Готвене", "Философия", "Нищо от горе-споменатите"], a: "0298a22b5debedc4bdf64be09bd900bc18a244bd278afa48bc188f0167835287" },
  { q: "Как Онуфрий чупи кучешкия си зъб?", opts: ["Бие се със сестра си", "При опит за бягство от къпане", "Удря се в крака на масата при zoomie", "Захапва консерва в опит да я отвори", "Зъбът му си е здрав"], a: "b89655d192685e708ffe1fd85d87f52f1692e8028cb4a50124868acef3907921" },
  { q: "На какво расте основно котката Лина?", opts: ["Дължина", "Ширина", "Мозък", "Добра карма", "Финанси"], a: "98e36eacf7b4baa9b8cc91b59557f3cb54e8bee17f875820ae49f7b65a63b2c4" },
  { q: "В колко часа кака ти става за училище в продължение на години?", opts: ["05:40", "05:00", "05:55", "06:00", "04:55"], a: "45ef39846a220c0daf3a40d9f03a0bcb444256633445bc6945136a4e1c1c2f13" },
];

const quizState = {
  idx: 0,
  picked: null,          // hash of the picked option
  answers: [],           // hashes picked, in order
  locked: false,
};

function renderProgress() {
  const bar = $("#quiz-progress");
  bar.innerHTML = "";
  QUIZ.forEach((_, i) => {
    const d = document.createElement("div");
    d.className = "quiz-dot" + (i < quizState.idx ? " done" : i === quizState.idx ? " current" : "");
    bar.appendChild(d);
  });
}

function renderQuestion() {
  quizState.picked = null;
  $("#quiz-next").disabled = true;
  const item = QUIZ[quizState.idx];
  $("#quiz-question").textContent = `${quizState.idx + 1}. ${item.q}`;
  const box = $("#quiz-options");
  box.innerHTML = "";
  item.opts.forEach((opt) => {
    const b = document.createElement("button");
    b.className = "quiz-option";
    b.type = "button";
    b.textContent = opt;
    b.addEventListener("click", async () => {
      [...box.children].forEach((c) => c.classList.remove("selected"));
      b.classList.add("selected");
      quizState.picked = await H(opt);
      $("#quiz-next").disabled = false;
    });
    box.appendChild(b);
  });
  renderProgress();
}

function startQuiz() {
  quizState.idx = 0;
  quizState.answers = [];
  quizState.locked = false;
  $("#quiz-body").classList.remove("hidden");
  $("#quiz-result").classList.add("hidden");
  $("#quiz-lockout").classList.add("hidden");
  $("#quiz-subtitle").classList.remove("hidden");
  renderQuestion();
}

async function submitQuiz() {
  quizState.answers.push(quizState.picked);
  if (quizState.idx < QUIZ.length - 1) {
    quizState.idx++;
    renderQuestion();
    return;
  }
  // all answered — check, but never reveal which ones
  let wrong = 0;
  for (let i = 0; i < QUIZ.length; i++) {
    if (quizState.answers[i] !== QUIZ[i].a) wrong++;
  }
  $("#quiz-body").classList.add("hidden");
  $("#quiz-result").classList.remove("hidden");
  const txt = $("#quiz-result-text");
  if (wrong === 0) {
    txt.className = "quiz-result-text ok";
    txt.textContent = "Поздравления, Нуф е гладен и те очаква";
    $("#quiz-subtitle").classList.add("hidden");
    $("#quiz-retry").classList.add("hidden");
    $("#quiz-continue").classList.remove("hidden");
  } else {
    txt.className = "quiz-result-text bad";
    txt.textContent = `Сбърка ${wrong} — но няма да ти кажем кои. 😈`;
    $("#quiz-continue").classList.add("hidden");
    $("#quiz-retry").classList.remove("hidden");
    lockQuiz();
  }
}

let lockInterval = null;
function lockQuiz() {
  const until = Date.now() + QUIZ_LOCK_MS;
  try { localStorage.setItem(LOCK_KEY, String(until)); } catch (_) {}
  quizState.locked = true;
  $("#quiz-retry").classList.add("hidden");
  $("#quiz-lockout").classList.remove("hidden");
  tickLock();
  lockInterval = setInterval(tickLock, 500);
}
function tickLock() {
  let until = 0;
  try { until = parseInt(localStorage.getItem(LOCK_KEY) || "0", 10); } catch (_) {}
  const left = until - Date.now();
  if (left <= 0) {
    clearInterval(lockInterval);
    quizState.locked = false;
    try { localStorage.removeItem(LOCK_KEY); } catch (_) {}
    $("#quiz-lockout").classList.add("hidden");
    $("#quiz-result").classList.add("hidden");
    startQuiz();
    return;
  }
  const m = Math.floor(left / 60000);
  const s = Math.floor((left % 60000) / 1000);
  $("#lockout-timer").textContent = `${m}:${String(s).padStart(2, "0")}`;
}

$("#quiz-next").addEventListener("click", submitQuiz);
$("#quiz-continue").addEventListener("click", () => goTo("chase"));
$("#quiz-retry").addEventListener("click", () => { if (!quizState.locked) startQuiz(); });

/* =========================================================
   CHALLENGE 3 — PUSH-UPS + PASSWORD
   ========================================================= */
const PASSWORD_HASH = "f84e04ec19e35dcaa5a44a69c28afeb07a0b9c2188a82709af45624cf6b3fbb5";
const MAX_GUESSES = 5;
const GUESS_COOLDOWN_S = 60;

let pushups = 0;
let wrongGuesses = 0;
let cooldownLeft = 0;

function renderPushups() {
  $("#pushup-num").textContent = pushups;
  $("#password-area").classList.toggle("hidden", pushups < 20);
  if (pushups >= 20) $("#password-input").focus();
}

$("#pushup-add").addEventListener("click", () => {
  if (pushups < 20) { pushups++; renderPushups(); }
});
$("#pushup-reset").addEventListener("click", () => { pushups = 0; renderPushups(); });

function startGuessCooldown() {
  cooldownLeft = GUESS_COOLDOWN_S;
  $("#password-cooldown").classList.remove("hidden");
  $("#password-submit").disabled = true;
  const t = setInterval(() => {
    cooldownLeft--;
    $("#password-cooldown-timer").textContent = cooldownLeft;
    if (cooldownLeft <= 0) {
      clearInterval(t);
      wrongGuesses = 0;
      $("#password-cooldown").classList.add("hidden");
      $("#password-submit").disabled = false;
    }
  }, 1000);
}

$("#password-submit").addEventListener("click", async () => {
  const input = $("#password-input");
  const msg = $("#password-msg");
  const guess = await H(input.value);
  if (guess === PASSWORD_HASH) {
    try { localStorage.setItem("sq_final_unlocked", "1"); } catch (_) {}
    msg.className = "password-msg ok";
    msg.textContent = "Вярно! Наградата е твоя…";
    setTimeout(() => goTo("video"), 1200);
  } else {
    wrongGuesses++;
    input.classList.remove("shake");
    void input.offsetWidth; // restart animation
    input.classList.add("shake");
    msg.className = "password-msg bad";
    if (wrongGuesses >= MAX_GUESSES) {
      msg.textContent = "Твърде много грешни опити. Блокирано за минута.";
      startGuessCooldown();
    } else {
      msg.textContent = `Грешна парола. Остават ${MAX_GUESSES - wrongGuesses} опита.`;
    }
  }
});
$("#password-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter") $("#password-submit").click();
});
$("#btn-to-prize").addEventListener("click", () => goTo("final"));

/* =========================================================
   WIRING
   ========================================================= */
$("#btn-start").addEventListener("click", () => {
  // resume a lockout if one is still running
  let until = 0;
  try { until = parseInt(localStorage.getItem(LOCK_KEY) || "0", 10); } catch (_) {}
  goTo("quiz");
  if (until > Date.now()) {
    $("#quiz-body").classList.add("hidden");
    $("#quiz-result").classList.add("hidden");
    $("#quiz-lockout").classList.remove("hidden");
    tickLock();
    lockInterval = setInterval(tickLock, 500);
  } else {
    startQuiz();
  }
});

/* =========================================================
   MUSIC — party everywhere, tense during the chase.
   Starts on the first user interaction (autoplay policy).
   ========================================================= */
document.addEventListener("pointerdown", function startMusicOnce() {
  window.__music.init();
  const chaseActive = $("#screen-chase").classList.contains("active");
  window.__music.setMode(chaseActive ? "tense" : "party");
  document.removeEventListener("pointerdown", startMusicOnce);
});

(function muteButton() {
  const btn = document.createElement("button");
  btn.textContent = "🔊";
  btn.title = "Музика вкл./изкл.";
  btn.style.cssText =
    "position:fixed;top:12px;right:12px;z-index:9999;font-size:18px;" +
    "width:42px;height:42px;border-radius:50%;border:2px solid #fff;cursor:pointer;" +
    "background:rgba(255,255,255,0.85);box-shadow:0 4px 12px rgba(0,0,0,0.15);";
  btn.addEventListener("click", () => {
    const muted = window.__music.toggleMute();
    btn.textContent = muted ? "🔇" : "🔊";
  });
  document.body.appendChild(btn);
})();

// expose hook for the chase game to advance
window.__quest = { goTo };

// if the prize was already unlocked (e.g. after viewing a PDF and the mobile
// browser reloaded this tab), return straight to both prize buttons
try {
  if (localStorage.getItem("sq_final_unlocked") === "1") goTo("final");
} catch (_) {}
