export const OPERATORS = ["add", "subtract", "multiply", "divide"];

export const OPERATOR_SYMBOLS = {
  add: "+",
  subtract: "-",
  multiply: "×",
  divide: "÷"
};

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function shuffle(list, random) {
  const copy = list.slice();
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(random() * (index + 1));
    const keep = copy[index];
    copy[index] = copy[swap];
    copy[swap] = keep;
  }
  return copy;
}

export function buildOperatorQuestions(operator, start, end) {
  const questions = [];
  for (let k = start; k <= end; k++) {
    if (operator === "add") {
      questions.push({ op: operator, a: start, b: k, answer: start + k });
      continue;
    }
    if (operator === "subtract") {
      questions.push({ op: operator, a: k + start, b: start, answer: k });
      continue;
    }
    if (operator === "multiply") {
      questions.push({ op: operator, a: start, b: k, answer: start * k });
      continue;
    }
    questions.push({ op: operator, a: start * k, b: start, answer: k });
  }
  return questions;
}

export function buildQuestions(settings) {
  const start = Math.max(1, Math.round(settings.start));
  const end = Math.max(start, Math.round(settings.end));
  const chosen = OPERATORS.filter((operator) => settings.operators.includes(operator));
  const random = mulberry32(settings.seed >>> 0);
  const groups = [];
  for (const operator of chosen) {
    let questions = buildOperatorQuestions(operator, start, end);
    if (settings.shufflePerOperator && settings.shufflePerOperator[operator]) {
      questions = shuffle(questions, random);
    }
    groups.push(questions);
  }
  let merged = [];
  if (settings.shuffleOperators) {
    const order = shuffle(groups.map((_, index) => index), random);
    merged = order.flatMap((index) => groups[index]);
  } else {
    merged = groups.flat();
  }
  return merged.map((question, index) => ({ ...question, index }));
}

export function buildChoices(question, seed, count = 4) {
  const random = mulberry32((seed ^ hashSeed(question.op + question.a + "x" + question.b)) >>> 0);
  const answer = question.answer;
  const candidates = [];
  const offsets = [1, -1, 10, -10, 2, -2, 9, -9, 11, -11, 20, -20];
  for (const offset of offsets) {
    candidates.push(answer + offset);
  }
  candidates.push(answer * 2);
  candidates.push(Math.floor(answer / 2));
  const unique = [];
  for (const candidate of candidates) {
    if (!Number.isInteger(candidate) || candidate < 0 || candidate === answer) {
      continue;
    }
    if (unique.includes(candidate)) {
      continue;
    }
    unique.push(candidate);
  }
  const chosen = shuffle(unique, random).slice(0, Math.max(0, count - 1));
  const options = shuffle(chosen.concat([answer]), random);
  return { options, correctIndex: options.indexOf(answer) };
}

export function evaluate(question, given) {
  return Number(given) === question.answer;
}

export function describeQuestion(question) {
  return question.a + " " + OPERATOR_SYMBOLS[question.op] + " " + question.b;
}
