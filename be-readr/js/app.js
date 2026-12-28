import { pickMaterials, availableCount, hashSeed } from "./data.js";
import { tokenize, createMatcher, percentOf } from "./reader.js";
import { encodeSettings, decodeSettings, DEFAULTS, shareText } from "./share.js";

const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem("be-readr." + key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("be-readr." + key, JSON.stringify(value));
    } catch {
      return;
    }
  }
};

const themeMedia = window.matchMedia("(prefers-color-scheme: dark)");

const state = {
  lang: normalizeLang(store.get("lang", null) || (navigator.language || "id").slice(0, 2)),
  theme: "system",
  texts: {},
  session: [],
  results: [],
  index: 0,
  matcher: null,
  committed: "",
  interim: "",
  listening: false,
  recognition: null,
  keepListening: false,
  seed: "",
  installPrompt: null
};

const elements = {
  setup: document.getElementById("screen-setup"),
  read: document.getElementById("screen-read"),
  result: document.getElementById("screen-result"),
  playerName: document.getElementById("player-name"),
  count: document.getElementById("item-count"),
  countHint: document.getElementById("count-hint"),
  tierRadios: document.querySelectorAll('input[name="tier"]'),
  sourceRadios: document.querySelectorAll('input[name="source"]'),
  shuffle: document.getElementById("shuffle"),
  start: document.getElementById("start-button"),
  summary: document.getElementById("summary"),
  shareBanner: document.getElementById("share-banner"),
  shareBannerTitle: document.getElementById("share-banner-title"),
  shareBannerDetail: document.getElementById("share-banner-detail"),
  shareBannerStart: document.getElementById("share-banner-start"),
  readTopic: document.getElementById("read-topic"),
  readKind: document.getElementById("read-kind"),
  readSource: document.getElementById("read-source"),
  readText: document.getElementById("read-text"),
  readCounter: document.getElementById("read-counter"),
  progressFill: document.getElementById("progress-fill"),
  micButton: document.getElementById("mic-button"),
  micStatus: document.getElementById("mic-status"),
  liveScore: document.getElementById("live-score"),
  stopButton: document.getElementById("stop-button"),
  itemResult: document.getElementById("item-result"),
  itemResultScore: document.getElementById("item-result-score"),
  itemResultNote: document.getElementById("item-result-note"),
  nextButton: document.getElementById("next-button"),
  resultPlayer: document.getElementById("result-player"),
  resultScore: document.getElementById("result-score"),
  resultWords: document.getElementById("result-words"),
  resultStars: document.getElementById("result-stars"),
  review: document.getElementById("review"),
  shareButton: document.getElementById("share-button"),
  shareBox: document.getElementById("share-box"),
  shareStatus: document.getElementById("share-status"),
  shareUrl: document.getElementById("share-url"),
  againButton: document.getElementById("again-button"),
  settingsButton: document.getElementById("settings-button"),
  quitButton: document.getElementById("quit-button"),
  installBox: document.getElementById("install-box"),
  installButton: document.getElementById("install-button")
};

function normalizeLang(value) {
  const code = String(value || "").slice(0, 2).toLowerCase();
  return code === "en" ? "en" : "id";
}

function translate(key) {
  const parts = String(key).split(".");
  let node = state.texts;
  for (const part of parts) {
    if (!node || typeof node !== "object") {
      return key;
    }
    node = node[part];
  }
  if (typeof node === "string") {
    return node;
  }
  return key;
}

function interpolate(text, values) {
  return String(text).replace(/\{(\w+)\}/g, (match, name) => {
    return Object.prototype.hasOwnProperty.call(values, name) ? values[name] : match;
  });
}

function applyLanguage() {
  document.documentElement.setAttribute("lang", state.lang);
  document.querySelectorAll("[data-i18n]").forEach((node) => {
    node.textContent = translate(node.getAttribute("data-i18n"));
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((node) => {
    node.setAttribute("placeholder", translate(node.getAttribute("data-i18n-placeholder")));
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((node) => {
    node.setAttribute("aria-label", translate(node.getAttribute("data-i18n-aria")));
  });
  document.querySelectorAll("[data-i18n-title]").forEach((node) => {
    node.setAttribute("title", translate(node.getAttribute("data-i18n-title")));
  });
  document.querySelectorAll(".lang-toggle button").forEach((node) => {
    node.setAttribute("aria-pressed", node.dataset.lang === state.lang ? "true" : "false");
  });
  updateSummary();
}

async function loadLanguage(lang) {
  const code = normalizeLang(lang);
  let texts = null;
  try {
    const response = await fetch("i18n/" + code + ".json");
    if (!response.ok) {
      throw new Error("status " + response.status);
    }
    texts = await response.json();
  } catch {
    texts = null;
  }
  if (!texts) {
    state.lang = "id";
    try {
      const response = await fetch("i18n/id.json");
      texts = await response.json();
    } catch {
      texts = null;
    }
  }
  state.texts = texts || {};
  state.lang = code;
  store.set("lang", state.lang);
  applyLanguage();
}

function showScreen(name) {
  elements.setup.hidden = name !== "setup";
  elements.read.hidden = name !== "read";
  elements.result.hidden = name !== "result";
}

function readSettings() {
  const tierNode = document.querySelector('input[name="tier"]:checked');
  const sourceNode = document.querySelector('input[name="source"]:checked');
  const limit = availableCount(
    tierNode ? tierNode.value : DEFAULTS.tier,
    sourceNode ? sourceNode.value : DEFAULTS.source
  );
  const count = Math.max(1, Math.min(limit, Number(elements.count.value) || DEFAULTS.count));
  return {
    count,
    tier: tierNode ? tierNode.value : DEFAULTS.tier,
    source: sourceNode ? sourceNode.value : DEFAULTS.source,
    shuffle: elements.shuffle.checked,
    seed: state.seed
  };
}

function updateSummary() {
  const settings = readSettings();
  const available = availableCount(settings.tier, settings.source);
  const limit = Math.max(1, Math.min(20, available));
  const count = Math.min(settings.count, limit);
  if (count !== settings.count) {
    elements.count.value = count;
  }
  elements.count.max = String(limit);
  elements.summary.textContent = interpolate(translate("setup.summary"), {
    count,
    tier: translate("setup." + settings.tier),
    source: translate("setup." + settings.source)
  });
  elements.countHint.textContent = interpolate(translate("setup.countLimit"), { limit });
}

function currentMaterial() {
  return state.session[state.index] || null;
}

function materialText(material) {
  return state.lang === "en" ? material.enText : material.idText;
}

function renderMaterial() {
  const material = currentMaterial();
  if (!material) {
    return;
  }
  elements.readTopic.textContent = material.topic;
  elements.readKind.textContent = translate("kind." + material.kind);
  elements.readSource.textContent = material.kind === "ayat" ? "QS " + material.source : material.source;
  elements.readCounter.textContent = interpolate(translate("read.counter"), {
    index: state.index + 1,
    total: state.session.length
  });
  elements.readText.innerHTML = "";
  const tokens = tokenize(materialText(material));
  tokens.forEach((token) => {
    const span = document.createElement("span");
    span.className = "word pending";
    span.textContent = token.raw;
    elements.readText.appendChild(span);
    elements.readText.appendChild(document.createTextNode(" "));
  });
  state.matcher = createMatcher(tokens);
  state.committed = "";
  state.interim = "";
  elements.itemResult.hidden = true;
  elements.liveScore.textContent = "0%";
  elements.progressFill.style.width = "0%";
  elements.micStatus.textContent = translate("read.idle");
}

function keysOf(text) {
  return tokenize(text).map((token) => token.key).filter(Boolean);
}

function paint(snapshot) {
  const nodes = elements.readText.querySelectorAll(".word");
  nodes.forEach((node, index) => {
    const name = snapshot.states[index] || "pending";
    let className = "word " + name;
    if (index === snapshot.pointer && name === "pending") {
      className += snapshot.stalled ? " current stalled" : " current";
    }
    node.className = className;
  });
  const percent = percentOf(snapshot.read, snapshot.total);
  elements.liveScore.textContent = percent + "%";
  elements.progressFill.style.width = (snapshot.total ? (snapshot.read / snapshot.total) * 100 : 0) + "%";
  return percent;
}

function applyHeard() {
  if (!state.matcher) {
    return;
  }
  const committed = state.matcher.snapshot();
  const fresh = keysOf(state.committed).slice(committed.fed);
  const snapshot = state.matcher.feed(fresh, true);
  const preview = state.matcher.preview(keysOf(state.interim));
  paint(preview.pointer > snapshot.pointer ? preview : snapshot);
  if (snapshot.pointer >= snapshot.total && snapshot.total > 0) {
    finishMaterial();
  }
}

function finishMaterial() {
  if (elements.itemResult.hidden === false) {
    return;
  }
  state.keepListening = state.listening;
  stopRecognition();
  const snapshot = state.matcher.snapshot();
  const percent = paint(snapshot);
  elements.itemResultScore.textContent = percent + "%";
  elements.itemResultNote.textContent = interpolate(translate("read.itemNote"), {
    read: snapshot.read,
    total: snapshot.total
  });
  state.results.push({
    id: currentMaterial().id,
    kind: currentMaterial().kind,
    topic: currentMaterial().topic,
    percent,
    read: snapshot.read,
    total: snapshot.total
  });
  elements.itemResult.hidden = false;
  elements.micStatus.textContent = translate("read.done");
  elements.nextButton.textContent = state.index + 1 < state.session.length
    ? translate("read.next")
    : translate("read.finish");
  elements.nextButton.focus();
}

function nextMaterial() {
  state.index += 1;
  if (state.index >= state.session.length) {
    finishSession();
    return;
  }
  renderMaterial();
  if (state.keepListening) {
    startListening();
  }
}

function startReading() {
  const settings = readSettings();
  state.keepListening = false;
  state.seed = settings.seed || String(Date.now());
  state.session = pickMaterials({
    count: settings.count,
    tier: settings.tier,
    source: settings.source,
    shuffle: settings.shuffle,
    seed: hashSeed(state.seed)
  });
  state.results = [];
  state.index = 0;
  showScreen("read");
  renderMaterial();
}

function finishSession() {
  stopRecognition();
  const read = state.results.reduce((sum, item) => sum + item.read, 0);
  const total = state.results.reduce((sum, item) => sum + item.total, 0);
  const percent = percentOf(read, total);
  elements.resultScore.textContent = percent + "%";
  elements.resultWords.textContent = read + " / " + total;
  const stars = percent >= 90 ? 3 : percent >= 60 ? 2 : percent >= 30 ? 1 : 0;
  elements.resultStars.textContent = "⭐".repeat(stars) + "☆".repeat(3 - stars);
  const name = elements.playerName.value.trim();
  elements.resultPlayer.hidden = name === "";
  elements.resultPlayer.textContent = name ? interpolate(translate("result.player"), { name }) : "";
  elements.review.innerHTML = "";
  state.results.forEach((item) => {
    const row = document.createElement("div");
    row.className = "review-item";
    const mark = document.createElement("span");
    mark.className = "mark";
    mark.textContent = item.percent >= 80 ? "✅" : item.percent >= 50 ? "🟡" : "❌";
    const label = document.createElement("span");
    label.className = "detail";
    label.textContent = translate("kind." + item.kind) + " · " + item.topic;
    const score = document.createElement("span");
    score.className = "value";
    score.textContent = item.percent + "%";
    row.append(mark, label, score);
    elements.review.appendChild(row);
  });
  showScreen("result");
}

function buildShareUrl() {
  const settings = readSettings();
  const read = state.results.reduce((sum, item) => sum + item.read, 0);
  const total = state.results.reduce((sum, item) => sum + item.total, 0);
  const base = location.origin + location.pathname;
  const query = encodeSettings(
    {
      count: settings.count,
      tier: settings.tier,
      source: settings.source,
      shuffle: settings.shuffle,
      seed: state.seed
    },
    percentOf(read, total)
  );
  const name = elements.playerName.value.trim();
  const extra = [];
  if (name) {
    extra.push("name=" + encodeURIComponent(name));
  }
  extra.push("lang=" + state.lang);
  return base + query + "&" + extra.join("&");
}

async function shareResult() {
  const url = buildShareUrl();
  const read = state.results.reduce((sum, item) => sum + item.read, 0);
  const total = state.results.reduce((sum, item) => sum + item.total, 0);
  const percent = percentOf(read, total);
  const name = elements.playerName.value.trim();
  const text = shareText(percent, state.lang, name);
  elements.shareBox.hidden = false;
  elements.shareUrl.value = url;
  if (navigator.share) {
    try {
      await navigator.share({ title: "Be Readr", text, url });
      elements.shareStatus.textContent = translate("share.sent");
      return;
    } catch (error) {
      if (error && error.name === "AbortError") {
        elements.shareStatus.textContent = translate("share.cancelled");
        return;
      }
    }
  }
  try {
    await navigator.clipboard.writeText(text + " " + url);
    elements.shareStatus.textContent = translate("share.copied");
  } catch {
    elements.shareStatus.textContent = translate("share.copyFailed");
  }
}

function stopRecognition() {
  state.listening = false;
  const recognition = state.recognition;
  state.recognition = null;
  if (recognition) {
    recognition.onresult = null;
    recognition.onend = null;
    recognition.onerror = null;
    try {
      recognition.stop();
    } catch {
      recognition.abort();
    }
  }
  elements.micButton.setAttribute("aria-pressed", "false");
  elements.micButton.classList.remove("active");
}

function createRecognition() {
  const Ctor = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Ctor) {
    return null;
  }
  const recognition = new Ctor();
  recognition.lang = state.lang === "en" ? "en-US" : "id-ID";
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.onresult = (event) => {
    let interim = "";
    for (let index = event.resultIndex; index < event.results.length; index++) {
      const result = event.results[index];
      const chunk = result[0].transcript;
      if (result.isFinal) {
        state.committed = (state.committed + " " + chunk).trim();
      } else {
        interim += chunk + " ";
      }
    }
    state.interim = interim.trim();
    applyHeard();
  };
  recognition.onerror = (event) => {
    const code = event && event.error ? event.error : "unknown";
    if (code === "not-allowed" || code === "service-not-allowed") {
      state.keepListening = false;
      elements.micStatus.textContent = translate("read.denied");
      stopRecognition();
      return;
    }
    if (code === "no-speech") {
      elements.micStatus.textContent = translate("read.noSpeech");
      return;
    }
    state.keepListening = false;
    elements.micStatus.textContent = translate("read.error");
    stopRecognition();
  };
  recognition.onend = () => {
    if (!state.listening) {
      stopRecognition();
      return;
    }
    try {
      recognition.start();
    } catch {
      stopRecognition();
    }
  };
  return recognition;
}

function startListening() {
  if (state.recognition) {
    stopRecognition();
  }
  const recognition = createRecognition();
  if (!recognition) {
    elements.micStatus.textContent = translate("read.unsupported");
    return;
  }
  state.recognition = recognition;
  state.listening = true;
  elements.micButton.setAttribute("aria-pressed", "true");
  elements.micButton.classList.add("active");
  elements.micStatus.textContent = translate("read.listening");
  try {
    recognition.start();
  } catch {
    stopRecognition();
  }
}

function toggleMic() {
  if (state.listening) {
    state.keepListening = false;
    stopRecognition();
    elements.micStatus.textContent = translate("read.idle");
    return;
  }
  startListening();
}

const THEME_MODES = ["light", "dark", "system"];

function applyTheme(mode) {
  const next = THEME_MODES.includes(mode) ? mode : "system";
  state.theme = next;
  const dark = next === "dark" || (next === "system" && themeMedia.matches);
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  const trigger = document.getElementById("theme-toggle-button");
  if (trigger) {
    trigger.setAttribute("data-mode", next);
    trigger.setAttribute("aria-label", "Theme: " + next);
    trigger.setAttribute("title", "Theme: " + next);
  }
  store.set("theme", next);
}

function applySharedSettings(shared) {
  const fields = shared.fields || {};
  if (fields.count) {
    elements.count.value = shared.count;
  }
  if (fields.tier) {
    const node = document.querySelector('input[name="tier"][value="' + shared.tier + '"]');
    if (node) {
      node.checked = true;
    }
  }
  if (fields.source) {
    const node = document.querySelector('input[name="source"][value="' + shared.source + '"]');
    if (node) {
      node.checked = true;
    }
  }
  if (fields.shuffle) {
    elements.shuffle.checked = Boolean(shared.shuffle);
  }
  updateSummary();
}

function wireEvents() {
  elements.playerName.addEventListener("input", () => {
    store.set("name", elements.playerName.value);
  });
  const resetSeed = () => {
    state.seed = "";
    updateSummary();
  };
  elements.count.addEventListener("input", resetSeed);
  elements.tierRadios.forEach((node) => node.addEventListener("change", resetSeed));
  elements.sourceRadios.forEach((node) => node.addEventListener("change", resetSeed));
  elements.shuffle.addEventListener("change", resetSeed);
  elements.start.addEventListener("click", () => {
    elements.shareBanner.hidden = true;
    startReading();
  });
  elements.micButton.addEventListener("click", toggleMic);
  elements.stopButton.addEventListener("click", finishMaterial);
  elements.nextButton.addEventListener("click", nextMaterial);
  elements.quitButton.addEventListener("click", () => {
    state.keepListening = false;
    stopRecognition();
    showScreen("setup");
  });
  elements.shareButton.addEventListener("click", shareResult);
  elements.againButton.addEventListener("click", () => {
    elements.shareBox.hidden = true;
    startReading();
  });
  elements.settingsButton.addEventListener("click", () => {
    elements.shareBox.hidden = true;
    showScreen("setup");
  });
  elements.shareBannerStart.addEventListener("click", () => {
    elements.shareBanner.hidden = true;
    startReading();
  });
  document.querySelectorAll(".lang-toggle button").forEach((node) => {
    node.addEventListener("click", () => {
      loadLanguage(node.dataset.lang);
    });
  });
  const themeButton = document.getElementById("theme-toggle-button");
  if (themeButton) {
    themeButton.addEventListener("click", () => {
      const current = state.theme;
      applyTheme(THEME_MODES[(THEME_MODES.indexOf(current) + 1) % THEME_MODES.length]);
    });
  }
  themeMedia.addEventListener("change", () => {
    if (state.theme === "system") {
      applyTheme("system");
    }
  });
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

async function init() {
  const stored = store.get("theme", "system");
  applyTheme(stored === "light" || stored === "dark" ? stored : "system");
  elements.playerName.value = store.get("name", "") || "";
  elements.count.value = DEFAULTS.count;
  elements.shuffle.checked = DEFAULTS.shuffle;
  const params = new URLSearchParams(location.search);
  const forced = params.get("lang");
  if (forced === "id" || forced === "en") {
    state.lang = forced;
  }
  await loadLanguage(state.lang);
  const shared = decodeSettings(location.search);
  if (shared.applied) {
    applySharedSettings(shared);
    if (shared.fields.seed) {
      state.seed = shared.seed;
    }
    const sharedName = params.get("name");
    if (sharedName) {
      elements.playerName.value = sharedName.slice(0, 24);
    }
    if (shared.score !== null) {
      elements.shareBannerTitle.textContent = translate("share.bannerTitle");
      elements.shareBannerDetail.textContent = interpolate(translate("share.bannerDetail"), {
        score: shared.score
      });
      elements.shareBanner.hidden = false;
    }
  }
  wireEvents();
  setupInstall();
  registerServiceWorker();
  updateSummary();
  showScreen("setup");
}

init();
