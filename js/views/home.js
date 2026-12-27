// Pantalla de inicio: test en curso, bancos disponibles e importación.

import { progressStats, validateBank } from '../exam.js';
import { clearSession, getProgress, getSession, hasImported, importBank, listBanks } from '../store.js';
import { bankHash, confirmDialog, h, icon, navigate, progressBar, toast } from '../ui.js';

const MAX_IMPORT_BYTES = 25 * 1024 * 1024;

function resumeCard(session, banks, refresh) {
  const bank = banks.find((b) => b.id === session.bankId && !b.error);
  if (!bank) return null;
  const done = session.items.filter((it) => (session.mode === 'exam' ? it.response.some((v) => v !== null) : it.checked)).length;
  return h(
    'section',
    { class: 'card card--accent' },
    h('p', { class: 'eyebrow' }, session.mode === 'exam' ? 'Examen en curso' : 'Práctica en curso'),
    h('h2', { class: 'card__title' }, bank.title),
    h('p', { class: 'muted' }, `${done} de ${session.items.length} preguntas respondidas`),
    progressBar((done / session.items.length) * 100),
    h(
      'div',
      { class: 'row' },
      h('button', { type: 'button', class: 'btn btn--primary', onclick: () => navigate('#/test') }, icon('play'), 'Continuar'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn--ghost',
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'Descartar test',
              message: 'Se perderán las respuestas del test en curso.',
              okLabel: 'Descartar',
              danger: true,
            });
            if (ok) {
              clearSession();
              refresh();
            }
          },
        },
        'Descartar',
      ),
    ),
  );
}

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
    const session = getSession();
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
        h('p', { class: 'muted' }, 'Practica tus preguntas de certificación de Microsoft.'),
      ),
      h(
        'main',
        { class: 'content' },
        session ? resumeCard(session, banks, draw) : null,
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
