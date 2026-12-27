// Servidor estático mínimo para desarrollo, sin dependencias.
//   node tools/serve.mjs            -> http://localhost:8080 (solo este equipo)
//   node tools/serve.mjs --lan      -> accesible desde el móvil en la misma red
//   PORT=3000 node tools/serve.mjs

import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.argv.includes('--lan') ? '0.0.0.0' : '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Método no permitido');

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'Petición no válida');
  }

  // Nunca se sirve nada fuera de la carpeta del proyecto ni archivos ocultos (.git, .env…).
  let file = resolve(join(ROOT, pathname));
  const hidden = pathname.split('/').some((part) => part.startsWith('.'));
  if (hidden || (file !== ROOT && !file.startsWith(ROOT + sep))) return send(res, 403, 'Acceso denegado');

  try {
    if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
    const info = await stat(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch {
    send(res, 404, 'No encontrado');
  }
}).listen(PORT, HOST, () => {
  console.log(`MicroExams en http://localhost:${PORT}${HOST === '0.0.0.0' ? ' (y en la IP de este equipo en la red local)' : ''}`);
});
