// Arranque de la aplicación y enrutado por hash (#/, #/banco/<id>, #/test/<id>, #/resultado).

import { closeDialogs, h, navigate } from './ui.js';
import { homeView } from './views/home.js';
import { quizView } from './views/quiz.js';
import { resultsView } from './views/results.js';
import { setupView } from './views/setup.js';

const ROUTES = [
  [/^#?\/?$/, homeView],
  [/^#\/banco\/([^/]+)$/, setupView],
  [/^#\/test(?:\/([^/]+))?$/, quizView],
  [/^#\/resultado$/, resultsView],
];

const root = document.getElementById('app');
let cleanup = null;
let current = 0;

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function route() {
  const ticket = ++current;
  cleanup?.();
  cleanup = null;
  closeDialogs();

  const hash = location.hash;
  for (const [pattern, view] of ROUTES) {
    const match = hash.match(pattern);
    if (!match) continue;
    try {
      const result = await view(...match.slice(1).map((part) => (part === undefined ? part : safeDecode(part))));
      if (ticket !== current) {
        result.cleanup?.(); // se navegó a otra pantalla mientras cargaba
        return;
      }
      cleanup = result.cleanup ?? null;
      root.replaceChildren(result.el);
      window.scrollTo(0, 0);
    } catch (err) {
      console.error(err);
      if (ticket !== current) return;
      root.replaceChildren(
        h(
          'main',
          { class: 'content' },
          h('p', { class: 'empty' }, 'Se ha producido un error inesperado.'),
          h('a', { class: 'btn btn--primary', href: '#/' }, 'Volver al inicio'),
        ),
      );
    }
    return;
  }
  navigate('#/');
}

window.addEventListener('hashchange', route);
route();

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Service worker no registrado:', err));
}
