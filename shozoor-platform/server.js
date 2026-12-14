import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initDatabase } from './db/database.js';
import { handleApiRequest } from './routes/api.js';
import { getSessionFromRequest } from './lib/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const UPLOAD_DIR = path.join(__dirname, 'uploads');

const db = initDatabase(__dirname);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.pdf': 'application/pdf',
  '.ico': 'image/x-icon'
};

function serveFile(res, filePath, { downloadName } = {}) {
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('File not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff'
    };
    if (downloadName) {
      headers['Content-Disposition'] = `inline; filename="${encodeURIComponent(downloadName)}"`;
    }
    res.writeHead(200, headers);
    res.end(content);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const reqUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = decodeURIComponent(reqUrl.pathname);

    if (pathname.startsWith('/api/')) {
      await handleApiRequest(req, res, pathname, { db, uploadDir: UPLOAD_DIR });
      return;
    }

    // Serve uploaded files safely
    if (pathname.startsWith('/uploads/')) {
      const relPath = pathname.replace(/^\/uploads\//, '');
      const resolved = path.resolve(UPLOAD_DIR, relPath);
      if (!resolved.startsWith(UPLOAD_DIR) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
        return;
      }

      // Protect receipts so only admin or the uploading student can view them
      if (relPath.startsWith('receipts/') || relPath.startsWith('receipts\\')) {
        const session = getSessionFromRequest(req);
        if (!session) {
          res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Unauthorized');
          return;
        }
        const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(session.uid);
        if (!user) {
          res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Unauthorized');
          return;
        }
        if (user.role !== 'admin') {
          const ownsReceipt = db.prepare('SELECT id FROM enrollments_payments WHERE user_id = ? AND receipt_url = ?').get(user.id, pathname);
          if (!ownsReceipt) {
            res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
            res.end('Forbidden');
            return;
          }
        }
      }

      serveFile(res, resolved, { downloadName: path.basename(resolved) });
      return;
    }

    // Serve static files from public/
    const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const targetPath = path.resolve(PUBLIC_DIR, cleanRel);

    if (targetPath.startsWith(PUBLIC_DIR) && fs.existsSync(targetPath) && fs.statSync(targetPath).isFile()) {
      serveFile(res, targetPath);
      return;
    }

    // SPA fallback for client routes
    serveFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (err) {
    console.error('[Server Error]', err);
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
});

const PORT = Number(process.env.PORT || 3000);
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Shozoor platform running at http://127.0.0.1:${PORT}`);
});
