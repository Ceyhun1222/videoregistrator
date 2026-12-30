import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS = path.join(ROOT, 'uploads');
const PORT = Number(process.env.PORT) || 5173;
const MAX_UPLOAD = 512 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

fs.mkdirSync(UPLOADS, { recursive: true });

function cleanupUploads() {
  const now = Date.now();
  for (const name of fs.readdirSync(UPLOADS)) {
    const file = path.join(UPLOADS, name);
    try {
      if (now - fs.statSync(file).mtimeMs > 60 * 60 * 1000) fs.unlinkSync(file);
    } catch {
      /* файл уже удалён */
    }
  }
}

function baseUrl(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  return `${proto}://${req.headers.host || `localhost:${PORT}`}`;
}

function handleUpload(req, res, url) {
  const rawName = url.searchParams.get('name') || 'video.webm';
  const ext = path.extname(rawName).toLowerCase().replace(/[^.a-z0-9]/g, '') || '.webm';
  const base = path
    .basename(rawName, path.extname(rawName))
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40) || 'video';
  const name = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}_${base}${ext}`;
  const target = path.join(UPLOADS, name);

  const chunks = [];
  let size = 0;
  req.on('data', (chunk) => {
    size += chunk.length;
    if (size > MAX_UPLOAD) {
      req.destroy();
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => {
    if (size > MAX_UPLOAD) {
      res.writeHead(413, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'Файл слишком большой' }));
      return;
    }
    fs.writeFile(target, Buffer.concat(chunks), (err) => {
      if (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Не удалось сохранить файл' }));
        return;
      }
      cleanupUploads();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ url: `${baseUrl(req)}/uploads/${name}` }));
    });
  });
}

function serveStatic(pathname, req, res) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/') rel = '/index.html';
  const filePath = path.join(ROOT, path.normalize(rel));
  if (!filePath.startsWith(ROOT)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Не найдено');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    };

    if (rel.startsWith('/uploads/')) {
      headers['Content-Disposition'] = `attachment; filename="${path.basename(filePath)}"`;
      headers['Access-Control-Allow-Origin'] = 'https://web.telegram.org';
    }

    res.writeHead(200, headers);
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

  if (req.method === 'POST' && url.pathname === '/api/upload') {
    handleUpload(req, res, url);
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(url.pathname, req, res);
    return;
  }
  res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Method Not Allowed');
});

server.listen(PORT, () => {
  console.log(`Видеорегистратор запущен: http://localhost:${PORT}`);
  console.log('Для Telegram нужен HTTPS-адрес (см. README).');
});
