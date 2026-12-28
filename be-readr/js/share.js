export const TIERS = ["easy", "medium", "hard"];
export const SOURCES = ["mix", "hadith", "ayat"];

export const DEFAULTS = {
  count: 5,
  tier: "easy",
  source: "mix",
  shuffle: true,
  seed: ""
};

export const SETTING_FIELDS = ["count", "tier", "src", "sh", "seed", "score"];

const COUNT_MIN = 1;
const COUNT_MAX = 20;

function clampCount(value) {
  return Math.min(COUNT_MAX, Math.max(COUNT_MIN, value));
}

function readInteger(raw) {
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function normalizeSeed(raw) {
  const text = String(raw === undefined || raw === null ? "" : raw).trim();
  return text.slice(0, 24);
}

export function encodeSettings(settings, score) {
  const source = settings && typeof settings === "object" ? settings : {};
  const count = clampCount(Math.round(readInteger(source.count) ?? DEFAULTS.count));
  const tier = TIERS.includes(source.tier) ? source.tier : DEFAULTS.tier;
  const kind = SOURCES.includes(source.source) ? source.source : DEFAULTS.source;
  const shuffle = source.shuffle === false || source.shuffle === 0 || source.shuffle === "0" ? 0 : 1;
  const seed = normalizeSeed(source.seed);
  const parts = [
    "count=" + count,
    "tier=" + tier,
    "src=" + kind,
    "sh=" + shuffle
  ];
  if (seed) {
    parts.push("seed=" + encodeURIComponent(seed));
  }
  const percent = Number(score);
  if (Number.isFinite(percent) && percent >= 0 && percent <= 100) {
    parts.push("score=" + Math.round(percent));
  }
  return "?" + parts.join("&");
}

export function decodeSettings(search) {
  const query = String(typeof search === "string" ? search : "").replace(/^\?/, "");
  const params = new URLSearchParams(query);
  const result = {
    count: DEFAULTS.count,
    tier: DEFAULTS.tier,
    source: DEFAULTS.source,
    shuffle: DEFAULTS.shuffle,
    seed: DEFAULTS.seed,
    score: null,
    recognized: false,
    applied: false,
    hasSettings: false,
    fields: {}
  };
  SETTING_FIELDS.forEach((key) => {
    if (params.has(key)) {
      result.recognized = true;
    }
  });
  if (!result.recognized) {
    return result;
  }
  const countRaw = params.get("count");
  if (countRaw !== null) {
    const value = readInteger(countRaw);
    if (value !== null) {
      result.count = clampCount(value);
      result.applied = true;
      result.fields.count = true;
    }
  }
  const tierRaw = params.get("tier");
  if (tierRaw !== null && TIERS.includes(tierRaw)) {
    result.tier = tierRaw;
    result.applied = true;
    result.fields.tier = true;
  }
  const sourceRaw = params.get("src");
  if (sourceRaw !== null && SOURCES.includes(sourceRaw)) {
    result.source = sourceRaw;
    result.applied = true;
    result.fields.source = true;
  }
  const shuffleRaw = params.get("sh");
  if (shuffleRaw === "1" || shuffleRaw === "true") {
    result.shuffle = true;
    result.applied = true;
    result.fields.shuffle = true;
  } else if (shuffleRaw === "0" || shuffleRaw === "false") {
    result.shuffle = false;
    result.applied = true;
    result.fields.shuffle = true;
  }
  const seedRaw = params.get("seed");
  if (seedRaw !== null) {
    result.seed = normalizeSeed(seedRaw);
    result.applied = true;
    result.fields.seed = true;
  }
  const scoreRaw = params.get("score");
  if (scoreRaw !== null) {
    const value = readInteger(scoreRaw);
    if (value !== null && value >= 0 && value <= 100) {
      result.score = value;
      result.applied = true;
      result.fields.score = true;
    }
  }
  result.hasSettings = ["count", "tier", "source", "shuffle", "seed"].some((key) => result.fields[key]);
  return result;
}

export function shareText(score, lang, name) {
  const percent = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
  const who = String(name || "").trim();
  const whoId = who ? who + " " : "";
  const whoEn = who ? who + " " : "";
  if (lang === "en") {
    return whoEn + "read " + percent + "% correctly in Be Readr!";
  }
  return whoId + "membaca " + percent + "% dengan benar di Be Readr!";
}
