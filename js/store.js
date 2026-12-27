// Persistencia en el dispositivo: progreso y sesión en localStorage,
// bancos importados en IndexedDB y bancos incluidos en la carpeta exams/.

import { validateBank, recordAnswer } from './exam.js';

const PREFIX = 'microexams:';
const DB_NAME = 'microexams';
const DB_STORE = 'banks';
const MAX_HISTORY = 20;

/* ---------- localStorage ---------- */

function read(key, fallback) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    return true;
  } catch {
    return false; // sin espacio o almacenamiento bloqueado (p. ej. modo privado)
  }
}

function remove(key) {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    /* nada que hacer */
  }
}

export const getProgress = (bankId) => read(`progress:${bankId}`, {});
export const clearProgress = (bankId) => remove(`progress:${bankId}`);

export function saveAnswer(bankId, qid, correct) {
  write(`progress:${bankId}`, recordAnswer(getProgress(bankId), qid, correct));
}

/* Tests en curso: uno por clave, para poder tener varios a la vez. */

export const MAX_SESSIONS = 12;
const SESSION = 'session:';

const isSession = (value) => Boolean(value && typeof value.id === 'string' && Array.isArray(value.items));

/** Tests en curso, del usado más recientemente al más antiguo. */
export function listSessions() {
  const sessions = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key?.startsWith(PREFIX + SESSION)) continue;
      const session = read(key.slice(PREFIX.length), null);
      if (isSession(session)) sessions.push(session);
    }
  } catch {
    return [];
  }
  return sessions.sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0));
}

export function getSession(id) {
  const session = read(SESSION + id, null);
  return isSession(session) ? session : null;
}

export function saveSession(session) {
  session.updatedAt = Date.now();
  return write(SESSION + session.id, session);
}

export const deleteSession = (id) => remove(SESSION + id);

/** Las versiones anteriores guardaban un único test en la clave "session". */
function migrateSingleSession() {
  const legacy = read('session', null);
  if (!legacy) return;
  if (Array.isArray(legacy.items)) {
    legacy.id ??= `m${(legacy.createdAt ?? Date.now()).toString(36)}`;
    write(SESSION + legacy.id, legacy);
  }
  remove('session');
}
migrateSingleSession();

export const getLastResult = () => read('lastResult', null);
export const saveLastResult = (result) => write('lastResult', result);

export const getOptions = (bankId) => read(`options:${bankId}`, {});
export const saveOptions = (bankId, options) => write(`options:${bankId}`, options);

export const getHistory = (bankId) => read(`history:${bankId}`, []);

/** Preferencia global: ver las preguntas en su idioma original. */
export const getShowOriginal = () => read('showOriginal', false) === true;
export const setShowOriginal = (value) => write('showOriginal', value === true);

export function addHistory(bankId, entry) {
  write(`history:${bankId}`, [entry, ...getHistory(bankId)].slice(0, MAX_HISTORY));
}

function forgetBank(bankId) {
  for (const key of ['progress', 'options', 'history']) remove(`${key}:${bankId}`);
  for (const session of listSessions()) if (session.bankId === bankId) deleteSession(session.id);
  if (getLastResult()?.session?.bankId === bankId) remove('lastResult');
}

/* ---------- IndexedDB (bancos importados) ---------- */

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, run) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, mode);
    const req = run(tx.objectStore(DB_STORE));
    tx.oncomplete = () => {
      db.close();
      resolve(req?.result);
    };
    tx.onerror = tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function loadImported() {
  let rows;
  try {
    rows = (await withStore('readonly', (s) => s.getAll())) ?? [];
  } catch {
    return [];
  }
  const banks = [];
  for (const row of rows) {
    try {
      banks.push({ ...validateBank(row.raw, { fallbackId: row.id }), id: row.id, source: 'imported' });
    } catch (err) {
      banks.push({ id: row.id, title: row.id, source: 'imported', questions: [], error: err.message });
    }
  }
  return banks;
}

/* ---------- bancos incluidos en exams/ ---------- */

async function fetchJSON(url) {
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`No se pudo cargar ${url} (HTTP ${res.status}).`);
  return res.json();
}

async function loadBundled() {
  let files;
  try {
    const index = await fetchJSON('exams/index.json');
    files = Array.isArray(index) ? index : (index?.exams ?? []);
  } catch {
    return [];
  }
  const names = files.filter((f) => typeof f === 'string' && /^[\w-][\w.-]*\.json$/.test(f));
  return Promise.all(
    names.map(async (file) => {
      const fallbackId = file.replace(/\.json$/, '');
      try {
        return { ...validateBank(await fetchJSON(`exams/${file}`), { fallbackId }), source: 'bundled' };
      } catch (err) {
        return { id: fallbackId, title: file, source: 'bundled', questions: [], error: err.message };
      }
    }),
  );
}

/* ---------- API pública ---------- */

let cache = null;

/** Todos los bancos disponibles. Un banco importado sustituye al incluido con el mismo id. */
export function listBanks() {
  cache ??= (async () => {
    const [bundled, imported] = await Promise.all([loadBundled(), loadImported()]);
    const importedIds = new Set(imported.map((b) => b.id));
    return [...bundled.filter((b) => !importedIds.has(b.id)), ...imported];
  })();
  return cache;
}

export async function loadBank(id) {
  const bank = (await listBanks()).find((b) => b.id === id);
  if (!bank) throw new Error('No se ha encontrado el banco de preguntas.');
  if (bank.error) throw new Error(bank.error);
  return bank;
}

/** Valida y guarda un banco importado. Devuelve el banco normalizado. */
export async function importBank(raw, fallbackId) {
  const bank = validateBank(raw, { fallbackId });
  await withStore('readwrite', (s) => s.put({ id: bank.id, raw }));
  cache = null;
  return bank;
}

export async function hasImported(id) {
  try {
    return (await withStore('readonly', (s) => s.getKey(id))) !== undefined;
  } catch {
    return false;
  }
}

export async function deleteBank(id) {
  await withStore('readwrite', (s) => s.delete(id));
  forgetBank(id);
  cache = null;
}

/** Ruta de una imagen de pregunta: incrustada, https o relativa a exams/. */
export function imageUrl(image) {
  return /^(data:|https:)/i.test(image) ? image : `exams/${image}`;
}
