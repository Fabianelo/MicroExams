// Utilidades de interfaz. Todo el contenido se inserta como texto (nunca como
// HTML), de modo que un banco importado no puede inyectar código en la página.

const SVG_NS = 'http://www.w3.org/2000/svg';
const BLOCKED_PROPS = new Set(['innerHTML', 'outerHTML', 'srcdoc']);

function append(parent, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false || child === true) continue;
    if (Array.isArray(child)) append(parent, child);
    else parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Crea un elemento HTML: h('button', { class: 'btn', onclick }, 'Texto'). */
export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === null || value === undefined || value === false || BLOCKED_PROPS.has(key)) continue;
    if (key === 'class') el.className = value;
    else if (key === 'for') el.htmlFor = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value);
    else if (key in el) el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

function svg(tag, attrs, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs ?? {})) el.setAttribute(key, value);
  append(el, children);
  return el;
}

const ICONS = {
  back: 'M15 18l-6-6 6-6',
  close: 'M18 6L6 18M6 6l12 12',
  check: 'M20 6L9 17l-5-5',
  flag: 'M5 21V4h12l-2 4 2 4H5',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  clock: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18zM12 7v5l3 2',
  chevron: 'M9 6l6 6-6 6',
  upload: 'M12 16V4m0 0L8 8m4-4l4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  doc: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h6',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  play: 'M7 4l13 8-13 8z',
};

export function icon(name, className = '') {
  return svg(
    'svg',
    {
      class: `icon ${className}`.trim(),
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
    },
    svg('path', { d: ICONS[name] ?? '' }),
  );
}

/** Anillo de porcentaje para la pantalla de resultados. */
export function ring(percent, className = '') {
  const r = 52;
  const length = 2 * Math.PI * r;
  const filled = (Math.max(0, Math.min(100, percent)) / 100) * length;
  return svg(
    'svg',
    { class: `ring ${className}`.trim(), viewBox: '0 0 120 120', 'aria-hidden': 'true' },
    svg('circle', { class: 'ring__track', cx: 60, cy: 60, r, fill: 'none', 'stroke-width': 10 }),
    svg('circle', {
      class: 'ring__value',
      cx: 60,
      cy: 60,
      r,
      fill: 'none',
      'stroke-width': 10,
      'stroke-linecap': 'round',
      'stroke-dasharray': `${filled} ${length}`,
      transform: 'rotate(-90 60 60)',
    }),
  );
}

/** Texto en línea con `código` entre acentos graves. */
export function renderInline(text) {
  return String(text ?? '')
    .split(/`([^`\n]+)`/)
    .map((part, i) => (i % 2 ? h('code', null, part) : part))
    .filter((part) => part !== '');
}

/** Texto con párrafos (línea en blanco) y bloques de código entre ```. */
export function renderText(text) {
  const frag = document.createDocumentFragment();
  String(text ?? '')
    .split('```')
    .forEach((part, i) => {
      if (i % 2) {
        const code = part.replace(/^[\w-]*\n/, '').replace(/\n$/, '');
        frag.append(h('pre', { class: 'code' }, code));
        return;
      }
      for (const para of part.split(/\n\s*\n/)) {
        const t = para.trim();
        if (t) frag.append(h('p', null, renderInline(t)));
      }
    });
  return frag;
}

/** Redibuja un contenedor conservando el foco del control marcado con data-key. */
export function redraw(container, nodes) {
  const key = container.contains(document.activeElement) ? document.activeElement.dataset?.key : null;
  container.replaceChildren(...nodes.flat(Infinity).filter((n) => n instanceof Node));
  if (key) container.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
}

export function progressBar(percent, className = '') {
  const fill = h('div', { class: 'bar__fill' });
  fill.style.width = `${Math.max(0, Math.min(100, percent))}%`;
  return h('div', { class: `bar ${className}`.trim() }, fill);
}

/** Conmutador entre la traducción y el idioma original de un banco. */
export function languageToggle(bank, showOriginal, onChange) {
  const button = (code, original) =>
    h(
      'button',
      {
        type: 'button',
        class: `seg__btn${showOriginal === original ? ' is-selected' : ''}`,
        'aria-pressed': String(showOriginal === original),
        lang: code,
        dataset: { key: `lang-${code}` },
        onclick: () => showOriginal !== original && onChange(original),
      },
      code.toUpperCase(),
    );
  return h(
    'div',
    { class: 'seg seg--small', role: 'group', 'aria-label': 'Idioma de las preguntas' },
    button(bank.language, false),
    button(bank.originalLanguage, true),
  );
}

/* ---------- diálogos ---------- */

export function openSheet({ title, content, actions }) {
  const dlg = h('dialog', { class: 'sheet' });
  const close = () => dlg.close();
  dlg.append(
    h(
      'div',
      { class: 'sheet__panel' },
      h(
        'header',
        { class: 'sheet__head' },
        h('h2', null, title),
        h('button', { type: 'button', class: 'iconbtn', 'aria-label': 'Cerrar', onclick: close }, icon('close')),
      ),
      h('div', { class: 'sheet__body' }, content),
      actions ? h('footer', { class: 'sheet__actions' }, actions) : null,
    ),
  );
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) close(); // toque fuera del panel
  });
  dlg.addEventListener('close', () => dlg.remove());
  document.body.append(dlg);
  dlg.showModal();
  return dlg;
}

export function confirmDialog({ title, message, okLabel = 'Aceptar', cancelLabel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const dlg = openSheet({
      title,
      content: h('p', null, message),
      actions: [
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => dlg.close() }, cancelLabel),
        h(
          'button',
          {
            type: 'button',
            class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`,
            onclick: () => {
              answer = true;
              dlg.close();
            },
          },
          okLabel,
        ),
      ],
    });
    dlg.addEventListener('close', () => resolve(answer));
  });
}

export function closeDialogs() {
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
}

let toastTimer = null;

export function toast(message, kind = 'info') {
  document.querySelector('.toast')?.remove();
  clearTimeout(toastTimer);
  const el = h('div', { class: `toast toast--${kind}`, role: 'status' }, message);
  document.body.append(el);
  toastTimer = setTimeout(() => el.remove(), kind === 'error' ? 7000 : 3500);
}

/* ---------- formato y navegación ---------- */

export function formatTime(totalSeconds) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return hh ? `${hh}:${String(mm).padStart(2, '0')}:${ss}` : `${mm}:${ss}`;
}

const dateFormat = new Intl.DateTimeFormat('es', { dateStyle: 'medium', timeStyle: 'short' });
export const formatDate = (ts) => dateFormat.format(new Date(ts));

export function navigate(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

export const bankHash = (id) => `#/banco/${encodeURIComponent(id)}`;
export const sessionHash = (id) => `#/test/${encodeURIComponent(id)}`;
