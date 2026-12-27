// Pantalla del test: una pregunta por pantalla, navegación, cronómetro y cierre.

import { grade, isComplete, localizeCase, localizeQuestion, summarize } from '../exam.js';
import { renderAnswer, renderFeedback, renderStatement } from '../question.js';
import {
  addHistory,
  deleteSession,
  getSession,
  listSessions,
  getShowOriginal,
  loadBank,
  saveAnswer,
  saveLastResult,
  saveSession,
  setShowOriginal,
} from '../store.js';
import {
  bankHash,
  confirmDialog,
  formatTime,
  h,
  icon,
  languageToggle,
  navigate,
  openSheet,
  progressBar,
  renderText,
  toast,
} from '../ui.js';

const LOW_TIME_SEC = 300;

export async function quizView(id) {
  const el = h('div', { class: 'view view--quiz' });
  // Sin id (enlaces antiguos a #/test) se abre el test usado más recientemente.
  const session = id ? getSession(id) : (listSessions()[0] ?? null);
  if (!session) {
    navigate('#/');
    return { el };
  }
  let bank;
  try {
    bank = await loadBank(session.bankId);
  } catch {
    // No se borra el test: el banco puede faltar solo de forma temporal (sin conexión).
    toast('El banco de este test no está disponible ahora.', 'error');
    navigate('#/');
    return { el };
  }

  const byId = new Map(bank.questions.map((q) => [q.id, q]));
  const cases = new Map(bank.caseStudies.map((c) => [c.id, c]));
  session.items = session.items.filter((it) => byId.has(it.qid));
  if (!session.items.length) {
    deleteSession(session.id);
    navigate(bankHash(bank.id));
    return { el };
  }
  session.index = Math.min(Math.max(0, session.index | 0), session.items.length - 1);

  const exam = session.mode === 'exam';
  const total = session.items.length;
  let finished = false;
  let showOriginal = bank.hasOriginal && getShowOriginal();
  const setLanguage = (value) => {
    showOriginal = value;
    setShowOriginal(value);
    render();
  };

  /* ---------- cronómetro: solo cuenta con la app en primer plano ---------- */
  let baseElapsed = session.elapsedSec || 0;
  let runningSince = document.hidden ? null : Date.now();
  const elapsed = () => baseElapsed + (runningSince ? Math.floor((Date.now() - runningSince) / 1000) : 0);
  const persist = () => {
    if (finished) return;
    session.elapsedSec = elapsed();
    saveSession(session);
  };
  const onVisibility = () => {
    if (document.hidden) {
      baseElapsed = elapsed();
      runningSince = null;
      persist();
    } else if (!runningSince) {
      runningSince = Date.now();
    }
  };
  document.addEventListener('visibilitychange', onVisibility);

  const timerText = h('span', null, '');
  const timerEl = session.timeLimitSec ? h('span', { class: 'timer', role: 'timer' }, icon('clock'), timerText) : null;
  function tick() {
    if (!session.timeLimitSec || finished) return;
    const left = session.timeLimitSec - elapsed();
    timerText.textContent = formatTime(left);
    timerEl.classList.toggle('timer--low', left <= LOW_TIME_SEC);
    if (left <= 0) {
      toast('Se ha agotado el tiempo.', 'info');
      finish();
    }
  }
  const interval = setInterval(() => {
    tick();
    if (elapsed() % 10 === 0) persist();
  }, 1000);

  /* ---------- cierre ---------- */
  function finish() {
    if (finished) return;
    session.elapsedSec = elapsed();
    const summary = summarize(bank, session);
    finished = true;
    clearInterval(interval);
    deleteSession(session.id);
    if (!summary.total) {
      navigate(bankHash(bank.id));
      return;
    }
    if (exam) {
      // En práctica el progreso ya se guardó al comprobar cada pregunta.
      for (const r of summary.results) if (r.answered) saveAnswer(bank.id, r.qid, r.correct);
    }
    const date = Date.now();
    saveLastResult({ date, session, summary });
    addHistory(bank.id, {
      date,
      mode: session.mode,
      percent: summary.percent,
      correct: summary.correct,
      total: summary.total,
      passed: summary.passed,
    });
    navigate('#/resultado');
  }

  async function askFinish() {
    const pending = session.items.filter((it) => (exam ? !isComplete(byId.get(it.qid), it.response) : !it.checked)).length;
    const message = !pending
      ? 'Has respondido todas las preguntas.'
      : exam
        ? `Te quedan ${pending} preguntas sin responder; contarán como falladas.`
        : `Te quedan ${pending} preguntas sin comprobar; no contarán en el resultado.`;
    if (await confirmDialog({ title: 'Finalizar test', message, okLabel: 'Finalizar' })) finish();
  }

  /* ---------- navegación entre preguntas ---------- */
  function go(index) {
    session.index = Math.min(Math.max(0, index), total - 1);
    persist();
    render();
    window.scrollTo(0, 0);
  }

  function openNavigator() {
    const dlg = openSheet({
      title: 'Preguntas',
      content: [
        h(
          'div',
          { class: 'navgrid' },
          session.items.map((it, i) => {
            const q = byId.get(it.qid);
            let state = '';
            if (!exam && it.checked) state = grade(q, it.response).correct ? ' is-correct' : ' is-wrong';
            else if (isComplete(q, it.response)) state = ' is-answered';
            return h(
              'button',
              {
                type: 'button',
                class: `navgrid__btn${state}${i === session.index ? ' is-current' : ''}`,
                'aria-label': `Pregunta ${i + 1}${it.flagged ? ', marcada' : ''}`,
                onclick: () => {
                  dlg.close();
                  go(i);
                },
              },
              String(i + 1),
              it.flagged ? h('span', { class: 'navgrid__flag' }) : null,
            );
          }),
        ),
        h(
          'p',
          { class: 'legend' },
          h('span', { class: 'legend__dot is-answered' }),
          'Respondida',
          h('span', { class: 'legend__dot legend__dot--flag' }),
          'Marcada para revisar',
        ),
      ],
      actions: h(
        'button',
        {
          type: 'button',
          class: 'btn btn--primary btn--block',
          onclick: () => {
            dlg.close();
            askFinish();
          },
        },
        'Finalizar test',
      ),
    });
  }

  function openCase(study) {
    const body = h('div', { class: 'prose' });
    const draw = () => {
      const toggle = study.original
        ? languageToggle(bank, showOriginal, (value) => {
            setLanguage(value);
            draw();
          })
        : null;
      body.replaceChildren(...[toggle, renderText(localizeCase(study, showOriginal).content)].filter(Boolean));
    };
    draw();
    openSheet({ title: study.title, content: body });
  }

  /* ---------- dibujo ---------- */
  function render() {
    const i = session.index;
    const item = session.items[i];
    const q = byId.get(item.qid);
    const last = i === total - 1;
    const revealed = !exam && item.checked;
    const study = q.caseStudy ? cases.get(q.caseStudy) : null;
    const shown = localizeQuestion(q, showOriginal);
    const heading = [q.topic, q.label].filter(Boolean).join(' · ');

    const primary = h('button', { type: 'button', class: 'btn btn--primary btn--grow' });
    const setPrimary = () => {
      if (!exam && !item.checked) {
        primary.textContent = 'Comprobar';
        primary.disabled = !isComplete(q, item.response);
        primary.onclick = () => {
          item.checked = true;
          saveAnswer(bank.id, q.id, grade(q, item.response).correct);
          persist();
          render();
          el.querySelector('.feedback')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        };
      } else {
        primary.disabled = false;
        primary.textContent = last ? (exam ? 'Finalizar' : 'Ver resultado') : 'Siguiente';
        primary.onclick = () => (last ? (exam ? askFinish() : finish()) : go(i + 1));
      }
    };
    setPrimary();

    const flagBtn = h(
      'button',
      {
        type: 'button',
        class: `iconbtn${item.flagged ? ' is-on' : ''}`,
        'aria-label': 'Marcar para revisar',
        'aria-pressed': String(item.flagged),
        onclick: () => {
          item.flagged = !item.flagged;
          flagBtn.classList.toggle('is-on', item.flagged);
          flagBtn.setAttribute('aria-pressed', String(item.flagged));
          persist();
        },
      },
      icon('flag'),
    );

    el.replaceChildren(
      h(
        'header',
        { class: 'topbar' },
        h(
          'button',
          {
            type: 'button',
            class: 'iconbtn',
            'aria-label': 'Salir del test',
            onclick: () => {
              persist();
              toast('Test guardado. Puedes continuarlo desde el inicio.');
              navigate('#/');
            },
          },
          icon('close'),
        ),
        h('h1', null, timerEl ? `${i + 1} de ${total}` : `Pregunta ${i + 1} de ${total}`),
        timerEl,
        flagBtn,
        h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Ver todas las preguntas', onclick: openNavigator }, icon('grid')),
        progressBar(((i + 1) / total) * 100, 'bar--top'),
      ),
      h(
        'main',
        { class: 'content question' },
        heading || q.original
          ? h(
              'div',
              { class: 'qhead' },
              h('p', { class: 'eyebrow' }, heading),
              q.original ? languageToggle(bank, showOriginal, setLanguage) : null,
            )
          : null,
        study
          ? h('button', { type: 'button', class: 'casebtn', onclick: () => openCase(study) }, icon('doc'), h('span', null, 'Caso de estudio: ', h('strong', null, study.title)), icon('chevron'))
          : null,
        renderStatement(shown),
        renderAnswer(shown, item, {
          revealed,
          onChange: () => {
            persist();
            setPrimary();
          },
        }),
        revealed ? renderFeedback(q, item) : null,
      ),
      h(
        'footer',
        { class: 'actionbar' },
        h('button', { type: 'button', class: 'btn btn--secondary', disabled: i === 0, onclick: () => go(i - 1) }, icon('back'), 'Anterior'),
        primary,
      ),
    );
    tick();
  }

  render();
  return {
    el,
    cleanup: () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      persist();
    },
  };
}
