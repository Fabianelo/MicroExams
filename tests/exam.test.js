import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import {
  BankError,
  bankKinds,
  buildSession,
  grade,
  isComplete,
  localizeCase,
  localizeQuestion,
  progressStats,
  questionKinds,
  recordAnswer,
  safeImage,
  safeLink,
  selectQuestions,
  summarize,
  validateBank,
} from '../js/exam.js';

const RAW = {
  id: 'Banco de Prueba',
  title: 'Banco de prueba',
  caseStudies: [{ id: 'cs', title: 'Caso', content: 'Escenario' }],
  questions: [
    { id: 'a', type: 'single', topic: 'T1', text: 'Única', options: ['x', 'y', 'z'], answer: 'B' },
    { id: 'b', type: 'multiple', topic: 'T1', text: 'Múltiple', options: ['x', 'y', 'z', 'w'], answer: 'AD' },
    { id: 'c', type: 'yesno', topic: 'T2', text: 'Sí/No', statements: [{ text: 's1', answer: 'Sí' }, { text: 's2', answer: false }] },
    { id: 'd', type: 'order', topic: 'T2', text: 'Orden', items: ['uno', 'dos', 'tres', 'extra'], answer: [2, 0, 1] },
    { id: 'e', type: 'match', text: 'Emparejar', options: ['o1', 'o2'], items: [{ text: 'i1', answer: 1 }, { text: 'i2', answer: 'A' }] },
    { id: 'f', type: 'single', caseStudy: 'cs', text: 'Caso 1', options: ['x', 'y'], answer: 0 },
    { id: 'g', type: 'single', caseStudy: 'cs', text: 'Caso 2', options: ['x', 'y'], answer: 1 },
  ],
};

const bank = validateBank(RAW);
const q = (id) => bank.questions.find((x) => x.id === id);

test('validateBank normaliza ids, respuestas con letras y valores por defecto', () => {
  assert.equal(bank.id, 'banco-de-prueba');
  assert.equal(bank.passPercent, 70);
  assert.deepEqual(q('a').answer, [1]);
  assert.deepEqual(q('b').answer, [0, 3]);
  assert.deepEqual(q('c').statements.map((s) => s.answer), [true, false]);
  assert.deepEqual(q('e').items.map((i) => i.answer), [1, 0]);
  assert.deepEqual(q('e').items[0].options, ['o1', 'o2']);
});

test('validateBank deduce el tipo cuando no se indica', () => {
  const b = validateBank({
    title: 't',
    questions: [
      { text: 'p1', options: ['x', 'y'], answer: 'A' },
      { text: 'p2', options: ['x', 'y', 'z'], answer: ['A', 'C'] },
      { text: 'p3', statements: [{ text: 's', answer: true }] },
    ],
  });
  assert.deepEqual(b.questions.map((x) => x.type), ['single', 'multiple', 'yesno']);
  assert.deepEqual(b.questions.map((x) => x.id), ['q1', 'q2', 'q3']);
});

test('validateBank rechaza contenido no válido e informa de cada problema', () => {
  assert.throws(() => validateBank([]), BankError);
  assert.throws(() => validateBank({ title: 't', questions: [] }), /no contiene preguntas/);
  try {
    validateBank({
      title: 't',
      questions: [
        { text: 'sin respuesta', options: ['x', 'y'] },
        { type: 'single', text: 'fuera de rango', options: ['x', 'y'], answer: 'F' },
        { type: 'single', text: 'dos respuestas', options: ['x', 'y'], answer: 'AB' },
        { type: 'raro', text: 'tipo desconocido' },
        { type: 'single', text: 'caso inexistente', caseStudy: 'nope', options: ['x', 'y'], answer: 0 },
        { id: 'dup', text: 'ok', options: ['x', 'y'], answer: 0 },
        { id: 'dup', text: 'repetida', options: ['x', 'y'], answer: 0 },
      ],
    });
    assert.fail('debería lanzar');
  } catch (err) {
    assert.ok(err instanceof BankError);
    assert.equal(err.problems.length, 6);
  }
});

test('safeImage y safeLink solo aceptan esquemas seguros', () => {
  assert.equal(safeImage('javascript:alert(1)'), '');
  assert.equal(safeImage('http://example.com/a.png'), '');
  assert.equal(safeImage('//example.com/a.png'), '');
  assert.equal(safeImage('data:text/html;base64,AAAA'), '');
  assert.equal(safeImage('https://example.com/a.png'), 'https://example.com/a.png');
  assert.equal(safeImage('img/a.png'), 'img/a.png');
  assert.ok(safeImage('data:image/png;base64,AAAA'));
  assert.equal(safeLink('javascript:alert(1)'), '');
  assert.equal(safeLink('https://learn.microsoft.com/'), 'https://learn.microsoft.com/');
});

test('grade corrige cada tipo de pregunta', () => {
  assert.deepEqual(grade(q('a'), [1]), { points: 1, max: 1, correct: true });
  assert.equal(grade(q('a'), [0]).correct, false);
  assert.equal(grade(q('a'), []).correct, false);

  assert.equal(grade(q('b'), [3, 0]).correct, true);
  assert.equal(grade(q('b'), [0]).correct, false);
  assert.equal(grade(q('b'), [0, 3, 1]).correct, false);

  assert.deepEqual(grade(q('c'), [true, false]), { points: 2, max: 2, correct: true });
  assert.deepEqual(grade(q('c'), [true, true]), { points: 1, max: 2, correct: false });
  assert.deepEqual(grade(q('c'), [null, null]), { points: 0, max: 2, correct: false });

  assert.equal(grade(q('d'), [2, 0, 1]).correct, true);
  assert.equal(grade(q('d'), [0, 1, 2]).correct, false);
  assert.equal(grade(q('d'), [2, 0, 1, 3]).correct, false);

  assert.deepEqual(grade(q('e'), [1, 0]), { points: 2, max: 2, correct: true });
  assert.deepEqual(grade(q('e'), [1, 1]), { points: 1, max: 2, correct: false });
});

test('isComplete indica cuándo se puede corregir', () => {
  assert.equal(isComplete(q('a'), []), false);
  assert.equal(isComplete(q('a'), [2]), true);
  assert.equal(isComplete(q('c'), [true, null]), false);
  assert.equal(isComplete(q('c'), [true, false]), true);
  assert.equal(isComplete(q('d'), [2, 0]), false);
  assert.equal(isComplete(q('d'), [2, 0, 1]), true);
  assert.equal(isComplete(q('e'), [0, null]), false);
  assert.equal(isComplete(q('e'), [0, 0]), true);
});

test('selectQuestions aplica filtros de tema, no vistas y falladas', () => {
  const progress = { a: { last: 'ok' }, b: { last: 'ko' } };
  assert.deepEqual(selectQuestions(bank, { topics: ['T2'] }).map((x) => x.id), ['c', 'd']);
  assert.deepEqual(selectQuestions(bank, { topics: ['General'] }).map((x) => x.id), ['e', 'f', 'g']);
  assert.deepEqual(selectQuestions(bank, { filter: 'failed' }, progress).map((x) => x.id), ['b']);
  assert.equal(selectQuestions(bank, { filter: 'unseen' }, progress).length, 5);
  assert.deepEqual(selectQuestions(bank, { ids: ['g', 'a'] }).map((x) => x.id), ['a', 'g']);
});

test('buildSession respeta la cantidad y mantiene juntos los casos de estudio', () => {
  for (let i = 0; i < 25; i++) {
    const session = buildSession(bank, { shuffleQuestions: true });
    const ids = session.items.map((it) => it.qid);
    assert.equal(ids.length, 7);
    assert.equal(new Set(ids).size, 7);
    assert.equal(ids.indexOf('g') - ids.indexOf('f'), 1);
  }
  const short = buildSession(bank, { count: 3 });
  assert.match(short.id, /^[a-z0-9]+$/);
  assert.equal(new Set(Array.from({ length: 20 }, () => buildSession(bank, { count: 1 }).id)).size, 20);
  assert.deepEqual(short.items.map((it) => it.qid), ['a', 'b', 'c']);
  assert.equal(short.mode, 'practice');
  assert.equal(short.timeLimitSec, null);
});

test('buildSession prepara el orden de las opciones y el tiempo límite', () => {
  const session = buildSession(bank, { mode: 'exam', timeLimitMinutes: 30, shuffleOptions: true });
  assert.equal(session.timeLimitSec, 1800);
  const single = session.items.find((it) => it.qid === 'b');
  assert.deepEqual([...single.order].sort(), [0, 1, 2, 3]);
  assert.deepEqual(single.response, []);
  const order = session.items.find((it) => it.qid === 'd');
  assert.deepEqual([...order.order].sort(), [0, 1, 2, 3]);
  assert.deepEqual(session.items.find((it) => it.qid === 'c').response, [null, null]);

  const fixed = buildSession(bank, { shuffleOptions: false });
  assert.deepEqual(fixed.items.find((it) => it.qid === 'b').order, [0, 1, 2, 3]);
});

test('summarize calcula la nota con crédito parcial y el desglose por tema', () => {
  const session = buildSession(bank, { mode: 'exam' });
  const answers = { a: [1], b: [0], c: [true, true], d: [2, 0, 1], e: [1, 0], f: [0] };
  for (const item of session.items) if (answers[item.qid]) item.response = answers[item.qid];

  const s = summarize(bank, session);
  assert.equal(s.total, 7);
  assert.equal(s.correct, 4); // a, d, e, f
  assert.equal(s.points, 6); // a1 + b0 + c1 + d1 + e2 + f1 + g0
  assert.equal(s.max, 9); // c y e valen 2 puntos (uno por apartado)
  assert.equal(s.percent, 67);
  assert.equal(s.passed, false);
  assert.equal(s.unanswered, 1);
  assert.deepEqual(s.byTopic, [
    { topic: 'General', correct: 2, total: 3 },
    { topic: 'T1', correct: 1, total: 2 },
    { topic: 'T2', correct: 1, total: 2 },
  ]);
});

test('summarize en práctica solo cuenta las preguntas comprobadas', () => {
  const session = buildSession(bank, { mode: 'practice' });
  session.items[0].response = [1];
  session.items[0].checked = true;
  session.items[1].response = [0, 3];
  const s = summarize(bank, session);
  assert.equal(s.total, 1);
  assert.equal(s.percent, 100);
});

test('recordAnswer y progressStats acumulan el progreso', () => {
  let progress = recordAnswer({}, 'a', true, 1);
  progress = recordAnswer(progress, 'a', false, 2);
  progress = recordAnswer(progress, 'b', true, 3);
  progress = recordAnswer(progress, 'borrada', false, 4);
  assert.deepEqual(progress.a, { right: 1, wrong: 1, last: 'ko', ts: 2 });
  assert.deepEqual(progressStats(bank, progress), { total: 7, seen: 2, ok: 1, failed: 1, accuracy: 50 });
  assert.equal(progressStats(bank, {}).accuracy, null);
});

test('el banco de ejemplo es válido y usa todos los tipos', async () => {
  const raw = JSON.parse(await readFile(new URL('../docs/ejemplo-banco.json', import.meta.url), 'utf8'));
  const example = validateBank(raw);
  assert.equal(example.questions.length, 13);
  assert.deepEqual([...new Set(example.questions.map((x) => x.type))].sort(), ['match', 'multiple', 'order', 'single', 'yesno']);
});

test('los bancos incluidos en exams/ son válidos y tienen ids distintos', async () => {
  const files = JSON.parse(await readFile(new URL('../exams/index.json', import.meta.url), 'utf8'));
  assert.ok(files.length > 0);
  const ids = [];
  for (const file of files) {
    const bank = validateBank(JSON.parse(await readFile(new URL(`../exams/${file}`, import.meta.url), 'utf8')));
    assert.ok(bank.questions.length > 0, file);
    ids.push(bank.id);
  }
  assert.equal(new Set(ids).size, ids.length);
});

test('original: valida y aplica el texto en el idioma original sin cambiar la corrección', () => {
  const bilingual = validateBank({
    title: 'Bilingüe',
    originalLanguage: 'en',
    caseStudies: [{ id: 'c', title: 'Caso', content: 'Escenario', original: { content: 'Scenario' } }],
    questions: [
      { id: 's', text: 'Única', options: ['uno', 'dos'], answer: 'B', original: { text: 'Single', options: ['one', 'two'] } },
      { id: 'y', type: 'yesno', text: 'Sí/No', statements: [{ text: 'a', answer: true }], original: { statements: ['a-en'] } },
      { id: 'o', type: 'order', text: 'Orden', items: ['x', 'y'], answer: [1, 0], original: { text: 'Order', items: ['x-en', 'y-en'] } },
      {
        id: 'm',
        type: 'match',
        text: 'Emparejar',
        options: ['o1', 'o2'],
        items: [{ text: 'i1', answer: 'B' }, { text: 'i2', answer: 'A', options: ['p1', 'p2'] }],
        original: { text: 'Match', images: ['data:image/png;base64,AAAA'], items: [{ text: 'i1-en' }, { text: 'i2-en', options: ['p1-en', 'p2-en'] }] },
      },
      { id: 'n', text: 'Sin original', options: ['uno', 'dos'], answer: 'A', image: 'fig.png', label: '#5' },
    ],
  });
  const get = (id) => bilingual.questions.find((x) => x.id === id);
  assert.equal(bilingual.hasOriginal, true);
  assert.equal(bilingual.language, 'es');
  assert.equal(bilingual.originalLanguage, 'en');

  const single = localizeQuestion(get('s'), true);
  assert.equal(single.text, 'Single');
  assert.deepEqual(single.options, ['one', 'two']);
  assert.deepEqual(single.answer, [1]);
  assert.equal(grade(single, [1]).correct, true);
  assert.equal(localizeQuestion(get('s'), false), get('s'));

  const yesno = localizeQuestion(get('y'), true);
  assert.equal(yesno.text, 'Sí/No'); // sin texto original se conserva el traducido
  assert.deepEqual(yesno.statements, [{ text: 'a-en', answer: true }]);

  assert.deepEqual(localizeQuestion(get('o'), true).items, ['x-en', 'y-en']);

  const match = localizeQuestion(get('m'), true);
  assert.deepEqual(match.items, [
    { text: 'i1-en', options: ['o1', 'o2'], answer: 1 },
    { text: 'i2-en', options: ['p1-en', 'p2-en'], answer: 0 },
  ]);
  assert.equal(match.images.length, 1);
  assert.deepEqual(get('m').images, []);

  assert.equal(get('n').original, null);
  assert.deepEqual(get('n').images, ['fig.png']);
  assert.equal(get('n').label, '#5');
  assert.equal(localizeQuestion(get('n'), true), get('n'));

  assert.equal(localizeCase(bilingual.caseStudies[0], true).content, 'Scenario');
  assert.equal(localizeCase(bilingual.caseStudies[0], true).title, 'Caso');
  assert.equal(localizeCase(bilingual.caseStudies[0], false).content, 'Escenario');
});

test('original: rechaza traducciones con distinto número de elementos', () => {
  const bad = (question) => () => validateBank({ title: 't', questions: [question] });
  assert.throws(bad({ text: 'p', options: ['a', 'b'], answer: 0, original: { options: ['a'] } }), /original\.options/);
  assert.throws(bad({ type: 'order', text: 'p', items: ['a', 'b'], original: { items: ['a', 'b', 'c'] } }), /original\.items/);
  assert.throws(bad({ type: 'yesno', text: 'p', statements: [{ text: 's', answer: true }], original: { statements: [] } }), /original\.statements/);
  assert.throws(bad({ text: 'p', options: ['a', 'b'], answer: 0, original: 'texto' }), /debe ser un objeto/);
  assert.equal(validateBank({ title: 't', questions: [{ text: 'p', options: ['a', 'b'], answer: 0 }] }).hasOriginal, false);
});

test('tipos de pregunta: se deducen del tipo, de "format" y del caso de estudio, y sirven de filtro', () => {
  assert.deepEqual(questionKinds(q('a')), ['Respuesta única']);
  assert.deepEqual(questionKinds(q('c')), ['Sí / No']);
  assert.deepEqual(questionKinds(q('f')), ['Respuesta única', 'Caso de estudio']);
  assert.deepEqual(bankKinds(bank), [
    { label: 'Respuesta única', count: 3 },
    { label: 'Respuesta múltiple', count: 1 },
    { label: 'Sí / No', count: 1 },
    { label: 'Ordenar', count: 1 },
    { label: 'Emparejar', count: 1 },
    { label: 'Caso de estudio', count: 2 },
  ]);
  assert.deepEqual(selectQuestions(bank, { kinds: ['Sí / No', 'Ordenar'] }).map((x) => x.id), ['c', 'd']);
  assert.deepEqual(selectQuestions(bank, { kinds: ['Caso de estudio'] }).map((x) => x.id), ['f', 'g']);
  assert.deepEqual(selectQuestions(bank, { kinds: ['Caso de estudio'], topics: ['T1'] }).map((x) => x.id), []);
  assert.equal(selectQuestions(bank, { kinds: [] }).length, 7);

  const custom = validateBank({
    title: 't',
    questions: [
      { id: 'dd', type: 'match', format: 'Arrastrar y soltar', text: 'p', options: ['a', 'b'], items: [{ text: 'i', answer: 0 }] },
      { id: 'yn', format: 'Sí / No', text: 'p', options: ['Sí', 'No'], answer: 'A' },
      { id: 'hs', type: 'match', format: 'Desplegables', text: 'p', options: ['a', 'b'], items: [{ text: 'i', answer: 0 }] },
    ],
  });
  assert.deepEqual(bankKinds(custom).map((k) => k.label), ['Sí / No', 'Desplegables', 'Arrastrar y soltar']);
  assert.deepEqual(selectQuestions(custom, { kinds: ['Arrastrar y soltar'] }).map((x) => x.id), ['dd']);
});
