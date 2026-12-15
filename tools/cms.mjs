/* ==========================================================================
   cms.mjs — 文案可视化编辑器的最小后端（零依赖，只用 Node 标准库）
   --------------------------------------------------------------------------
   做的事：
     1. 把整个站点当静态目录伺服（预览用）
     2. 提供编辑页 /__editor
     3. POST /__save    ← 保存文案与画廊说明，必要时重建图片索引
     4. POST /__restore ← 同时还原上一次保存前的文案和说明
   只监听 127.0.0.1，不联网。
   ========================================================================== */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { exec } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { INDEX, scanGallery } from './scan-gallery.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'assets', 'js', 'data.js');
const BACKUP = path.join(ROOT, 'tools', '.archive-backup.json');
const LEGACY_BACKUP = path.join(ROOT, 'tools', '.data-backup.js');
const EDITOR_ID = createHash('sha256').update(ROOT).update(fs.readFileSync(fileURLToPath(import.meta.url))).digest('hex');
const PORT = Number(process.env.CMS_PORT) || 8778;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon'
};

const HEADER = `/* ==========================================================================
   data.js — 站点文案、角色信息和首页轮播
   画廊条目由 tools/scan-gallery.mjs 从 assets/img/gallery 下的 _meta.json 生成。
   本文件由 tools/editor.html 生成过，格式会自动规整，注释只保留这一段。
   ========================================================================== */

`;

/* ---------------- 序列化：把对象写回 data.js 源码 ---------------- */

const q = (s) => "'" + String(s)
  .replace(/\\/g, '\\\\')
  .replace(/'/g, "\\'")
  .replace(/\r/g, '\\r')
  .replace(/\n/g, '\\n') + "'";

const KEY = /^[A-Za-z_$][\w$]*$/;

function lit(v, ind = 0) {
  const pad = '  '.repeat(ind);
  const padIn = '  '.repeat(ind + 1);

  if (v === null || v === undefined) return 'null';
  if (typeof v === 'string') return q(v);
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return '[]';
    const flat = v.every((x) => x === null || typeof x !== 'object');
    if (flat) {
      const one = '[' + v.map((x) => lit(x)).join(', ') + ']';
      if (one.length <= 76) return one;
    }
    return '[\n' + v.map((x) => padIn + lit(x, ind + 1)).join(',\n') + '\n' + pad + ']';
  }
  if (typeof v === 'object') {
    const keys = Object.keys(v);
    if (!keys.length) return '{}';
    return '{\n' +
      keys.map((k) => padIn + (KEY.test(k) ? k : q(k)) + ': ' + lit(v[k], ind + 1)).join(',\n') +
      '\n' + pad + '}';
  }
  return 'null';
}

function serialize(a) {
  // 顶层字段一律保留：新加字段（about / labels / 以后的任何字段）都不会在保存时丢
  const plain = ['site', 'hero', 'about', 'labels'];
  const extra = Object.keys(a).filter(
    (k) => !plain.includes(k) && !['categories', 'characters', 'together'].includes(k)
  );

  const body = [
    'window.ARCHIVE = (function () {',
    "  'use strict';",
    '',
    '  const CATEGORIES = ' + lit(a.categories || [], 1) + ';',
    '',
    '  const characters = ' + lit(a.characters || [], 1) + ';',
    '',
    '  const together = ' + lit(a.together || [], 1) + ';',
    '',
    '  return {'
  ];

  plain.concat(extra).forEach((k) => {
    if (a[k] !== undefined) body.push('    ' + (KEY.test(k) ? k : q(k)) + ': ' + lit(a[k], 2) + ',');
  });

  body.push(
    '    categories: CATEGORIES,',
    '    characters: characters,',
    '    together: together',
    '  };',
    '})();'
  );

  return HEADER + body.join('\n') + '\n';
}

/* ---------------- 保存与还原 ---------------- */

function invalid(message) {
  throw Object.assign(new Error(message), { status: 400 });
}

function existing(file) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return null;
  if (!stat.isFile()) throw new Error('目标不是普通文件：' + file);
  return fs.readFileSync(file, 'utf8');
}

/* 每份文件先写同目录临时文件，再替换。批次中途失败时反向恢复已替换的文件。 */
function replace(file, text) {
  if (text === null) { fs.unlinkSync(file); return; }
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(tmp, text, { flag: 'wx' });
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

function commit(changes) {
  const done = [];
  try {
    for (const [file, text] of changes) {
      const before = existing(file);
      if (before === text) continue;
      replace(file, text);
      done.push([file, before]);
    }
  } catch (error) {
    for (const [file, before] of done.reverse()) {
      try { replace(file, before); }
      catch (e) { console.error('回滚失败：', file, e.message); }
    }
    throw error;
  }
}

const fields = ['title', 'note', 'cat'];
function save(archive, edits = []) {
  if (!archive?.site || !archive.hero || !Array.isArray(archive.characters) ||
      !Array.isArray(archive.together) || !Array.isArray(edits)) invalid('内容结构不对');

  const src = serialize(archive);
  const backup = { data: existing(DATA), meta: {} };
  const changes = new Map();
  if (edits.length) {
    const { entries, folders } = scanGallery();
    for (const edit of edits) {
      const folder = entries.get(edit?.path);
      if (!folder) invalid('画廊条目不存在，请重新扫描：' + edit?.path);
      const { file, raw, meta } = folders.get(folder);
      const isSeries = edit.path === folder;
      const key = edit.path.slice(folder.length + 1);
      const item = isSeries ? meta : (meta[key] ??= {});
      if (typeof item !== 'object' || Array.isArray(item)) invalid('原有图片说明格式错误：' + key);
      for (const [k, v] of Object.entries(edit)) {
        if (k === 'path') continue;
        if (!fields.includes(k) || typeof v !== 'string') invalid('图片说明字段无效：' + k);
        item[isSeries ? '_' + k : k] = v;
      }
      backup.meta[folder] = raw;
      changes.set(file, JSON.stringify(meta, null, 2) + '\n');
    }
    changes.set(INDEX, scanGallery(changes).source);
  }
  changes.set(DATA, src);
  changes.set(BACKUP, JSON.stringify(backup));
  commit(changes);
  return Buffer.byteLength(src);
}

function restore() {
  const backup = existing(BACKUP);
  const { data, meta } = backup ? JSON.parse(backup) : { data: existing(LEGACY_BACKUP), meta: {} };
  if (typeof data !== 'string') throw Object.assign(new Error('没有备份可还原'), { status: 404 });
  const changes = new Map();
  if (Object.keys(meta).length) {
    const { folders } = scanGallery();
    for (const [folder, raw] of Object.entries(meta)) {
      if (!folders.has(folder) || (raw !== null && typeof raw !== 'string')) {
        invalid('备份与当前画廊目录不符：' + folder);
      }
      changes.set(folders.get(folder).file, raw);
    }
    changes.set(INDEX, scanGallery(changes).source);
  }
  changes.set(DATA, data);
  commit(changes);
}

/* ---------------- HTTP ---------------- */

function send(res, code, body, type) {
  res.writeHead(code, {
    'Content-Type': type || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function readBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('请求体太大')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

/* 只有本地编辑器内嵌的同源预览能替换草稿，磁盘上的 data.js 不带这段代码。 */
const PREVIEW = `
;(function () {
  if (parent === window) return;
  try {
    if (parent.location.origin !== location.origin || !/^\\/__editor\\/?$/.test(parent.location.pathname)) return;
  } catch (_) { return; }
  if (typeof parent.__archivePreview === 'function') parent.__archivePreview(window);
})();
`;

function serveStatic(res, urlPath) {
  let clean;
  try { clean = decodeURIComponent(urlPath.split('?')[0]); }
  catch (_) { return send(res, 400, 'bad URL'); }
  if (!clean.startsWith('/') || /[\\:\0]/.test(clean) || clean.split('/').some((part) => part.startsWith('.'))) {
    return send(res, 403, 'forbidden');
  }
  const full = path.join(ROOT, clean === '/' ? 'index.html' : clean);
  fs.readFile(full, (err, buf) => {
    if (err) return send(res, 404, 'not found');
    const type = MIME[path.extname(full).toLowerCase()] || 'application/octet-stream';
    send(res, 200, full === DATA ? buf.toString('utf8') + PREVIEW : buf, type);
  });
}

const handler = async (req, res) => {
  const url = req.url || '/';

  if (url === '/__editor' || url === '/__editor/') {
    fs.readFile(path.join(ROOT, 'tools', 'editor.html'), (err, buf) => {
      if (err) { send(res, 500, '找不到 tools/editor.html'); return; }
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-store', 'X-Archive-Editor': EDITOR_ID });
      res.end(buf);
    });
    return;
  }

  if (req.method === 'POST' && (url === '/__save' || url === '/__restore')) {
    const host = req.headers.host;
    const port = req.socket.localPort;
    if (![ '127.0.0.1:' + port, 'localhost:' + port ].includes(host) || req.headers.origin !== 'http://' + host) {
      return send(res, 403, '仅允许本机同源编辑器保存或还原');
    }
    try {
      if (url === '/__restore') {
        restore();
        return send(res, 200, JSON.stringify({ ok: true }), MIME['.json']);
      }
      const { archive, galleryEdits } = JSON.parse(await readBody(req));
      const bytes = save(archive, galleryEdits);
      return send(res, 200, JSON.stringify({ ok: true, bytes }), MIME['.json']);
    } catch (e) {
      console.error('[编辑失败]', e.message);
      return send(res, e.status || (e instanceof SyntaxError ? 400 : 500), '编辑失败：' + e.message);
    }
  }

  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(res, url);
    return;
  }

  send(res, 405, 'method not allowed');
};

/* --------------------------------------------------------------------------
   启动：端口被占就自动换一个；如果占着的是我们自己，直接复用并打开浏览器。
   这样反复双击 edit.bat 不会因为 EADDRINUSE 一闪而过。
   -------------------------------------------------------------------------- */
const BASE_PORT = PORT;
const MAX_TRY = 8;

async function isOurs(port) {
  try {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 800);
    const r = await fetch('http://127.0.0.1:' + port + '/__editor', { signal: ac.signal });
    clearTimeout(timer);
    await r.body?.cancel();
    return r.ok && r.headers.get('X-Archive-Editor') === EDITOR_ID;
  } catch (e) {
    return false;
  }
}

function openBrowser(url) {
  console.log('档案编辑器：' + url);
  console.log('预览站点：' + url.replace('/__editor', '/index.html'));
  console.log('（关掉这个窗口即停止）');
  if (process.platform === 'win32' && process.env.CMS_NO_OPEN !== '1') {
    exec('start "" "' + url + '"');
  }
}

async function boot(port, tries) {
  if (await isOurs(port)) {
    console.log('检测到已经在运行了，直接打开浏览器。');
    openBrowser('http://127.0.0.1:' + port + '/__editor');
    return;
  }
  const s = http.createServer(handler);
  s.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries > 0) {
      console.log('端口 ' + port + ' 被别的程序占用，换 ' + (port + 1) + ' 再试…');
      boot(port + 1, tries - 1);
    } else {
      console.error('启动失败：' + e.message);
      console.error('换个端口试试：set CMS_PORT=8790 && node tools\\cms.mjs');
      process.exitCode = 1;
    }
  });
  s.listen(port, '127.0.0.1', () => {
    openBrowser('http://127.0.0.1:' + port + '/__editor');
  });
}

boot(BASE_PORT, MAX_TRY);
