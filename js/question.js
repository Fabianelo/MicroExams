// Dibuja la zona de respuesta de una pregunta según su tipo.
// Los controles están pensados para el dedo: se toca, no se arrastra.

import { grade } from './exam.js';
import { imageUrl } from './store.js';
import { h, icon, redraw, renderInline, renderText } from './ui.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function questionHint(q) {
  switch (q.type) {
    case 'single':
      return 'Elige una respuesta.';
    case 'multiple':
      return `Elige ${q.answer.length} respuestas.`;
    case 'yesno':
      return 'Indica Sí o No para cada afirmación.';
    case 'order':
      return q.answer.length < q.items.length
        ? `Selecciona ${q.answer.length} elementos en el orden correcto.`
        : 'Coloca los elementos en el orden correcto.';
    case 'match':
      return 'Selecciona la opción correcta para cada elemento.';
    default:
      return '';
  }
}

function mark(ok) {
  return h(
    'span',
    { class: `mark ${ok ? 'mark--ok' : 'mark--ko'}` },
    icon(ok ? 'check' : 'close'),
    h('span', { class: 'sr-only' }, ok ? ' (correcta)' : ' (incorrecta)'),
  );
}

/** Enunciado: texto, imagen opcional e indicación del tipo de respuesta. */
export function renderStatement(q) {
  return [
    h('div', { class: 'question__text' }, renderText(q.text)),
    q.images.map((image) => h('img', { class: 'question__image', src: imageUrl(image), alt: 'Imagen de la pregunta', loading: 'lazy' })),
    h('p', { class: 'question__hint' }, questionHint(q)),
  ];
}

/**
 * Zona de respuesta. `item.response` se modifica directamente y se avisa con
 * `onChange`. Con `revealed` se muestra la corrección y no se puede editar.
 */
export function renderAnswer(q, item, { revealed = false, onChange } = {}) {
  const box = h('div', { class: `answer answer--${q.type}` });
  const readOnly = revealed || !onChange;
  const changed = () => {
    draw();
    onChange?.();
  };

  function choice() {
    const single = q.type === 'single';
    const order = item.order ?? q.options.map((_, i) => i);
    return h(
      'div',
      { class: 'options', role: single ? 'radiogroup' : 'group' },
      order.map((idx, pos) => {
        const selected = item.response.includes(idx);
        const right = q.answer.includes(idx);
        const state = !revealed ? '' : right ? ' is-correct' : selected ? ' is-wrong' : '';
        return h(
          'button',
          {
            type: 'button',
            class: `option${selected ? ' is-selected' : ''}${state}`,
            role: single ? 'radio' : 'checkbox',
            'aria-checked': String(selected),
            disabled: readOnly,
            dataset: { key: `o${idx}` },
            onclick: () => {
              if (single) item.response = [idx];
              else if (selected) item.response = item.response.filter((v) => v !== idx);
              else item.response = [...item.response, idx];
              changed();
            },
          },
          h('span', { class: 'option__key' }, LETTERS[pos] ?? String(pos + 1)),
          h('span', { class: 'option__text' }, renderInline(q.options[idx])),
          revealed && (right || selected) ? mark(right) : null,
        );
      }),
    );
  }

  function yesno() {
    return q.statements.map((st, i) => {
      const value = item.response[i];
      const button = (label, v) => {
        const selected = value === v;
        const right = st.answer === v;
        const state = !revealed ? '' : right ? ' is-correct' : selected ? ' is-wrong' : '';
        return h(
          'button',
          {
            type: 'button',
            class: `seg__btn${selected ? ' is-selected' : ''}${state}`,
            'aria-pressed': String(selected),
            disabled: readOnly,
            dataset: { key: `s${i}${v ? 'y' : 'n'}` },
            onclick: () => {
              item.response[i] = v;
              changed();
            },
          },
          label,
          revealed && (right || selected) ? mark(right) : null,
        );
      };
      return h(
        'div',
        { class: 'statement' },
        h('p', { class: 'statement__text' }, renderInline(st.text)),
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Respuesta' }, button('Sí', true), button('No', false)),
      );
    });
  }

  function order() {
    const chosen = item.response;
    const pool = (item.order ?? q.items.map((_, i) => i)).filter((i) => !chosen.includes(i));
    const full = chosen.length >= q.answer.length;
    const move = (from, to) => {
      const next = [...chosen];
      next.splice(to, 0, ...next.splice(from, 1));
      item.response = next;
      changed();
    };
    const control = (name, label, key, disabled, onclick) =>
      h('button', { type: 'button', class: 'iconbtn iconbtn--small', 'aria-label': label, disabled, dataset: { key }, onclick }, icon(name));

    const list = chosen.length
      ? h(
          'ol',
          { class: 'order__list' },
          chosen.map((idx, pos) => {
            const ok = q.answer[pos] === idx;
            return h(
              'li',
              { class: `order__item${revealed ? (ok ? ' is-correct' : ' is-wrong') : ''}` },
              h('span', { class: 'order__num' }, pos + 1),
              h('span', { class: 'order__text' }, renderInline(q.items[idx])),
              revealed
                ? mark(ok)
                : readOnly
                  ? null
                  : h(
                      'span',
                      { class: 'order__controls' },
                      control('up', 'Subir', `u${idx}`, pos === 0, () => move(pos, pos - 1)),
                      control('down', 'Bajar', `d${idx}`, pos === chosen.length - 1, () => move(pos, pos + 1)),
                      control('close', 'Quitar', `x${idx}`, false, () => {
                        item.response = chosen.filter((v) => v !== idx);
                        changed();
                      }),
                    ),
            );
          }),
        )
      : h('p', { class: 'order__empty' }, readOnly ? 'Sin respuesta.' : 'Toca los elementos de abajo para añadirlos en orden.');

    const available =
      pool.length && !readOnly
        ? [
            h('p', { class: 'label' }, 'Elementos disponibles'),
            h(
              'div',
              { class: 'order__pool' },
              pool.map((idx) =>
                h(
                  'button',
                  {
                    type: 'button',
                    class: 'pool__item',
                    disabled: full,
                    dataset: { key: `p${idx}` },
                    onclick: () => {
                      item.response = [...chosen, idx];
                      changed();
                    },
                  },
                  icon('plus'),
                  h('span', null, renderInline(q.items[idx])),
                ),
              ),
            ),
          ]
        : null;

    const solution =
      revealed && !grade(q, chosen).correct
        ? [
            h('p', { class: 'label' }, 'Orden correcto'),
            h('ol', { class: 'order__solution' }, q.answer.map((idx) => h('li', null, renderInline(q.items[idx])))),
          ]
        : null;

    return [h('p', { class: 'label' }, 'Tu respuesta'), list, available, solution];
  }

  function match() {
    return q.items.map((it, i) => {
      const value = item.response[i];
      const ok = value === it.answer;
      return h(
        'label',
        { class: `match__row${revealed ? (ok ? ' is-correct' : ' is-wrong') : ''}` },
        h('span', { class: 'match__text' }, renderInline(it.text)),
        h(
          'span',
          { class: 'match__field' },
          h(
            'select',
            {
              class: 'select',
              disabled: readOnly,
              dataset: { key: `m${i}` },
              onchange: (e) => {
                item.response[i] = e.target.value === '' ? null : Number(e.target.value);
                changed();
              },
            },
            h('option', { value: '', selected: !Number.isInteger(value) }, 'Selecciona…'),
            it.options.map((opt, oi) => h('option', { value: String(oi), selected: value === oi }, opt)),
          ),
          revealed ? mark(ok) : null,
        ),
        revealed && !ok ? h('span', { class: 'match__fix' }, 'Correcta: ', h('strong', null, it.options[it.answer])) : null,
      );
    });
  }

  const builders = { single: choice, multiple: choice, yesno, order, match };
  function draw() {
    redraw(box, [builders[q.type]()]);
  }
  draw();
  return box;
}

/** Cuadro con el veredicto, la explicación y la referencia. */
export function renderFeedback(q, item) {
  const g = grade(q, item.response);
  const partial = !g.correct && g.points > 0;
  const title = g.correct ? 'Correcto' : partial ? `Parcialmente correcto (${g.points} de ${g.max})` : 'Incorrecto';
  return h(
    'section',
    { class: `feedback ${g.correct ? 'feedback--ok' : 'feedback--ko'}`, 'aria-live': 'polite' },
    h('h3', { class: 'feedback__title' }, icon(g.correct ? 'check' : 'close'), title),
    q.explanation ? h('div', { class: 'feedback__text' }, renderText(q.explanation)) : null,
    q.reference
      ? h('a', { class: 'feedback__link', href: q.reference, target: '_blank', rel: 'noopener noreferrer' }, 'Ver referencia')
      : null,
  );
}
