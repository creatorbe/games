const COMBINING = /[\u0300-\u036f]/g;
const PUNCT = /[^\p{L}\p{N}]/gu;

export function normalizeText(text) {
  return String(text)
    .normalize("NFKD")
    .replace(COMBINING, "")
    .toLowerCase()
    .replace(PUNCT, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokenize(text) {
  const parts = String(text).split(/\s+/).filter(Boolean);
  return parts.map((raw) => ({
    raw,
    key: normalizeText(raw)
  }));
}

export function levenshtein(a, b) {
  const left = String(a);
  const right = String(b);
  if (left === right) {
    return 0;
  }
  if (!left.length) {
    return right.length;
  }
  if (!right.length) {
    return left.length;
  }
  let previous = new Array(right.length + 1);
  for (let index = 0; index <= right.length; index++) {
    previous[index] = index;
  }
  for (let row = 1; row <= left.length; row++) {
    const current = new Array(right.length + 1);
    current[0] = row;
    for (let column = 1; column <= right.length; column++) {
      const cost = left[row - 1] === right[column - 1] ? 0 : 1;
      current[column] = Math.min(
        current[column - 1] + 1,
        previous[column] + 1,
        previous[column - 1] + cost
      );
    }
    previous = current;
  }
  return previous[right.length];
}

export function similar(heard, target) {
  const a = String(heard);
  const b = String(target);
  if (!a.length || !b.length) {
    return false;
  }
  if (a === b) {
    return true;
  }
  const shortest = Math.min(a.length, b.length);
  const longest = Math.max(a.length, b.length);
  if (shortest <= 3) {
    return false;
  }
  if (levenshtein(a, b) <= 1) {
    return true;
  }
  if (shortest >= 4 && longest - shortest <= 3) {
    const shorter = a.length < b.length ? a : b;
    const longer = a.length < b.length ? b : a;
    if (longer.startsWith(shorter)) {
      return true;
    }
  }
  return false;
}

export const LOOKAHEAD = 3;
export const QUEUE_WINDOW = 4;
export const QUEUE_LIMIT = 12;
export const MISS_AFTER = 3;

function findInQueue(queue, targetKey) {
  const limit = Math.min(queue.length, QUEUE_WINDOW);
  for (let index = 0; index < limit; index++) {
    if (similar(queue[index], targetKey)) {
      return index;
    }
  }
  return -1;
}

function findJumpAhead(context) {
  const scan = Math.min(context.queue.length, QUEUE_WINDOW);
  for (let slot = 0; slot < scan; slot++) {
    const head = context.queue[slot];
    if (!head) {
      continue;
    }
    for (let step = 1; step <= LOOKAHEAD; step++) {
      const index = context.pointer + step;
      if (index >= context.tokens.length) {
        break;
      }
      if (similar(head, context.tokens[index].key)) {
        return step;
      }
    }
  }
  return -1;
}

function drain(context) {
  while (context.pointer < context.tokens.length) {
    const targetKey = context.tokens[context.pointer].key;
    const found = findInQueue(context.queue, targetKey);
    if (found >= 0) {
      context.queue.splice(0, found + 1);
      context.states[context.pointer] = "read";
      context.read += 1;
      context.pointer += 1;
      continue;
    }
    const jump = findJumpAhead(context);
    if (jump > 0) {
      for (let step = 0; step < jump; step++) {
        context.states[context.pointer + step] = "missed";
        context.missed += 1;
      }
      context.pointer += jump;
      continue;
    }
    break;
  }
  if (context.queue.length > QUEUE_LIMIT) {
    context.queue.splice(0, context.queue.length - QUEUE_LIMIT);
  }
}

export function createMatcher(targetText) {
  const tokens = Array.isArray(targetText) ? targetText : tokenize(targetText);
  const context = {
    tokens,
    states: tokens.map(() => "pending"),
    pointer: 0,
    read: 0,
    missed: 0,
    fed: 0,
    queue: []
  };

  function misses(contextRef) {
    return contextRef.queue.length;
  }

  function snapshot(source) {
    const ctx = source || context;
    return {
      states: ctx.states.slice(),
      pointer: ctx.pointer,
      read: ctx.read,
      missed: ctx.missed,
      fed: ctx.fed,
      queue: ctx.queue.length,
      total: ctx.tokens.length,
      stalled: ctx.pointer < ctx.tokens.length && ctx.queue.length > 0
    };
  }

  function feed(keys, commit) {
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      const value = String(key || "").trim();
      if (value) {
        context.queue.push(value);
      }
    }
    context.fed += list.length;
    if (commit !== false) {
      drain(context);
      if (misses(context) >= MISS_AFTER && context.pointer < context.tokens.length) {
        context.states[context.pointer] = "missed";
        context.missed += 1;
        context.pointer += 1;
        context.queue.shift();
        drain(context);
      }
    } else {
      drain(context);
    }
    return snapshot();
  }

  function preview(keys) {
    const copy = {
      tokens: context.tokens,
      states: context.states.slice(),
      pointer: context.pointer,
      read: context.read,
      missed: context.missed,
      fed: context.fed,
      queue: context.queue.slice()
    };
    const list = Array.isArray(keys) ? keys : [keys];
    for (const key of list) {
      const value = String(key || "").trim();
      if (value) {
        copy.queue.push(value);
      }
    }
    drain(copy);
    return snapshot(copy);
  }

  function skip() {
    if (context.pointer >= context.tokens.length) {
      return snapshot();
    }
    context.states[context.pointer] = "missed";
    context.missed += 1;
    context.pointer += 1;
    context.queue.shift();
    drain(context);
    return snapshot();
  }

  function reset() {
    context.states = context.tokens.map(() => "pending");
    context.pointer = 0;
    context.read = 0;
    context.missed = 0;
    context.fed = 0;
    context.queue = [];
  }

  return {
    tokens,
    feed,
    preview,
    skip,
    reset,
    snapshot
  };
}

export function percentOf(read, total) {
  if (!total) {
    return 0;
  }
  return Math.round((read / total) * 100);
}
