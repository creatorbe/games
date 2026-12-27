import {
  buildQuestions,
  buildChoices,
  evaluate,
  describeQuestion,
  OPERATORS
} from "./generator.js";

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem("math-kids." + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("math-kids." + key, JSON.stringify(value));
    } catch {
      return;
    }
  }
};

const state = {
  lang: store.get("lang", null) || (navigator.language || "id").slice(0, 2),
  sound: store.get("sound", true),
  texts: {},
  quiz: null,
  audio: null,
  autoAdvance: null
};

const elements = {
  setup: document.getElementById("screen-setup"),
  quiz: document.getElementById("screen-quiz"),
  result: document.getElementById("screen-result"),
  rangeStart: document.getElementById("range-start"),
  rangeEnd: document.getElementById("range-end"),
  shuffleAll: document.getElementById("shuffle-all"),
  timerOn: document.getElementById("timer-on"),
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
  stars: document.getElementById("stars"),
  score: document.getElementById("score"),
  accuracy: document.getElementById("accuracy"),
  resultTime: document.getElementById("result-time"),
  review: document.getElementById("review"),
  again: document.getElementById("again-button"),
  settings: document.getElementById("settings-button"),
  soundToggle: document.getElementById("sound-toggle"),
  soundIcon: document.getElementById("sound-icon"),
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
  document.querySelectorAll("[data-lang]").forEach((node) => {
    node.setAttribute("aria-pressed", node.dataset.lang === state.lang ? "true" : "false");
  });
  updateSummary();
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
  return {
    start: Number(elements.rangeStart.value) || 1,
    end: Number(elements.rangeEnd.value) || 10,
    operators,
    shufflePerOperator,
    shuffleOperators: elements.shuffleAll.checked,
    mode,
    format,
    timer: elements.timerOn.checked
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

function showScreen(name) {
  elements.setup.hidden = name !== "setup";
  elements.quiz.hidden = name !== "quiz";
  elements.result.hidden = name !== "result";
  window.scrollTo({ top: 0, behavior: "instant" });
}

function startQuiz() {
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
    typed: ""
  };
  store.set("lastSettings", {
    start: settings.start,
    end: settings.end,
    operators: settings.operators,
    mode: settings.mode,
    format: settings.format,
    timer: settings.timer
  });
  showScreen("quiz");
  renderQuestion();
  if (settings.timer) {
    elements.timer.hidden = false;
    state.quiz.clock = setInterval(() => {
      state.quiz.elapsed = Math.floor((Date.now() - state.quiz.startedAt) / 1000);
      elements.timer.textContent = state.quiz.elapsed + "s";
    }, 1000);
  } else {
    elements.timer.hidden = true;
  }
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

function finishQuiz() {
  const quiz = state.quiz;
  if (quiz.clock) {
    clearInterval(quiz.clock);
  }
  quiz.elapsed = Math.floor((Date.now() - quiz.startedAt) / 1000);
  const total = quiz.questions.length;
  const correct = quiz.correct;
  const accuracy = total === 0 ? 0 : Math.round((correct / total) * 100);
  elements.score.textContent = correct + " / " + total;
  elements.accuracy.textContent = accuracy + "%";
  elements.resultTime.textContent = quiz.elapsed + "s";
  const stars = accuracy >= 90 ? 3 : accuracy >= 60 ? 2 : accuracy >= 30 ? 1 : 0;
  elements.stars.textContent = "⭐".repeat(stars) + "☆".repeat(3 - stars);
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

function restoreSettings() {
  const last = store.get("lastSettings", null);
  if (!last) {
    updateSummary();
    return;
  }
  elements.rangeStart.value = last.start;
  elements.rangeEnd.value = last.end;
  elements.timerOn.checked = last.timer !== false;
  document.querySelectorAll(".op-check").forEach((node) => {
    node.checked = last.operators.includes(node.value);
  });
  document.querySelector(`input[name="answer-mode"][value="${last.mode}"]`).checked = true;
  document.querySelector(`input[name="answer-format"][value="${last.format}"]`).checked = true;
  updateSummary();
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
  elements.quit.addEventListener("click", () => {
    if (state.quiz && state.quiz.clock) {
      clearInterval(state.quiz.clock);
    }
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
  document.querySelectorAll(".keypad button").forEach((node) => {
    node.addEventListener("click", () => handleKey(node.dataset.key));
  });
  document.querySelectorAll(".op-check, .shuffle-check, #range-start, #range-end, #shuffle-all, #timer-on").forEach((node) => {
    node.addEventListener("change", updateSummary);
  });
  document.querySelectorAll('input[name="answer-mode"], input[name="answer-format"]').forEach((node) => {
    node.addEventListener("change", updateSummary);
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
}

async function boot() {
  bind();
  restoreSettings();
  const available = ["en", "id"];
  if (!available.includes(state.lang)) {
    state.lang = "id";
  }
  await loadLanguage(state.lang);
}

boot();
