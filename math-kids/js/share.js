export const OPERATORS = ["add", "subtract", "multiply", "divide"];
export const TIMER_MODES = ["off", "count", "up"];
export const TIMER_LIMITS = [60, 120, 180, 300];
export const ANSWER_MODES = ["each", "end"];
export const ANSWER_FORMATS = ["choice", "essay"];

export const DEFAULTS = {
  start: 1,
  end: 10,
  operators: OPERATORS.slice(),
  mix: false,
  mode: "each",
  format: "choice",
  timer: "up",
  limit: 120
};

export const SETTING_FIELDS = ["from", "to", "ops", "mix", "mode", "fmt", "timer", "limit"];

const RANGE_MIN = 1;
const RANGE_MAX = 100;

function clampRange(value) {
  return Math.min(RANGE_MAX, Math.max(RANGE_MIN, value));
}

function readInteger(raw) {
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) {
    return null;
  }
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function uniqueOperators(list) {
  const result = [];
  list.forEach((item) => {
    if (OPERATORS.includes(item) && !result.includes(item)) {
      result.push(item);
    }
  });
  return result;
}

function normalizeOperators(raw) {
  if (!Array.isArray(raw)) {
    return DEFAULTS.operators.slice();
  }
  const list = uniqueOperators(raw.map((item) => String(item).trim()));
  return list.length > 0 ? list : DEFAULTS.operators.slice();
}

function encodeScore(score) {
  if (score === null || score === undefined) {
    return "";
  }
  let correct = null;
  let total = null;
  if (typeof score === "string") {
    const match = score.trim().match(/^(\d+)\/(\d+)$/);
    if (match) {
      correct = Number(match[1]);
      total = Number(match[2]);
    }
  } else if (typeof score === "object") {
    correct = Number(score.correct);
    total = Number(score.total);
  }
  if (!Number.isInteger(correct) || !Number.isInteger(total)) {
    return "";
  }
  if (correct < 0 || total <= 0 || correct > total) {
    return "";
  }
  return correct + "/" + total;
}

export function encodeSettings(settings, score) {
  const source = settings && typeof settings === "object" ? settings : {};
  const start = clampRange(Math.round(readInteger(source.start) ?? DEFAULTS.start));
  const end = clampRange(Math.round(readInteger(source.end) ?? DEFAULTS.end));
  const operators = normalizeOperators(source.operators);
  const mix = source.mix === true || source.mix === 1 || source.mix === "1" ? 1 : 0;
  const mode = ANSWER_MODES.includes(source.mode) ? source.mode : DEFAULTS.mode;
  const format = ANSWER_FORMATS.includes(source.format) ? source.format : DEFAULTS.format;
  const timer = TIMER_MODES.includes(source.timer) ? source.timer : DEFAULTS.timer;
  const limit = TIMER_LIMITS.includes(Number(source.limit)) ? Number(source.limit) : DEFAULTS.limit;
  const parts = [
    "from=" + start,
    "to=" + end,
    "ops=" + operators.join(","),
    "mix=" + mix,
    "mode=" + mode,
    "fmt=" + format,
    "timer=" + timer,
    "limit=" + limit
  ];
  const scoreText = encodeScore(score);
  if (scoreText) {
    parts.push("score=" + scoreText);
  }
  return "?" + parts.join("&");
}

export function decodeSettings(search) {
  const query = String(typeof search === "string" ? search : "").replace(/^\?/, "");
  const params = new URLSearchParams(query);
  const result = {
    start: DEFAULTS.start,
    end: DEFAULTS.end,
    operators: DEFAULTS.operators.slice(),
    mix: DEFAULTS.mix,
    mode: DEFAULTS.mode,
    format: DEFAULTS.format,
    timer: DEFAULTS.timer,
    limit: DEFAULTS.limit,
    score: null,
    recognized: false,
    applied: false,
    hasSettings: false,
    fields: {}
  };
  const known = SETTING_FIELDS.concat(["score"]);
  known.forEach((key) => {
    if (params.has(key)) {
      result.recognized = true;
    }
  });
  if (!result.recognized) {
    return result;
  }
  const fromRaw = params.get("from");
  if (fromRaw !== null) {
    const value = readInteger(fromRaw);
    if (value !== null) {
      result.start = clampRange(value);
      result.applied = true;
      result.fields.from = true;
    }
  }
  const toRaw = params.get("to");
  if (toRaw !== null) {
    const value = readInteger(toRaw);
    if (value !== null) {
      result.end = clampRange(value);
      result.applied = true;
      result.fields.to = true;
    }
  }
  if (result.end < result.start) {
    result.end = result.start;
  }
  const opsRaw = params.get("ops");
  if (opsRaw !== null) {
    const list = uniqueOperators(opsRaw.split(",").map((item) => item.trim()));
    if (list.length > 0) {
      result.operators = list;
      result.applied = true;
      result.fields.ops = true;
    }
  }
  const mixRaw = params.get("mix");
  if (mixRaw !== null) {
    if (mixRaw === "1" || mixRaw === "true") {
      result.mix = true;
      result.applied = true;
      result.fields.mix = true;
    } else if (mixRaw === "0" || mixRaw === "false") {
      result.mix = false;
      result.applied = true;
      result.fields.mix = true;
    }
  }
  const modeRaw = params.get("mode");
  if (modeRaw !== null && ANSWER_MODES.includes(modeRaw)) {
    result.mode = modeRaw;
    result.applied = true;
    result.fields.mode = true;
  }
  const formatRaw = params.get("fmt");
  if (formatRaw !== null && ANSWER_FORMATS.includes(formatRaw)) {
    result.format = formatRaw;
    result.applied = true;
    result.fields.format = true;
  }
  const timerRaw = params.get("timer");
  if (timerRaw !== null && TIMER_MODES.includes(timerRaw)) {
    result.timer = timerRaw;
    result.applied = true;
    result.fields.timer = true;
  }
  const limitRaw = params.get("limit");
  if (limitRaw !== null) {
    const value = Number(limitRaw);
    if (TIMER_LIMITS.includes(value)) {
      result.limit = value;
      result.applied = true;
      result.fields.limit = true;
    }
  }
  const scoreRaw = params.get("score");
  if (scoreRaw !== null) {
    const match = scoreRaw.trim().match(/^(\d+)\/(\d+)$/);
    if (match) {
      const correct = Number(match[1]);
      const total = Number(match[2]);
      if (correct >= 0 && total > 0 && correct <= total) {
        result.score = { correct, total };
        result.applied = true;
        result.fields.score = true;
      }
    }
  }
  result.hasSettings = SETTING_FIELDS.some((key) => result.fields[key]);
  return result;
}
