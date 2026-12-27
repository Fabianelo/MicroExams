// Tarjeta de un test en curso: se toca para continuarlo y tiene un botón para descartarlo.

import { deleteSession } from '../store.js';
import { confirmDialog, formatDate, h, icon, progressBar, sessionHash } from '../ui.js';

/** Preguntas ya contestadas (examen) o comprobadas (práctica). */
function answeredCount(session) {
  const exam = session.mode === 'exam';
  return session.items.filter((item) => (exam ? item.response.some((value) => value !== null) : item.checked)).length;
}

/**
 * @param session  test en curso
 * @param bank     banco al que pertenece
 * @param onDiscard  se llama después de descartar el test
 * @param showBank  muestra el título del banco (innecesario dentro del propio banco)
 */
export function sessionCard(session, bank, onDiscard, { showBank = true } = {}) {
  const done = answeredCount(session);
  const total = session.items.length;
  const kind = session.mode === 'exam' ? 'Examen' : 'Práctica';
  return h(
    'section',
    { class: 'card card--accent card--session' },
    h(
      'a',
      { class: 'card__main', href: sessionHash(session.id), dataset: { key: `resume-${session.id}` }, 'aria-label': `Continuar: ${kind}, ${bank.title}` },
      h('p', { class: 'eyebrow' }, showBank ? `${kind} en curso` : kind),
      showBank ? h('h3', { class: 'card__title' }, bank.title) : null,
      h('p', { class: 'muted' }, `${done} de ${total} respondidas · ${formatDate(session.updatedAt ?? session.createdAt)}`),
      progressBar(total ? (done / total) * 100 : 0),
    ),
    h(
      'div',
      { class: 'card__actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'iconbtn',
          'aria-label': 'Descartar test',
          dataset: { key: `discard-${session.id}` },
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'Descartar test',
              message: `Se perderán las respuestas de este test de «${bank.title}».`,
              okLabel: 'Descartar',
              danger: true,
            });
            if (ok) {
              deleteSession(session.id);
              onDiscard();
            }
          },
        },
        icon('trash'),
      ),
      icon('chevron', 'card__chevron'),
    ),
  );
}
