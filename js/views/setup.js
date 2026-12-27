// Configuración de un test: modo, filtros, número de preguntas y tiempo.

import { NO_TOPIC, bankKinds, buildSession, progressStats, selectQuestions } from '../exam.js';
import {
  MAX_SESSIONS,
  clearProgress,
  deleteBank,
  getHistory,
  getOptions,
  getProgress,
  listSessions,
  loadBank,
  saveOptions,
  saveSession,
} from '../store.js';
import { confirmDialog, formatDate, h, icon, navigate, redraw, sessionHash, toast } from '../ui.js';
import { sessionCard } from './session-card.js';

const COUNT_CHOICES = [10, 20, 30, 50];
const MINUTES_PER_QUESTION = 1.5;
const MINUTES_STEP = 5;

const DEFAULTS = {
  mode: 'practice',
  filter: 'all',
  topics: [],
  kinds: [],
  count: 20,
  shuffleQuestions: true,
  shuffleOptions: true,
  timed: true,
  minutes: null,
};

function segmented(label, value, choices, onPick) {
  return h(
    'div',
    { class: 'seg seg--full', role: 'group', 'aria-label': label },
    choices.map(([key, text, disabled]) =>
      h(
        'button',
        {
          type: 'button',
          class: `seg__btn${value === key ? ' is-selected' : ''}`,
          'aria-pressed': String(value === key),
          disabled,
          dataset: { key: `${label}-${key}` },
          onclick: () => onPick(key),
        },
        text,
      ),
    ),
  );
}

/** Grupo de etiquetas de selección múltiple. Sin ninguna marcada no se filtra. */
function chipGroup(label, choices, selected, onChange, emptyHelp) {
  return [
    h('p', { class: 'label' }, label),
    h(
      'div',
      { class: 'chips', role: 'group', 'aria-label': label },
      choices.map(({ value, text }) => {
        const on = selected.includes(value);
        return h(
          'button',
          {
            type: 'button',
            class: `chipbtn${on ? ' is-selected' : ''}`,
            'aria-pressed': String(on),
            dataset: { key: `${label}-${value}` },
            onclick: () => onChange(on ? selected.filter((v) => v !== value) : [...selected, value]),
          },
          text,
        );
      }),
    ),
    h('p', { class: 'help help--chips' }, selected.length ? 'Solo lo marcado.' : emptyHelp),
  ];
}

function toggle(label, checked, key, onToggle) {
  return h(
    'label',
    { class: 'toggle' },
    h('span', null, label),
    h('input', { type: 'checkbox', checked, dataset: { key }, onchange: (e) => onToggle(e.target.checked) }),
  );
}

export async function setupView(bankId) {
  const el = h('div', { class: 'view' });
  let bank;
  try {
    bank = await loadBank(bankId);
  } catch (err) {
    el.append(
      h('header', { class: 'topbar' }, h('a', { class: 'iconbtn', href: '#/', 'aria-label': 'Volver' }, icon('back')), h('h1', null, 'Banco no disponible')),
      h('main', { class: 'content' }, h('p', { class: 'empty pre' }, err.message)),
    );
    return { el };
  }

  const topics = [...new Set(bank.questions.map((q) => q.topic || NO_TOPIC))].sort((a, b) => a.localeCompare(b, 'es'));
  const opts = { ...DEFAULTS, ...getOptions(bank.id) };
  opts.topics = opts.topics.filter((t) => topics.includes(t));
  const kinds = bankKinds(bank);
  opts.kinds = opts.kinds.filter((k) => kinds.some((kind) => kind.label === k));

  const body = h('main', { class: 'content' });
  const footer = h('footer', { class: 'actionbar' });

  function update(patch) {
    Object.assign(opts, patch);
    saveOptions(bank.id, opts);
    draw();
  }

  function draw() {
    const progress = getProgress(bank.id);
    const stats = progressStats(bank, progress);
    const available = selectQuestions(bank, opts, progress).length;
    const count = opts.count > 0 ? Math.min(opts.count, available) : available;
    const exam = opts.mode === 'exam';
    const minutes = opts.minutes ?? bank.timeLimitMinutes ?? Math.max(MINUTES_STEP, Math.ceil((count * MINUTES_PER_QUESTION) / MINUTES_STEP) * MINUTES_STEP);
    const history = getHistory(bank.id).slice(0, 5);

    const sessions = listSessions().filter((session) => session.bankId === bank.id);

    const start = () => {
      if (listSessions().length >= MAX_SESSIONS) {
        toast(`Ya tienes ${MAX_SESSIONS} tests en curso. Termina o descarta alguno para empezar otro.`, 'error');
        return;
      }
      const session = buildSession(bank, { ...opts, count, timeLimitMinutes: exam && opts.timed ? minutes : null }, progress);
      if (!saveSession(session)) {
        toast('No se pudo guardar el test en el dispositivo.', 'error');
        return;
      }
      navigate(sessionHash(session.id));
    };

    redraw(body, [
      bank.description ? h('p', { class: 'muted' }, bank.description) : null,
      h(
        'div',
        { class: 'stats' },
        h('div', { class: 'stat' }, h('strong', null, `${stats.seen}/${stats.total}`), h('span', null, 'Vistas')),
        h('div', { class: 'stat' }, h('strong', null, stats.accuracy === null ? '–' : `${stats.accuracy}%`), h('span', null, 'Acierto')),
        h('div', { class: 'stat' }, h('strong', null, String(stats.failed)), h('span', null, 'Falladas')),
      ),

      sessions.length
        ? [
            h('h2', { class: 'section-title' }, sessions.length === 1 ? 'Test en curso' : `Tests en curso (${sessions.length})`),
            h('div', { class: 'stack' }, sessions.map((session) => sessionCard(session, bank, draw, { showBank: false }))),
          ]
        : null,

      h('h2', { class: 'section-title' }, sessions.length ? 'Nuevo test' : 'Modo'),
      segmented('Modo', opts.mode, [
        ['practice', 'Práctica'],
        ['exam', 'Examen'],
      ], (mode) => update({ mode })),
      h(
        'p',
        { class: 'help' },
        exam
          ? 'Sin corrección hasta el final, con cronómetro y nota. Como en el examen real.'
          : 'Corrección y explicación después de cada pregunta.',
      ),

      h('h2', { class: 'section-title' }, 'Preguntas'),
      segmented('Filtro', opts.filter, [
        ['all', 'Todas'],
        ['unseen', 'No vistas', stats.seen === stats.total],
        ['failed', 'Falladas', stats.failed === 0],
      ], (filter) => update({ filter })),

      topics.length > 1
        ? chipGroup(
            'Temas',
            topics.map((topic) => ({ value: topic, text: topic })),
            opts.topics,
            (values) => update({ topics: values }),
            'Todos los temas. Toca para filtrar.',
          )
        : null,
      kinds.length > 1
        ? chipGroup(
            'Tipos de pregunta',
            kinds.map((kind) => ({ value: kind.label, text: `${kind.label} (${kind.count})` })),
            opts.kinds,
            (values) => update({ kinds: values }),
            'Todos los tipos. Toca para filtrar.',
          )
        : null,

      h('h2', { class: 'section-title' }, 'Cantidad'),
      segmented('Cantidad', opts.count > 0 && opts.count < available ? opts.count : 0, [
        ...COUNT_CHOICES.filter((n) => n < available).map((n) => [n, String(n)]),
        [0, `Todas (${available})`],
      ], (n) => update({ count: n })),

      h('h2', { class: 'section-title' }, 'Opciones'),
      h(
        'div',
        { class: 'card card--flush' },
        toggle('Barajar preguntas', opts.shuffleQuestions, 'shuffle-q', (v) => update({ shuffleQuestions: v })),
        toggle('Barajar respuestas', opts.shuffleOptions, 'shuffle-o', (v) => update({ shuffleOptions: v })),
        exam ? toggle('Límite de tiempo', opts.timed, 'timed', (v) => update({ timed: v })) : null,
        exam && opts.timed
          ? h(
              'div',
              { class: 'toggle' },
              h('span', null, 'Minutos'),
              h(
                'span',
                { class: 'stepper' },
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'iconbtn iconbtn--small',
                    'aria-label': 'Menos tiempo',
                    disabled: minutes <= MINUTES_STEP,
                    dataset: { key: 'min-less' },
                    onclick: () => update({ minutes: Math.max(MINUTES_STEP, minutes - MINUTES_STEP) }),
                  },
                  icon('minus'),
                ),
                h('output', { class: 'stepper__value' }, String(minutes)),
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'iconbtn iconbtn--small',
                    'aria-label': 'Más tiempo',
                    dataset: { key: 'min-more' },
                    onclick: () => update({ minutes: minutes + MINUTES_STEP }),
                  },
                  icon('plus'),
                ),
              ),
            )
          : null,
      ),

      history.length
        ? [
            h('h2', { class: 'section-title' }, 'Últimos intentos'),
            h(
              'ul',
              { class: 'history' },
              history.map((entry) =>
                h(
                  'li',
                  null,
                  h('span', { class: `score ${entry.passed ? 'score--ok' : 'score--ko'}` }, `${entry.percent}%`),
                  h('span', null, `${entry.mode === 'exam' ? 'Examen' : 'Práctica'} · ${entry.correct}/${entry.total}`),
                  h('span', { class: 'muted' }, formatDate(entry.date)),
                ),
              ),
            ),
          ]
        : null,

      h(
        'div',
        { class: 'row row--end' },
        stats.seen
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn--ghost',
                dataset: { key: 'reset' },
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: 'Reiniciar progreso',
                    message: 'Se borrará el registro de preguntas vistas y falladas de este banco.',
                    okLabel: 'Reiniciar',
                    danger: true,
                  });
                  if (ok) {
                    clearProgress(bank.id);
                    update({ filter: 'all' });
                  }
                },
              },
              icon('refresh'),
              'Reiniciar progreso',
            )
          : null,
        bank.source === 'imported'
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn--ghost btn--danger-text',
                dataset: { key: 'delete' },
                onclick: async () => {
                  const ok = await confirmDialog({
                    title: 'Eliminar banco',
                    message: `Se eliminará "${bank.title}" de este dispositivo junto con su progreso.`,
                    okLabel: 'Eliminar',
                    danger: true,
                  });
                  if (ok) {
                    await deleteBank(bank.id);
                    navigate('#/');
                  }
                },
              },
              icon('trash'),
              'Eliminar banco',
            )
          : null,
      ),
    ]);

    redraw(footer, [
      h(
        'button',
        { type: 'button', class: 'btn btn--primary btn--block', disabled: count === 0, dataset: { key: 'start' }, onclick: start },
        icon('play'),
        count === 0 ? 'No hay preguntas con estos filtros' : `Empezar · ${count} ${count === 1 ? 'pregunta' : 'preguntas'}`,
      ),
    ]);
  }

  el.append(
    h('header', { class: 'topbar' }, h('a', { class: 'iconbtn', href: '#/', 'aria-label': 'Volver' }, icon('back')), h('h1', null, bank.title)),
    body,
    footer,
  );
  draw();
  return { el };
}
