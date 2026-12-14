import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_BODY_BYTES = 15 * 1024 * 1024; // 15 MB

/**
 * Read raw request body buffer up to MAX_BODY_BYTES.
 */
export function readRawBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limit) {
        reject(new Error('حجم البيانات المرسلة أكبر من الحد المسموح (15 ميجابايت).'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/**
 * Parse JSON request body safely.
 */
export async function parseJsonBody(req) {
  const buf = await readRawBody(req, 4 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new Error('صيغة البيانات المرسلة غير صالحة (JSON).');
  }
}

/**
 * Save a base64 data URL or raw base64 payload into the uploads directory safely.
 */
export function saveBase64Upload({ dataUrl, originalName, uploadDir, subFolder = 'general', allowedExts }) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;

  let mime = '';
  let base64Data = dataUrl;
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (match) {
    mime = match[1].toLowerCase();
    base64Data = match[2];
  }

  const extFromName = path.extname(originalName || '').toLowerCase();
  const mimeMap = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf'
  };
  const ext = extFromName || mimeMap[mime] || '';
  if (allowedExts && !allowedExts.includes(ext)) {
    throw new Error(`نوع الملف غير مدعوم (${ext || mime}). الأنواع المسموحة: ${allowedExts.join(', ')}`);
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (!buffer.length || buffer.length > 10 * 1024 * 1024) {
    throw new Error('حجم الملف يجب أن يكون بين 1 بايت و 10 ميجابايت.');
  }

  const targetDir = path.join(uploadDir, subFolder);
  fs.mkdirSync(targetDir, { recursive: true });
  const safeFile = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`;
  const fullPath = path.join(targetDir, safeFile);
  fs.writeFileSync(fullPath, buffer);

  return `/uploads/${subFolder}/${safeFile}`;
}
