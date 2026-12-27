// Pantalla de inicio: tests en curso, bancos disponibles e importación.

import { progressStats, validateBank } from '../exam.js';
import { getProgress, hasImported, importBank, listBanks, listSessions } from '../store.js';
import { bankHash, confirmDialog, h, icon, progressBar, toast } from '../ui.js';
import { sessionCard } from './session-card.js';

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

function bankCard(bank) {
  if (bank.error) {
    return h(
      'div',
      { class: 'card card--error' },
      h('h3', { class: 'card__title' }, bank.title),
      h('p', { class: 'muted pre' }, bank.error),
    );
  }
  const stats = progressStats(bank, getProgress(bank.id));
  return h(
    'a',
    { class: 'card card--link', href: bankHash(bank.id) },
    h(
      'div',
      { class: 'card__main' },
      h('h3', { class: 'card__title' }, bank.title),
      bank.description ? h('p', { class: 'muted clamp' }, bank.description) : null,
      h(
        'p',
        { class: 'meta' },
        h('span', null, `${stats.total} preguntas`),
        h('span', null, `${stats.seen} vistas`),
        stats.accuracy === null ? null : h('span', null, `${stats.accuracy}% de acierto`),
        bank.source === 'imported' ? h('span', { class: 'chip' }, 'Importado') : null,
      ),
      progressBar(stats.total ? (stats.seen / stats.total) * 100 : 0),
    ),
    icon('chevron', 'card__chevron'),
  );
}

async function importFiles(files, refresh) {
  let imported = 0;
  for (const file of files) {
    try {
      if (file.size > MAX_IMPORT_BYTES) throw new Error('El archivo supera el tamaño máximo (25 MB).');
      let raw;
      try {
        raw = JSON.parse(await file.text());
      } catch {
        throw new Error('El archivo no es un JSON válido.');
      }
      const fallbackId = file.name.replace(/\.json$/i, '');
      const { id, title } = validateBank(raw, { fallbackId });
      if (await hasImported(id)) {
        const ok = await confirmDialog({
          title: 'Reemplazar banco',
          message: `Ya existe un banco importado con el id "${id}". Se sustituirá por "${title}" y se conservará el progreso.`,
          okLabel: 'Reemplazar',
        });
        if (!ok) continue;
      }
      const bank = await importBank(raw, fallbackId);
      imported++;
      toast(`Importado: ${bank.title} (${bank.questions.length} preguntas)`, 'ok');
    } catch (err) {
      toast(`${file.name}: ${err.message}`, 'error');
    }
  }
  if (imported) refresh();
}

export async function homeView() {
  const el = h('div', { class: 'view' });

  async function draw() {
    const banks = await listBanks();
    const bankOf = (session) => banks.find((bank) => bank.id === session.bankId && !bank.error);
    const sessions = listSessions().filter(bankOf);
    const input = h('input', {
      type: 'file',
      accept: '.json,application/json',
      multiple: true,
      class: 'sr-only',
      id: 'import-input',
      onchange: async (e) => {
        const files = [...e.target.files];
        e.target.value = '';
        await importFiles(files, draw);
      },
    });

    el.replaceChildren(
      h(
        'header',
        { class: 'hero' },
        h('h1', null, 'MicroExams'),
        h('p', { class: 'muted' }, 'Practica tus preguntas de examen desde el móvil.'),
      ),
      h(
        'main',
        { class: 'content' },
        sessions.length
          ? [
              h('h2', { class: 'section-title' }, sessions.length === 1 ? 'Test en curso' : `Tests en curso (${sessions.length})`),
              h('div', { class: 'stack' }, sessions.map((session) => sessionCard(session, bankOf(session), draw))),
            ]
          : null,
        h('h2', { class: 'section-title' }, 'Bancos de preguntas'),
        banks.length
          ? h('div', { class: 'stack' }, banks.map(bankCard))
          : h('p', { class: 'empty' }, 'Todavía no hay bancos de preguntas. Importa un archivo JSON para empezar.'),
        h(
          'section',
          { class: 'card' },
          h('h3', { class: 'card__title' }, 'Importar preguntas'),
          h(
            'p',
            { class: 'muted' },
            'Añade un banco desde un archivo JSON. Se guarda solo en este dispositivo y funciona sin conexión.',
          ),
          input,
          h('label', { class: 'btn btn--secondary', for: 'import-input' }, icon('upload'), 'Elegir archivo JSON'),
        ),
      ),
    );
  }

  await draw();
  return { el };
}
