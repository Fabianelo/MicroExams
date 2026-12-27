// Resultado del último test: nota, desglose por tema y revisión de respuestas.

import { buildSession, localizeQuestion } from '../exam.js';
import { renderAnswer, renderFeedback, renderStatement } from '../question.js';
import { MAX_SESSIONS, getLastResult, getProgress, getShowOriginal, listSessions, loadBank, saveSession, setShowOriginal } from '../store.js';
import { bankHash, formatDate, formatTime, h, icon, languageToggle, navigate, progressBar, ring, sessionHash, toast } from '../ui.js';

export async function resultsView() {
  const el = h('div', { class: 'view' });
  const result = getLastResult();
  let bank = null;
  try {
    if (result) bank = await loadBank(result.session.bankId);
  } catch {
    bank = null;
  }
  if (!result || !bank) {
    navigate('#/');
    return { el };
  }

  const { session, summary } = result;
  const byId = new Map(bank.questions.map((q) => [q.id, q]));
  const items = new Map(session.items.map((it) => [it.qid, it]));
  const rows = summary.results.filter((r) => byId.has(r.qid));
  const failedIds = rows.filter((r) => !r.correct).map((r) => r.qid);
  let onlyFailed = false;
  let showOriginal = bank.hasOriginal && getShowOriginal();
  const openIds = new Set();

  const reviewList = h('div', { class: 'stack' });
  const toggleHolder = h('div', null);

  function drawToggle() {
    if (!bank.hasOriginal) return;
    toggleHolder.replaceChildren(
      languageToggle(bank, showOriginal, (value) => {
        showOriginal = value;
        setShowOriginal(value);
        drawToggle();
        drawReview();
      }),
    );
  }

  function reviewRow(r, number) {
    const q = localizeQuestion(byId.get(r.qid), showOriginal);
    const item = items.get(r.qid);
    const body = h('div', { class: 'review__body' });
    const details = h(
      'details',
      { class: `review ${r.correct ? 'review--ok' : 'review--ko'}` },
      h(
        'summary',
        null,
        h('span', { class: `mark ${r.correct ? 'mark--ok' : 'mark--ko'}` }, icon(r.correct ? 'check' : 'close')),
        h('span', { class: 'review__title' }, `${number}. ${q.text.replace(/\s+/g, ' ')}`),
        icon('down', 'review__chevron'),
      ),
      body,
    );
    // El contenido se dibuja la primera vez que se despliega.
    const fill = () => {
      if (body.hasChildNodes()) return;
      body.append(...renderStatement(q).flat().filter(Boolean), renderAnswer(q, item, { revealed: true }), renderFeedback(q, item));
    };
    details.addEventListener('toggle', () => {
      if (details.open) {
        openIds.add(r.qid);
        fill();
      } else {
        openIds.delete(r.qid);
      }
    });
    if (openIds.has(r.qid)) {
      fill();
      details.open = true;
    }
    return details;
  }

  function drawReview() {
    const visible = rows.map((r, i) => [r, i + 1]).filter(([r]) => !onlyFailed || !r.correct);
    reviewList.replaceChildren(
      ...(visible.length ? visible.map(([r, n]) => reviewRow(r, n)) : [h('p', { class: 'empty' }, 'No hay preguntas falladas.')]),
    );
  }

  const filterBtn = (label, value) => {
    const btn = h(
      'button',
      {
        type: 'button',
        class: `seg__btn${onlyFailed === value ? ' is-selected' : ''}`,
        'aria-pressed': String(onlyFailed === value),
        onclick: () => {
          onlyFailed = value;
          for (const b of btn.parentElement.children) {
            const on = b === btn;
            b.classList.toggle('is-selected', on);
            b.setAttribute('aria-pressed', String(on));
          }
          drawReview();
        },
      },
      label,
    );
    return btn;
  };

  const retryFailed = () => {
    if (listSessions().length >= MAX_SESSIONS) {
      toast(`Ya tienes ${MAX_SESSIONS} tests en curso. Termina o descarta alguno para empezar otro.`, 'error');
      return;
    }
    const retry = buildSession(bank, { mode: 'practice', ids: failedIds, shuffleQuestions: true }, getProgress(bank.id));
    saveSession(retry);
    navigate(sessionHash(retry.id));
  };

  el.append(
    h('header', { class: 'topbar' }, h('a', { class: 'iconbtn', href: '#/', 'aria-label': 'Inicio' }, icon('back')), h('h1', null, 'Resultado')),
    h(
      'main',
      { class: 'content' },
      h(
        'section',
        { class: `result ${summary.passed ? 'result--ok' : 'result--ko'}` },
        h('div', { class: 'result__ring' }, ring(summary.percent), h('strong', { class: 'result__percent' }, `${summary.percent}%`)),
        h('h2', null, summary.passed ? 'Aprobado' : 'No aprobado'),
        h('p', { class: 'muted' }, `${bank.title} · ${session.mode === 'exam' ? 'Examen' : 'Práctica'}`),
        h(
          'p',
          { class: 'meta meta--center' },
          h('span', null, `${summary.correct} de ${summary.total} correctas`),
          h('span', null, `Tiempo ${formatTime(session.elapsedSec || 0)}`),
          h('span', null, `Mínimo ${bank.passPercent}%`),
        ),
        h('p', { class: 'muted small' }, formatDate(result.date)),
      ),

      summary.byTopic.length > 1
        ? [
            h('h2', { class: 'section-title' }, 'Por tema'),
            h(
              'div',
              { class: 'card' },
              summary.byTopic.map((t) =>
                h(
                  'div',
                  { class: 'topic' },
                  h('div', { class: 'topic__head' }, h('span', null, t.topic), h('span', { class: 'muted' }, `${t.correct}/${t.total}`)),
                  progressBar((t.correct / t.total) * 100),
                ),
              ),
            ),
          ]
        : null,

      h('div', { class: 'qhead qhead--section' }, h('h2', { class: 'section-title' }, 'Revisión'), toggleHolder),
      h('div', { class: 'seg seg--full', role: 'group', 'aria-label': 'Filtro de revisión' }, filterBtn(`Todas (${rows.length})`, false), filterBtn(`Falladas (${failedIds.length})`, true)),
      reviewList,
    ),
    h(
      'footer',
      { class: 'actionbar' },
      h('a', { class: 'btn btn--secondary', href: bankHash(bank.id) }, 'Nuevo test'),
      failedIds.length
        ? h('button', { type: 'button', class: 'btn btn--primary btn--grow', onclick: retryFailed }, `Repasar falladas (${failedIds.length})`)
        : h('a', { class: 'btn btn--primary btn--grow', href: '#/' }, 'Inicio'),
    ),
  );
  drawToggle();
  drawReview();
  return { el };
}
