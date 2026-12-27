// Lógica pura del banco de preguntas: validación, sesiones y corrección.
// No toca el DOM ni el almacenamiento, así que se puede probar con `node --test`.

export const QUESTION_TYPES = ['single', 'multiple', 'yesno', 'order', 'match'];
export const DEFAULT_PASS_PERCENT = 70;
export const NO_TOPIC = 'General';

const MAX_REPORTED_PROBLEMS = 8;

export class BankError extends Error {
  constructor(problems) {
    const shown = problems.slice(0, MAX_REPORTED_PROBLEMS);
    const rest = problems.length - shown.length;
    super(shown.join('\n') + (rest > 0 ? `\n… y ${rest} problema(s) más.` : ''));
    this.name = 'BankError';
    this.problems = problems;
  }
}

/* ---------- utilidades de normalización ---------- */

function str(value) {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function slug(value) {
  const s = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return s || 'banco';
}

/** Solo se admiten imágenes incrustadas (data:), https o rutas relativas. */
export function safeImage(value) {
  const s = str(value);
  if (!s) return '';
  if (/^data:image\/(png|jpe?g|gif|webp);base64,/i.test(s)) return s;
  if (/^https:\/\//i.test(s)) return s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) || s.startsWith('//')) return '';
  return s;
}

export function safeLink(value) {
  const s = str(value);
  return /^https?:\/\//i.test(s) ? s : '';
}

/** Índice de opción a partir de un número (base 0) o una letra (A, B, C…). */
function toIndex(value, length) {
  let i = -1;
  if (Number.isInteger(value)) i = value;
  else if (typeof value === 'string') {
    const t = value.trim();
    if (/^[A-Za-z]$/.test(t)) i = t.toUpperCase().charCodeAt(0) - 65;
    else if (/^\d+$/.test(t)) i = Number(t);
  }
  return i >= 0 && i < length ? i : -1;
}

/** Lista de índices a partir de [0, 2], ["A", "C"], "AC" o "A, C". */
function toIndexList(value, length) {
  let list;
  if (Array.isArray(value)) list = value;
  else if (typeof value === 'string') {
    const t = value.trim();
    list = /^[A-Za-z]+$/.test(t) ? [...t] : t.split(/[\s,;]+/).filter(Boolean);
  } else list = [value];
  return list.map((v) => toIndex(v, length));
}

function toBool(value) {
  if (typeof value === 'boolean') return value;
  const t = str(value).toLowerCase();
  if (['true', 'yes', 'y', 'si', 'sí', 's', '1'].includes(t)) return true;
  if (['false', 'no', 'n', '0'].includes(t)) return false;
  return null;
}

function textList(value) {
  return asArray(value).map(str);
}

/** Admite una imagen suelta o una lista y descarta las que no son seguras. */
function imageList(value) {
  const list = Array.isArray(value) ? value : [value];
  return list.map(safeImage).filter(Boolean);
}

const complete = (list, length) => list.length === length && list.every(Boolean);

/**
 * Texto en el idioma original de una pregunta ya normalizada. Devuelve el
 * objeto normalizado, null si no aporta nada o un mensaje de error.
 */
function normalizeOriginal(raw, q) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return '"original" debe ser un objeto.';
  const out = { text: str(raw.text) };
  const images = imageList(raw.images ?? raw.image);
  if (images.length) out.images = images;
  const mismatch = (field) => `"original.${field}" debe tener los mismos elementos que la pregunta.`;

  if (q.type === 'single' || q.type === 'multiple') {
    if (raw.options !== undefined) {
      out.options = textList(raw.options);
      if (!complete(out.options, q.options.length)) return mismatch('options');
    }
  } else if (q.type === 'yesno') {
    if (raw.statements !== undefined) {
      out.statements = asArray(raw.statements).map((s) => str(s && typeof s === 'object' ? s.text : s));
      if (!complete(out.statements, q.statements.length)) return mismatch('statements');
    }
  } else if (q.type === 'order') {
    if (raw.items !== undefined) {
      out.items = textList(raw.items);
      if (!complete(out.items, q.items.length)) return mismatch('items');
    }
  } else if (q.type === 'match' && (raw.items !== undefined || raw.options !== undefined)) {
    const rawItems = raw.items === undefined ? null : asArray(raw.items);
    const shared = raw.options === undefined ? null : textList(raw.options);
    if (rawItems && rawItems.length !== q.items.length) return mismatch('items');
    out.items = [];
    for (const [i, item] of q.items.entries()) {
      const rawItem = rawItems?.[i];
      const isObject = rawItem && typeof rawItem === 'object';
      const options = isObject && Array.isArray(rawItem.options) ? textList(rawItem.options) : (shared ?? item.options);
      if (!complete(options, item.options.length)) return mismatch('options');
      out.items.push({ text: str(isObject ? rawItem.text : rawItem) || item.text, options });
    }
  }
  return out.text || out.images || out.options || out.statements || out.items ? out : null;
}

/* ---------- validación ---------- */

function normalizeQuestion(raw, index, caseIds, problems) {
  const where = `Pregunta ${index + 1}`;
  const fail = (msg) => {
    problems.push(`${where}: ${msg}`);
    return null;
  };
  if (!raw || typeof raw !== 'object') return fail('no es un objeto.');

  const text = str(raw.text);
  if (!text) return fail('falta el enunciado ("text").');

  let type = str(raw.type).toLowerCase();
  if (!type) {
    if (Array.isArray(raw.statements)) type = 'yesno';
    else if (Array.isArray(raw.options)) {
      type = toIndexList(raw.answer, raw.options.length).length > 1 ? 'multiple' : 'single';
    }
  }
  if (!QUESTION_TYPES.includes(type)) {
    return fail(`tipo no reconocido ("${type || '?'}"). Usa: ${QUESTION_TYPES.join(', ')}.`);
  }

  const q = {
    id: str(raw.id) || `q${index + 1}`,
    type,
    text,
    topic: str(raw.topic),
    explanation: str(raw.explanation),
    reference: safeLink(raw.reference),
    images: imageList(raw.images ?? raw.image),
    label: str(raw.label),
    caseStudy: null,
    original: null,
    fixedOrder: raw.fixedOrder === true,
    format: str(raw.format),
  };

  const caseId = str(raw.caseStudy);
  if (caseId) {
    if (!caseIds.has(caseId)) return fail(`el caso de estudio "${caseId}" no existe.`);
    q.caseStudy = caseId;
  }

  if (type === 'single' || type === 'multiple') {
    q.options = textList(raw.options);
    if (q.options.length < 2) return fail('necesita al menos 2 opciones ("options").');
    if (q.options.some((o) => !o)) return fail('tiene opciones vacías.');
    const answer = toIndexList(raw.answer, q.options.length);
    if (!answer.length || answer.includes(-1)) return fail('la respuesta ("answer") no es válida.');
    q.answer = [...new Set(answer)].sort((a, b) => a - b);
    if (type === 'single' && q.answer.length !== 1) {
      return fail('es de tipo "single" pero tiene varias respuestas; usa "multiple".');
    }
  } else if (type === 'yesno') {
    q.statements = [];
    for (const s of asArray(raw.statements)) {
      const stText = str(s?.text);
      const stAnswer = toBool(s?.answer);
      if (!stText || stAnswer === null) return fail('cada afirmación necesita "text" y "answer" (true/false).');
      q.statements.push({ text: stText, answer: stAnswer });
    }
    if (!q.statements.length) return fail('necesita afirmaciones ("statements").');
  } else if (type === 'order') {
    q.items = textList(raw.items);
    if (q.items.length < 2) return fail('necesita al menos 2 elementos ("items").');
    if (q.items.some((o) => !o)) return fail('tiene elementos vacíos.');
    const answer =
      raw.answer === undefined ? q.items.map((_, i) => i) : toIndexList(raw.answer, q.items.length);
    if (answer.length < 2 || answer.includes(-1) || new Set(answer).size !== answer.length) {
      return fail('el orden correcto ("answer") no es válido.');
    }
    q.answer = answer;
  } else if (type === 'match') {
    const shared = textList(raw.options);
    q.items = [];
    for (const it of asArray(raw.items)) {
      const itText = str(it?.text);
      const options = Array.isArray(it?.options) ? textList(it.options) : shared;
      if (!itText) return fail('cada elemento necesita "text".');
      if (options.length < 2 || options.some((o) => !o)) return fail('cada elemento necesita al menos 2 opciones.');
      const answer = toIndex(it?.answer, options.length);
      if (answer === -1) return fail(`la respuesta del elemento "${itText.slice(0, 40)}" no es válida.`);
      q.items.push({ text: itText, options, answer });
    }
    if (!q.items.length) return fail('necesita elementos ("items").');
  }

  if (raw.original !== undefined && raw.original !== null) {
    const original = normalizeOriginal(raw.original, q);
    if (typeof original === 'string') return fail(original);
    q.original = original;
  }
  return q;
}

/**
 * Valida y normaliza un banco de preguntas tal como viene del JSON.
 * Lanza BankError con la lista de problemas si el contenido no es válido.
 */
export function validateBank(raw, { fallbackId } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new BankError(['El archivo no contiene un objeto JSON con el banco de preguntas.']);
  }
  const problems = [];
  const title = str(raw.title) || 'Banco sin título';
  const id = slug(str(raw.id) || fallbackId || title);

  const caseStudies = [];
  const caseIds = new Set();
  asArray(raw.caseStudies).forEach((c, i) => {
    const cid = str(c?.id);
    const content = str(c?.content);
    if (!cid || !content) {
      problems.push(`Caso de estudio ${i + 1}: necesita "id" y "content".`);
      return;
    }
    if (caseIds.has(cid)) {
      problems.push(`Caso de estudio ${i + 1}: el id "${cid}" está repetido.`);
      return;
    }
    caseIds.add(cid);
    const title = str(c.title) || `Caso de estudio ${i + 1}`;
    const originalContent = str(c.original?.content);
    const original = originalContent ? { title: str(c.original.title) || title, content: originalContent } : null;
    caseStudies.push({ id: cid, title, content, original });
  });

  const rawQuestions = asArray(raw.questions);
  if (!rawQuestions.length) problems.push('El banco no contiene preguntas ("questions").');

  const questions = [];
  const seen = new Set();
  rawQuestions.forEach((rq, i) => {
    const q = normalizeQuestion(rq, i, caseIds, problems);
    if (!q) return;
    if (seen.has(q.id)) {
      problems.push(`Pregunta ${i + 1}: el id "${q.id}" está repetido.`);
      return;
    }
    seen.add(q.id);
    questions.push(q);
  });

  if (problems.length) throw new BankError(problems);

  const pass = Number(raw.passPercent);
  const minutes = Number(raw.timeLimitMinutes);
  return {
    id,
    title,
    description: str(raw.description),
    language: str(raw.language).slice(0, 5) || 'es',
    originalLanguage: str(raw.originalLanguage).slice(0, 5) || 'en',
    hasOriginal: questions.some((q) => q.original) || caseStudies.some((c) => c.original),
    passPercent: pass > 0 && pass <= 100 ? pass : DEFAULT_PASS_PERCENT,
    timeLimitMinutes: minutes > 0 ? Math.round(minutes) : null,
    caseStudies,
    questions,
  };
}

/* ---------- idioma original ---------- */

/**
 * Versión de la pregunta en su idioma original. Solo cambian los textos: los
 * índices de las respuestas son los mismos, así que se corrige igual.
 */
export function localizeQuestion(q, useOriginal) {
  const o = useOriginal ? q.original : null;
  if (!o) return q;
  const out = { ...q, text: o.text || q.text, images: o.images ?? q.images };
  if (o.options) out.options = o.options;
  if (o.statements) out.statements = q.statements.map((s, i) => ({ ...s, text: o.statements[i] }));
  if (o.items) out.items = q.type === 'match' ? q.items.map((item, i) => ({ ...item, ...o.items[i] })) : o.items;
  return out;
}

export function localizeCase(study, useOriginal) {
  return useOriginal && study.original ? { ...study, ...study.original } : study;
}

/* ---------- respuestas y corrección ---------- */

export function emptyResponse(q) {
  if (q.type === 'yesno') return q.statements.map(() => null);
  if (q.type === 'match') return q.items.map(() => null);
  return [];
}

/** ¿Está la respuesta lo bastante completa como para corregirla? */
export function isComplete(q, response) {
  const r = response ?? [];
  switch (q.type) {
    case 'single':
    case 'multiple':
      return r.length > 0;
    case 'yesno':
      return r.length === q.statements.length && r.every((v) => v === true || v === false);
    case 'order':
      return r.length === q.answer.length;
    case 'match':
      return r.length === q.items.length && r.every((v) => Number.isInteger(v));
    default:
      return false;
  }
}

/**
 * Corrige una respuesta. Las preguntas Sí/No y de emparejar puntúan por cada
 * apartado (crédito parcial); el resto son todo o nada.
 */
export function grade(q, response) {
  const r = response ?? [];
  let points = 0;
  let max = 1;
  switch (q.type) {
    case 'single':
    case 'multiple': {
      const sorted = [...r].sort((a, b) => a - b);
      points = sorted.length === q.answer.length && sorted.every((v, i) => v === q.answer[i]) ? 1 : 0;
      break;
    }
    case 'yesno':
      max = q.statements.length;
      points = q.statements.filter((s, i) => r[i] === s.answer).length;
      break;
    case 'order':
      points = r.length === q.answer.length && r.every((v, i) => v === q.answer[i]) ? 1 : 0;
      break;
    case 'match':
      max = q.items.length;
      points = q.items.filter((it, i) => r[i] === it.answer).length;
      break;
  }
  return { points, max, correct: points === max };
}

/* ---------- sesiones ---------- */

export function shuffle(list, rng = Math.random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function displayOrder(q, shuffleOptions, rng) {
  if (q.type === 'single' || q.type === 'multiple') {
    const order = q.options.map((_, i) => i);
    return shuffleOptions && !q.fixedOrder ? shuffle(order, rng) : order;
  }
  if (q.type === 'order') {
    // Los elementos disponibles siempre se barajan: su orden no debe dar pistas.
    const order = q.items.map((_, i) => i);
    for (let attempt = 0; attempt < 5; attempt++) {
      shuffle(order, rng);
      if (!q.answer.every((v, i) => order[i] === v)) break;
    }
    return order;
  }
  return null;
}

/* ---------- tipos de pregunta (para filtrar la práctica) ---------- */

export const CASE_STUDY_KIND = 'Caso de estudio';

const KIND_BY_TYPE = {
  single: 'Respuesta única',
  multiple: 'Respuesta múltiple',
  yesno: 'Sí / No',
  order: 'Ordenar',
  match: 'Emparejar',
};
const KIND_ORDER = [
  'Respuesta única',
  'Respuesta múltiple',
  'Sí / No',
  'Desplegables',
  'Arrastrar y soltar',
  'Ordenar',
  'Emparejar',
  CASE_STUDY_KIND,
];

/**
 * Tipos a los que pertenece una pregunta: su formato (el indicado en "format"
 * o, si falta, el que corresponde a su tipo) y, además, si es de un caso de estudio.
 */
export function questionKinds(q) {
  const kinds = [q.format || KIND_BY_TYPE[q.type]];
  if (q.caseStudy) kinds.push(CASE_STUDY_KIND);
  return kinds;
}

/** Tipos presentes en un banco con el número de preguntas de cada uno. */
export function bankKinds(bank) {
  const counts = new Map();
  for (const q of bank.questions) for (const kind of questionKinds(q)) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const rank = (kind) => (KIND_ORDER.includes(kind) ? KIND_ORDER.indexOf(kind) : KIND_ORDER.length);
  return [...counts]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => rank(a.label) - rank(b.label) || a.label.localeCompare(b.label, 'es'));
}

/** Preguntas que cumplen los filtros elegidos (temas, tipos, no vistas, falladas, ids). */
export function selectQuestions(bank, opts = {}, progress = {}) {
  let pool = bank.questions;
  if (opts.ids?.length) {
    const ids = new Set(opts.ids);
    pool = pool.filter((q) => ids.has(q.id));
  }
  if (opts.topics?.length) {
    const topics = new Set(opts.topics);
    pool = pool.filter((q) => topics.has(q.topic || NO_TOPIC));
  }
  if (opts.kinds?.length) {
    const kinds = new Set(opts.kinds);
    pool = pool.filter((q) => questionKinds(q).some((kind) => kinds.has(kind)));
  }
  if (opts.filter === 'unseen') pool = pool.filter((q) => !progress[q.id]);
  if (opts.filter === 'failed') pool = pool.filter((q) => progress[q.id]?.last === 'ko');
  return pool;
}

/**
 * Crea una sesión de práctica o de examen. Las preguntas de un mismo caso de
 * estudio se mantienen juntas aunque se baraje el resto.
 */
export function buildSession(bank, opts = {}, progress = {}, rng = Math.random) {
  const pool = selectQuestions(bank, opts, progress);
  const blocks = [];
  const byCase = new Map();
  for (const q of pool) {
    if (!q.caseStudy) {
      blocks.push([q]);
      continue;
    }
    let block = byCase.get(q.caseStudy);
    if (!block) {
      block = [];
      byCase.set(q.caseStudy, block);
      blocks.push(block);
    }
    block.push(q);
  }
  if (opts.shuffleQuestions) shuffle(blocks, rng);
  let questions = blocks.flat();
  if (opts.count > 0) questions = questions.slice(0, opts.count);

  const mode = opts.mode === 'exam' ? 'exam' : 'practice';
  const minutes = Number(opts.timeLimitMinutes);
  const createdAt = Date.now();
  return {
    id: `${createdAt.toString(36)}${Math.floor(rng() * 36 ** 4).toString(36).padStart(4, '0')}`,
    bankId: bank.id,
    mode,
    createdAt,
    index: 0,
    elapsedSec: 0,
    timeLimitSec: mode === 'exam' && minutes > 0 ? Math.round(minutes * 60) : null,
    items: questions.map((q) => ({
      qid: q.id,
      order: displayOrder(q, opts.shuffleOptions !== false, rng),
      response: emptyResponse(q),
      checked: false,
      flagged: false,
    })),
  };
}

/**
 * Resultado de una sesión. En modo examen cuentan todas las preguntas; en
 * práctica solo las que se han comprobado.
 */
export function summarize(bank, session) {
  const byId = new Map(bank.questions.map((q) => [q.id, q]));
  const topics = new Map();
  const results = [];
  let points = 0;
  let max = 0;
  let correct = 0;
  let unanswered = 0;

  for (const item of session.items) {
    const q = byId.get(item.qid);
    if (!q) continue;
    if (session.mode !== 'exam' && !item.checked) continue;
    const g = grade(q, item.response);
    const answered = isComplete(q, item.response);
    points += g.points;
    max += g.max;
    if (g.correct) correct++;
    if (!answered) unanswered++;
    const name = q.topic || NO_TOPIC;
    const t = topics.get(name) ?? { topic: name, correct: 0, total: 0 };
    t.total++;
    if (g.correct) t.correct++;
    topics.set(name, t);
    results.push({ qid: q.id, correct: g.correct, points: g.points, max: g.max, answered });
  }

  const percent = max ? Math.round((points / max) * 100) : 0;
  return {
    total: results.length,
    correct,
    points,
    max,
    percent,
    unanswered,
    passed: percent >= (bank.passPercent ?? DEFAULT_PASS_PERCENT),
    byTopic: [...topics.values()].sort((a, b) => a.topic.localeCompare(b.topic, 'es')),
    results,
  };
}

/* ---------- progreso acumulado ---------- */

/** Devuelve un nuevo objeto de progreso con el intento registrado. */
export function recordAnswer(progress, qid, correct, now = Date.now()) {
  const prev = progress[qid] ?? { right: 0, wrong: 0 };
  return {
    ...progress,
    [qid]: {
      right: prev.right + (correct ? 1 : 0),
      wrong: prev.wrong + (correct ? 0 : 1),
      last: correct ? 'ok' : 'ko',
      ts: now,
    },
  };
}

export function progressStats(bank, progress = {}) {
  let seen = 0;
  let ok = 0;
  let failed = 0;
  for (const q of bank.questions) {
    const p = progress[q.id];
    if (!p) continue;
    seen++;
    if (p.last === 'ok') ok++;
    else failed++;
  }
  return {
    total: bank.questions.length,
    seen,
    ok,
    failed,
    accuracy: seen ? Math.round((ok / seen) * 100) : null,
  };
}
