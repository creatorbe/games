import {
  buildQuestions,
  buildChoices,
  evaluate,
  describeQuestion
} from "./generator.js";
import {
  encodeSettings,
  decodeSettings,
  DEFAULTS,
  ANSWER_MODES,
  ANSWER_FORMATS,
  TIMER_LIMITS
} from "./share.js";

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem("be-mathr." + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("be-mathr." + key, JSON.stringify(value));
    } catch {
      return;
    }
  }
};

const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");
const themeModes = ["system", "light", "dark"];

const state = {
  lang: store.get("lang", null) || (navigator.language || "id").slice(0, 2),
  sound: store.get("sound", true),
  theme: "system",
  texts: {},
  quiz: null,
  shared: null,
  audio: null,
  autoAdvance: null,
  installPrompt: null
};

const stars = {
  canvas: null,
  context: null,
  items: [],
  frame: 0,
  running: false,
  lastTime: 0
};

const elements = {
  setup: document.getElementById("screen-setup"),
  quiz: document.getElementById("screen-quiz"),
  result: document.getElementById("screen-result"),
  rangeStart: document.getElementById("range-start"),
  rangeEnd: document.getElementById("range-end"),
  shuffleAll: document.getElementById("shuffle-all"),
  timerLength: document.getElementById("timer-length"),
  summary: document.getElementById("summary"),
  start: document.getElementById("start-button"),
  progress: document.getElementById("progress-fill"),
  counter: document.getElementById("counter"),
  timer: document.getElementById("timer"),
  question: document.getElementById("question"),
  choiceArea: document.getElementById("choice-area"),
  essayArea: document.getElementById("essay-area"),
  typed: document.getElementById("typed"),
  feedback: document.getElementById("feedback"),
  feedbackIcon: document.getElementById("feedback-icon"),
  feedbackText: document.getElementById("feedback-text"),
  next: document.getElementById("next-button"),
  quit: document.getElementById("quit-button"),
  resultNote: document.getElementById("result-note"),
  resultStars: document.getElementById("result-stars"),
  score: document.getElementById("score"),
  accuracy: document.getElementById("accuracy"),
  resultTime: document.getElementById("result-time"),
  resultPlayer: document.getElementById("result-player"),
  playerName: document.getElementById("player-name"),
  review: document.getElementById("review"),
  again: document.getElementById("again-button"),
  settings: document.getElementById("settings-button"),
  shareButton: document.getElementById("share-button"),
  shareBox: document.getElementById("share-box"),
  shareStatus: document.getElementById("share-status"),
  shareUrl: document.getElementById("share-url"),
  shareBanner: document.getElementById("share-banner"),
  shareBannerTitle: document.getElementById("share-banner-title"),
  shareBannerDetail: document.getElementById("share-banner-detail"),
  shareBannerStart: document.getElementById("share-banner-start"),
  soundToggle: document.getElementById("sound-toggle"),
  soundIcon: document.getElementById("sound-icon"),
  installBox: document.getElementById("install-box"),
  installButton: document.getElementById("install-button"),
  themeButton: document.getElementById("theme-toggle-button"),
  confetti: document.getElementById("confetti")
};

function translate(key) {
  const path = key.split(".");
  let node = state.texts[state.lang];
  for (const part of path) {
    if (!node) {
      return key;
    }
    node = node[part];
  }
  return typeof node === "string" ? node : key;
}

function interpolate(text, values) {
  return text.replace(/\{(\w+)\}/g, (_, name) => (values && values[name] !== undefined ? values[name] : ""));
}

function applyLanguage() {
  document.documentElement.lang = state.lang;
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    const key = node.dataset.i18n;
    const value = translate(key);
    node.textContent = value.includes("{") ? interpolate(value, translationValues(key)) : value;
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
    node.setAttribute("aria-label", translate(node.dataset.i18nAria));
  });
  document.querySelectorAll("[data-i18n-title]").forEach((node) => {
    node.setAttribute("title", translate(node.dataset.i18nTitle));
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.setAttribute("placeholder", translate(node.dataset.i18nPlaceholder));
  });
  document.querySelectorAll("[data-lang]").forEach((node) => {
    node.setAttribute("aria-pressed", node.dataset.lang === state.lang ? "true" : "false");
  });
  syncThemeButton(state.theme);
  updateSummary();
  if (state.shared) {
    showShareBanner(state.shared);
  }
  if (state.quiz) {
    renderQuestion();
  }
}

function translationValues(key) {
  if (key === "setup.questionCount") {
    return { count: countQuestions() };
  }
  return {};
}

async function loadLanguage(lang) {
  if (!state.texts[lang]) {
    const response = await fetch("i18n/" + lang + ".json");
    state.texts[lang] = await response.json();
  }
  state.lang = lang;
  store.set("lang", lang);
  applyLanguage();
}

function readSettings() {
  const operators = [];
  const shufflePerOperator = {};
  document.querySelectorAll(".op-check").forEach((node) => {
    if (node.checked) {
      operators.push(node.value);
      shufflePerOperator[node.value] = false;
    }
  });
  document.querySelectorAll(".shuffle-check").forEach((node) => {
    shufflePerOperator[node.dataset.op] = node.checked;
  });
  const mode = document.querySelector('input[name="answer-mode"]:checked').value;
  const format = document.querySelector('input[name="answer-format"]:checked').value;
  const timer = document.querySelector('input[name="timer-mode"]:checked').value;
  const limit = Number(document.querySelector('input[name="timer-limit"]:checked').value);
  return {
    start: Number(elements.rangeStart.value) || 1,
    end: Number(elements.rangeEnd.value) || 10,
    operators,
    shufflePerOperator,
    shuffleOperators: elements.shuffleAll.checked,
    mode,
    format,
    timer,
    limit
  };
}

function countQuestions() {
  const settings = readSettings();
  const span = Math.max(0, settings.end - settings.start + 1);
  return span * settings.operators.length;
}

function updateSummary() {
  const count = countQuestions();
  const settings = readSettings();
  const empty = settings.operators.length === 0;
  elements.summary.textContent = interpolate(translate("setup.questionCount"), { count });
  elements.start.disabled = empty || count === 0;
  elements.start.style.opacity = empty || count === 0 ? "0.5" : "1";
}

function syncTimerLength() {
  const mode = document.querySelector('input[name="timer-mode"]:checked').value;
  elements.timerLength.hidden = mode !== "count";
}

function showScreen(name) {
  elements.setup.hidden = name !== "setup";
  elements.quiz.hidden = name !== "quiz";
  elements.result.hidden = name !== "result";
  window.scrollTo({ top: 0, behavior: "instant" });
}

function formatClock(seconds) {
  const safe = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(safe / 60);
  const rest = safe % 60;
  return minutes + ":" + String(rest).padStart(2, "0");
}

function stopClock() {
  const quiz = state.quiz;
  if (quiz && quiz.clock) {
    clearInterval(quiz.clock);
    quiz.clock = null;
  }
  if (state.autoAdvance) {
    clearTimeout(state.autoAdvance);
    state.autoAdvance = null;
  }
}

function startClock(settings) {
  const quiz = state.quiz;
  elements.timer.classList.remove("danger");
  if (settings.timer === "off") {
    elements.timer.hidden = true;
    elements.timer.textContent = "";
    return;
  }
  elements.timer.hidden = false;
  if (settings.timer === "count") {
    quiz.deadline = Date.now() + settings.limit * 1000;
    quiz.remaining = settings.limit;
    elements.timer.textContent = formatClock(settings.limit);
    quiz.clock = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((quiz.deadline - Date.now()) / 1000));
      quiz.remaining = remaining;
      elements.timer.textContent = formatClock(remaining);
      elements.timer.classList.toggle("danger", remaining <= 10);
      if (remaining <= 0) {
        finishQuiz({ timedOut: true });
      }
    }, 250);
    return;
  }
  quiz.startedAt = Date.now();
  quiz.elapsed = 0;
  elements.timer.textContent = "0s";
  quiz.clock = setInterval(() => {
    quiz.elapsed = Math.floor((Date.now() - quiz.startedAt) / 1000);
    elements.timer.textContent = quiz.elapsed + "s";
  }, 1000);
}

function startQuiz() {
  stopClock();
  store.set("name", elements.playerName.value.trim().slice(0, 24));
  const settings = readSettings();
  if (settings.operators.length === 0) {
    return;
  }
  const seed = readSeed();
  const questions = buildQuestions({
    start: settings.start,
    end: settings.end,
    operators: settings.operators,
    shufflePerOperator: settings.shufflePerOperator,
    shuffleOperators: settings.shuffleOperators,
    seed
  });
  state.quiz = {
    settings,
    seed,
    questions,
    index: 0,
    answers: [],
    correct: 0,
    startedAt: Date.now(),
    elapsed: 0,
    timedOut: false,
    typed: "",
    clock: null
  };
  store.set("lastSettings", {
    start: settings.start,
    end: settings.end,
    operators: settings.operators,
    mix: settings.shuffleOperators,
    mode: settings.mode,
    format: settings.format,
    timer: settings.timer,
    limit: settings.limit
  });
  elements.resultNote.hidden = true;
  elements.shareBox.hidden = true;
  showScreen("quiz");
  renderQuestion();
  startClock(settings);
}

function readSeed() {
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get("seed");
  if (fromUrl) {
    return Number(fromUrl) >>> 0 || 1;
  }
  return (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
}

function renderQuestion() {
  const quiz = state.quiz;
  const question = quiz.questions[quiz.index];
  elements.question.textContent = describeQuestion(question) + " = ?";
  elements.counter.textContent = quiz.index + 1 + " / " + quiz.questions.length;
  elements.progress.style.width = ((quiz.index + 1) / quiz.questions.length) * 100 + "%";
  elements.feedback.hidden = true;
  elements.feedback.className = "feedback";
  quiz.typed = "";
  elements.typed.textContent = "?";
  if (quiz.settings.format === "choice") {
    elements.choiceArea.hidden = false;
    elements.essayArea.hidden = true;
    const { options } = buildChoices(question, quiz.seed);
    elements.choiceArea.innerHTML = "";
    options.forEach((option) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "choice";
      button.textContent = String(option);
      button.addEventListener("click", () => submitAnswer(String(option), button));
      elements.choiceArea.appendChild(button);
    });
  } else {
    elements.choiceArea.hidden = true;
    elements.essayArea.hidden = false;
    elements.typed.textContent = "?";
  }
}

function submitAnswer(given, source) {
  const quiz = state.quiz;
  if (quiz.answers[quiz.index] !== undefined) {
    return;
  }
  const question = quiz.questions[quiz.index];
  const right = evaluate(question, given);
  quiz.answers[quiz.index] = { given, right };
  if (right) {
    quiz.correct++;
  }
  playTone(right ? "correct" : "wrong");
  if (right) {
    burstConfetti();
  }
  if (quiz.settings.format === "choice" && source) {
    source.classList.add(right ? "correct" : "wrong");
    if (!right) {
      const buttons = elements.choiceArea.querySelectorAll(".choice");
      buttons.forEach((button) => {
        if (Number(button.textContent) === question.answer) {
          button.classList.add("correct");
        }
      });
    }
  }
  if (quiz.settings.mode === "each") {
    showFeedback(right, question);
    return;
  }
  advance();
}

function showFeedback(right, question) {
  elements.feedback.hidden = false;
  elements.feedback.className = "feedback " + (right ? "good" : "bad");
  elements.feedbackIcon.textContent = right ? "🎉" : "💡";
  elements.feedbackText.textContent = right
    ? translate("quiz.correct")
    : interpolate(translate("quiz.wrong"), { answer: question.answer });
  state.autoAdvance = setTimeout(advance, 2200);
}

function advance() {
  const quiz = state.quiz;
  if (state.autoAdvance) {
    clearTimeout(state.autoAdvance);
    state.autoAdvance = null;
  }
  if (quiz.index + 1 >= quiz.questions.length) {
    finishQuiz();
    return;
  }
  quiz.index++;
  renderQuestion();
}

function finishQuiz(options) {
  const timedOut = Boolean(options && options.timedOut);
  const quiz = state.quiz;
  stopClock();
  quiz.elapsed = Math.floor((Date.now() - quiz.startedAt) / 1000);
  quiz.timedOut = timedOut;
  const total = quiz.questions.length;
  const correct = quiz.correct;
  const accuracy = total === 0 ? 0 : Math.round((correct / total) * 100);
  elements.score.textContent = correct + " / " + total;
  elements.accuracy.textContent = accuracy + "%";
  elements.resultTime.textContent = quiz.elapsed + "s";
  const playerName = elements.playerName.value.trim();
  elements.resultPlayer.hidden = playerName === "";
  elements.resultPlayer.textContent = playerName ? interpolate(translate("result.player"), { name: playerName }) : "";
  elements.resultNote.hidden = !timedOut;
  const starCount = accuracy >= 90 ? 3 : accuracy >= 60 ? 2 : accuracy >= 30 ? 1 : 0;
  elements.resultStars.textContent = "⭐".repeat(starCount) + "☆".repeat(3 - starCount);
  elements.review.innerHTML = "";
  quiz.questions.forEach((question, index) => {
    const answer = quiz.answers[index];
    const item = document.createElement("div");
    item.className = "review-item " + (answer && answer.right ? "ok" : "no");
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.textContent = answer && answer.right ? "✅" : "❌";
    const text = document.createElement("span");
    text.textContent = describeQuestion(question) + " = " + question.answer;
    const detail = document.createElement("span");
    detail.className = "detail";
    detail.textContent = answer && answer.right
      ? interpolate(translate("result.yourAnswer"), { value: answer.given })
      : interpolate(translate("result.given"), { value: answer ? answer.given : "-", answer: question.answer });
    item.append(mark, text, detail);
    elements.review.appendChild(item);
  });
  showScreen("result");
  playTone("finish");
}

function normalizeTimerMode(value) {
  if (value === true) {
    return "up";
  }
  if (value === false) {
    return "off";
  }
  if (["off", "count", "up"].includes(value)) {
    return value;
  }
  return DEFAULTS.timer;
}

function applySettings(settings) {
  elements.rangeStart.value = settings.start;
  elements.rangeEnd.value = settings.end;
  elements.shuffleAll.checked = Boolean(settings.mix);
  document.querySelectorAll(".op-check").forEach((node) => {
    node.checked = settings.operators.includes(node.value);
  });
  const mode = document.querySelector(`input[name="answer-mode"][value="${settings.mode}"]`);
  if (mode) {
    mode.checked = true;
  }
  const format = document.querySelector(`input[name="answer-format"][value="${settings.format}"]`);
  if (format) {
    format.checked = true;
  }
  const timer = document.querySelector(`input[name="timer-mode"][value="${settings.timer}"]`);
  if (timer) {
    timer.checked = true;
  }
  const limit = document.querySelector(`input[name="timer-limit"][value="${settings.limit}"]`);
  if (limit) {
    limit.checked = true;
  }
  syncTimerLength();
  elements.playerName.value = store.get("name", "") || "";
  updateSummary();
}

function applySharedSettings(shared) {
  const fields = shared.fields || {};
  if (fields.from) {
    elements.rangeStart.value = shared.start;
  }
  if (fields.to) {
    elements.rangeEnd.value = shared.end;
  }
  if (fields.ops) {
    document.querySelectorAll(".op-check").forEach((node) => {
      node.checked = shared.operators.includes(node.value);
    });
  }
  if (fields.mix) {
    elements.shuffleAll.checked = Boolean(shared.mix);
  }
  if (fields.mode) {
    const mode = document.querySelector(`input[name="answer-mode"][value="${shared.mode}"]`);
    if (mode) {
      mode.checked = true;
    }
  }
  if (fields.format) {
    const format = document.querySelector(`input[name="answer-format"][value="${shared.format}"]`);
    if (format) {
      format.checked = true;
    }
  }
  if (fields.timer) {
    const timer = document.querySelector(`input[name="timer-mode"][value="${shared.timer}"]`);
    if (timer) {
      timer.checked = true;
    }
  }
  if (fields.limit) {
    const limit = document.querySelector(`input[name="timer-limit"][value="${shared.limit}"]`);
    if (limit) {
      limit.checked = true;
    }
  }
  syncTimerLength();
  elements.playerName.value = store.get("name", "") || "";
  updateSummary();
}

function restoreSettings() {
  const last = store.get("lastSettings", null);
  if (!last) {
    syncTimerLength();
  elements.playerName.value = store.get("name", "") || "";
    updateSummary();
    return;
  }
  const operators = Array.isArray(last.operators) && last.operators.length > 0 ? last.operators : DEFAULTS.operators;
  applySettings({
    start: Number(last.start) || DEFAULTS.start,
    end: Number(last.end) || DEFAULTS.end,
    operators,
    mix: Boolean(last.mix),
    mode: ANSWER_MODES.includes(last.mode) ? last.mode : DEFAULTS.mode,
    format: ANSWER_FORMATS.includes(last.format) ? last.format : DEFAULTS.format,
    timer: normalizeTimerMode(last.timer),
    limit: TIMER_LIMITS.includes(Number(last.limit)) ? Number(last.limit) : DEFAULTS.limit
  });
}

function operatorLabels(operators) {
  const keys = {
    add: "setup.add",
    subtract: "setup.subtract",
    multiply: "setup.multiply",
    divide: "setup.divide"
  };
  return operators.map((operator) => translate(keys[operator])).join(" + ");
}

function timerLabel(settings) {
  if (settings.timer === "count") {
    const keys = {
      60: "setup.timerLimit1",
      120: "setup.timerLimit2",
      180: "setup.timerLimit3",
      300: "setup.timerLimit5"
    };
    return translate("setup.timerCount") + " " + translate(keys[settings.limit] || "setup.timerLimit2");
  }
  if (settings.timer === "up") {
    return translate("setup.timerUp");
  }
  return translate("setup.timerOff");
}

function showShareBanner(shared) {
  const title = shared.score
    ? interpolate(translate("share.bannerTitle"), { correct: shared.score.correct, total: shared.score.total })
    : translate("share.bannerTitleNoScore");
  elements.shareBannerTitle.textContent = title;
  const settings = readSettings();
  elements.shareBannerDetail.hidden = !shared.hasSettings;
  elements.shareBannerDetail.textContent = shared.hasSettings
    ? interpolate(translate("share.bannerSettings"), {
      from: settings.start,
      to: settings.end,
      operations: operatorLabels(settings.operators),
      timer: timerLabel(settings)
    })
    : "";
  elements.shareBanner.hidden = false;
}

function sharePayload() {
  const quiz = state.quiz;
  if (!quiz) {
    const settings = readSettings();
    return {
      settings: {
        start: settings.start,
        end: settings.end,
        operators: settings.operators,
        mix: settings.shuffleOperators,
        mode: settings.mode,
        format: settings.format,
        timer: settings.timer,
        limit: settings.limit
      },
      score: null
    };
  }
  return {
    settings: {
      start: quiz.settings.start,
      end: quiz.settings.end,
      operators: quiz.settings.operators,
      mix: quiz.settings.shuffleOperators,
      mode: quiz.settings.mode,
      format: quiz.settings.format,
      timer: quiz.settings.timer,
      limit: quiz.settings.limit
    },
    score: { correct: quiz.correct, total: quiz.questions.length }
  };
}

function buildShareUrl() {
  const payload = sharePayload();
  const base = window.location.origin + window.location.pathname;
  return base + encodeSettings(payload.settings, payload.score);
}

async function copyToClipboard(text) {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    return copyWithField(text);
  }
  return copyWithField(text);
}

function copyWithField(text) {
  try {
    const field = document.createElement("textarea");
    field.value = text;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.top = "0";
    field.style.opacity = "0";
    document.body.appendChild(field);
    field.select();
    const done = document.execCommand("copy");
    document.body.removeChild(field);
    return done;
  } catch {
    return false;
  }
}

async function handleShare() {
  const payload = sharePayload();
  const score = payload.score || { correct: 0, total: 0 };
  const url = buildShareUrl();
  const name = elements.playerName.value.trim();
  const text = name
    ? interpolate(translate("share.text"), { name, correct: score.correct, total: score.total })
    : interpolate(translate("share.textAnon"), { correct: score.correct, total: score.total });
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ title: translate("share.title"), text, url });
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        return;
      }
    }
  }
  const copied = await copyToClipboard(url);
  elements.shareStatus.textContent = copied ? translate("share.copied") : translate("share.manual");
  elements.shareUrl.value = url;
  elements.shareBox.hidden = false;
}

function readStoredTheme() {
  let raw = null;
  try {
    raw = localStorage.getItem("be-mathr.theme");
  } catch {
    raw = null;
  }
  if (raw) {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = String(raw).replace(/^"|"$/g, "");
    }
  }
  if (raw === "light" || raw === "dark" || raw === "system") {
    return raw;
  }
  return "system";
}

function resolveTheme(pref) {
  if (pref === "dark") {
    return "dark";
  }
  if (pref === "light") {
    return "light";
  }
  return themeMedia.matches ? "dark" : "light";
}

function themeLabel(pref) {
  const template = translate("theme.button");
  if (template === "theme.button") {
    return "Theme: " + pref;
  }
  return interpolate(template, { mode: translate("theme." + pref) });
}

function syncThemeButton(pref) {
  const button = elements.themeButton;
  if (!button) {
    return;
  }
  button.setAttribute("data-mode", pref);
  const label = themeLabel(pref);
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
}

function applyTheme(pref) {
  state.theme = pref;
  const resolved = resolveTheme(pref);
  document.documentElement.setAttribute("data-theme", resolved);
  syncThemeButton(pref);
  store.set("theme", pref);
  syncStars(resolved === "dark");
}

function initStars() {
  const canvas = document.getElementById("stars");
  if (!canvas) {
    return;
  }
  stars.canvas = canvas;
  stars.context = canvas.getContext("2d");
  resizeStars();
  window.addEventListener("resize", resizeStars);
}

function resizeStars() {
  if (!stars.context) {
    return;
  }
  const ratio = window.devicePixelRatio || 1;
  stars.canvas.width = Math.max(1, Math.floor(window.innerWidth * ratio));
  stars.canvas.height = Math.max(1, Math.floor(window.innerHeight * ratio));
  stars.context.setTransform(ratio, 0, 0, ratio, 0, 0);
  buildStars();
  if (stars.running || document.documentElement.getAttribute("data-theme") === "dark") {
    drawStars(stars.lastTime);
  }
}

function buildStars() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const count = Math.max(45, Math.min(150, Math.round((width * height) / 7000)));
  const items = [];
  for (let index = 0; index < count; index++) {
    items.push({
      x: Math.random() * width,
      y: Math.random() * height,
      radius: Math.random() * 1.2 + 0.4,
      base: Math.random() * 0.45 + 0.4,
      speed: Math.random() * 1.3 + 0.35,
      phase: Math.random() * Math.PI * 2
    });
  }
  stars.items = items;
}

function drawStars(time) {
  const context = stars.context;
  if (!context) {
    return;
  }
  stars.lastTime = time;
  context.clearRect(0, 0, window.innerWidth, window.innerHeight);
  stars.items.forEach((item) => {
    const pulse = 0.5 + 0.5 * Math.sin((time / 1000) * item.speed + item.phase);
    const alpha = item.base * (0.45 + 0.55 * pulse);
    context.beginPath();
    context.fillStyle = "rgba(255, 255, 255, " + alpha.toFixed(3) + ")";
    context.arc(item.x, item.y, item.radius, 0, Math.PI * 2);
    context.fill();
  });
}

function loopStars(time) {
  drawStars(time);
  if (stars.running) {
    stars.frame = requestAnimationFrame(loopStars);
  }
}

function syncStars(active) {
  if (!stars.context) {
    return;
  }
  if (!active) {
    stars.running = false;
    if (stars.frame) {
      cancelAnimationFrame(stars.frame);
      stars.frame = 0;
    }
    stars.context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    return;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    stars.running = false;
    if (stars.frame) {
      cancelAnimationFrame(stars.frame);
      stars.frame = 0;
    }
    drawStars(0);
    return;
  }
  if (!stars.running) {
    stars.running = true;
    stars.frame = requestAnimationFrame(loopStars);
  }
}

function playTone(kind) {
  if (!state.sound) {
    return;
  }
  try {
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) {
      return;
    }
    if (!state.audio) {
      state.audio = new AudioContext();
    }
    const context = state.audio;
    if (context.state === "suspended") {
      context.resume();
    }
    const now = context.currentTime;
    const notes = kind === "correct" ? [660, 880, 1046] : kind === "finish" ? [523, 659, 784, 1046] : kind === "wrong" ? [320, 240] : [880];
    notes.forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = kind === "wrong" ? "sine" : "triangle";
      oscillator.frequency.value = frequency;
      const start = now + index * 0.11;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(kind === "wrong" ? 0.08 : 0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.25);
    });
  } catch {
    return;
  }
}

function burstConfetti() {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    return;
  }
  const canvas = elements.confetti;
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  const ratio = window.devicePixelRatio || 1;
  canvas.width = window.innerWidth * ratio;
  canvas.height = window.innerHeight * ratio;
  context.setTransform(ratio, 0, 0, ratio, 0, 0);
  const colors = ["#ff7a59", "#ffc94d", "#43c59e", "#8b6cf0", "#ef476f"];
  const pieces = [];
  for (let index = 0; index < 70; index++) {
    pieces.push({
      x: window.innerWidth / 2 + (Math.random() - 0.5) * 160,
      y: window.innerHeight / 3,
      vx: (Math.random() - 0.5) * 9,
      vy: Math.random() * -9 - 3,
      size: Math.random() * 8 + 5,
      color: colors[Math.floor(Math.random() * colors.length)],
      spin: (Math.random() - 0.5) * 0.4,
      angle: Math.random() * Math.PI
    });
  }
  let frame = 0;
  const draw = () => {
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    pieces.forEach((piece) => {
      piece.x += piece.vx;
      piece.y += piece.vy;
      piece.vy += 0.32;
      piece.angle += piece.spin;
      context.save();
      context.translate(piece.x, piece.y);
      context.rotate(piece.angle);
      context.fillStyle = piece.color;
      context.fillRect(-piece.size / 2, -piece.size / 2, piece.size, piece.size);
      context.restore();
    });
    frame++;
    if (frame < 90) {
      requestAnimationFrame(draw);
      return;
    }
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
  };
  requestAnimationFrame(draw);
}

function handleKey(key) {
  const quiz = state.quiz;
  if (!quiz || quiz.settings.format !== "essay") {
    return;
  }
  if (key === "delete") {
    quiz.typed = quiz.typed.slice(0, -1);
  } else if (key === "ok") {
    if (quiz.typed === "") {
      return;
    }
    submitAnswer(quiz.typed, null);
    return;
  } else {
    if (quiz.typed.length >= 6) {
      return;
    }
    if (quiz.typed === "0") {
      return;
    }
    quiz.typed += key;
  }
  elements.typed.textContent = quiz.typed === "" ? "?" : quiz.typed;
}

function bind() {
  elements.start.addEventListener("click", startQuiz);
  elements.next.addEventListener("click", advance);
  elements.again.addEventListener("click", startQuiz);
  elements.settings.addEventListener("click", () => showScreen("setup"));
  elements.shareButton.addEventListener("click", handleShare);
  elements.shareBannerStart.addEventListener("click", startQuiz);
  elements.quit.addEventListener("click", () => {
    stopClock();
    state.quiz = null;
    showScreen("setup");
  });
  elements.soundToggle.addEventListener("click", () => {
    state.sound = !state.sound;
    store.set("sound", state.sound);
    elements.soundToggle.setAttribute("aria-pressed", state.sound ? "true" : "false");
    elements.soundIcon.textContent = state.sound ? "🔊" : "🔇";
    if (state.sound) {
      playTone("click");
    }
  });
  elements.soundToggle.setAttribute("aria-pressed", state.sound ? "true" : "false");
  elements.soundIcon.textContent = state.sound ? "🔊" : "🔇";
  document.querySelectorAll("[data-lang]").forEach((node) => {
    node.addEventListener("click", () => loadLanguage(node.dataset.lang));
  });
  if (elements.themeButton) {
    elements.themeButton.addEventListener("click", () => {
      const next = themeModes[(themeModes.indexOf(state.theme) + 1) % themeModes.length];
      applyTheme(next);
    });
  }
  document.querySelectorAll(".keypad button").forEach((node) => {
    node.addEventListener("click", () => handleKey(node.dataset.key));
  });
  document.querySelectorAll(".op-check, .shuffle-check, #range-start, #range-end, #shuffle-all").forEach((node) => {
    node.addEventListener("change", updateSummary);
  });
  document.querySelectorAll('input[name="answer-mode"], input[name="answer-format"], input[name="timer-limit"]').forEach((node) => {
    node.addEventListener("change", updateSummary);
  });
  document.querySelectorAll('input[name="timer-mode"]').forEach((node) => {
    node.addEventListener("change", () => {
      syncTimerLength();
  elements.playerName.value = store.get("name", "") || "";
      updateSummary();
    });
  });
  window.addEventListener("keydown", (event) => {
    if (state.quiz && state.quiz.settings.format === "essay" && !state.quiz.answers[state.quiz.index]) {
      if (/^[0-9]$/.test(event.key)) {
        handleKey(event.key);
        return;
      }
      if (event.key === "Backspace") {
        handleKey("delete");
        return;
      }
      if (event.key === "Enter") {
        handleKey("ok");
      }
    }
  });
  if (typeof themeMedia.addEventListener === "function") {
    themeMedia.addEventListener("change", () => {
      if (state.theme === "system") {
        applyTheme("system");
      }
    });
  }
}

function setupInstall() {
  const box = elements.installBox;
  const button = elements.installButton;
  if (!box || !button) {
    return;
  }
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    state.installPrompt = event;
    box.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    state.installPrompt = null;
    box.hidden = true;
  });
  button.addEventListener("click", async () => {
    const promptEvent = state.installPrompt;
    if (!promptEvent) {
      return;
    }
    state.installPrompt = null;
    box.hidden = true;
    try {
      await promptEvent.prompt();
      await promptEvent.userChoice;
    } catch (error) {
      console.warn("Dialog install tidak selesai:", error);
      return;
    }
  });
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }
  if (location.protocol !== "http:" && location.protocol !== "https:") {
    return;
  }
  const scriptUrl = new URL("../sw.js", import.meta.url).href;
  navigator.serviceWorker.register(scriptUrl).catch((error) => {
    console.warn("Service worker gagal didaftarkan:", error);
  });
}

async function boot() {
  state.theme = readStoredTheme();
  bind();
  setupInstall();
  registerServiceWorker();
  initStars();
  applyTheme(state.theme);
  restoreSettings();
  const shared = decodeSettings(window.location.search);
  if (shared.applied) {
    applySharedSettings(shared);
    state.shared = shared;
  }
  syncTimerLength();
  elements.playerName.value = store.get("name", "") || "";
  const available = ["en", "id"];
  const requested = new URLSearchParams(window.location.search).get("lang");
  if (available.includes(requested)) {
    state.lang = requested;
  }
  if (!available.includes(state.lang)) {
    state.lang = "id";
  }
  await loadLanguage(state.lang);
}

boot();
