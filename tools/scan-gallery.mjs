#!/usr/bin/env node
/* 扫描 assets/img/gallery/ 生成 assets/js/gallery-index.js
 *
 * 规则
 *   assets/img/gallery/<主文件夹>/          三个主文件夹：together / a-su / pugua
 *     直接放在里面的图片   → 一张一张出现在画廊里
 *     里面的一层子文件夹   → 一个「系列」，第一张（按文件名排序）当封面，点开看全部
 *   可选 _meta.json（放在文件夹里）：{ "文件名": { "title": "标题", "note": "说明", "cat": "分类" },
 *                                     "_title": "系列名", "_note": "系列说明", "_cat": "系列分类" }
 *
 * 用法：node tools/scan-gallery.mjs
 *   edit.bat 启动时会自动跑一次。
 */
import fs from 'node:fs';
import path from 'node:path';

import { fileURLToPath } from 'node:url';

const SCRIPT = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT), '..');
const GAL = path.join(ROOT, 'assets', 'img', 'gallery');
export const INDEX = path.join(ROOT, 'assets', 'js', 'gallery-index.js');
const EXTS = /\.(jpe?g|png|webp|gif|avif)$/i;
const nat = (a, b) => a.localeCompare(b, 'zh-CN', { numeric: true });

/* 不跟随软链接或目录联接，只有扫描到的实目录和图片能成为编辑目标。 */
function list(dir, directories) {
  return fs.readdirSync(dir, { withFileTypes: true })
    .filter((e) => directories ? e.isDirectory() : e.isFile() && EXTS.test(e.name))
    .map((e) => e.name).sort(nat);
}

/* 文件名 → 标题：去掉 NN_ 前缀、扩展名，分隔符换空格 */
function deriveTitle(file) {
  return file
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+[_-]/, '')
    .replace(/[_-]+/g, ' ')
    .trim();
}

/* CMS 先在内存里合并元数据并生成完整清单，所有内容验证通过后才落盘。 */
export function scanGallery(changes = new Map(), verbose = false) {
  const folders = new Map();
  const entries = new Map();
  const GALLERY = Object.create(null);
  const MAP = Object.create(null);
  if (!fs.lstatSync(GAL).isDirectory()) throw new Error('图库目录无效 ' + GAL);

  function readMeta(dir, key) {
    const file = path.join(dir, '_meta.json');
    const stat = fs.lstatSync(file, { throwIfNoEntry: false });
    if (stat && !stat.isFile()) throw new Error('元数据文件无效 ' + file);
    const raw = changes.has(file) ? changes.get(file) : stat ? fs.readFileSync(file, 'utf8') : null;
    let meta;
    try {
      meta = raw === null ? {} : JSON.parse(raw.replace(/^\uFEFF/, ''));
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) throw new Error('需要 JSON 对象');
    } catch (e) {
      throw new Error(file + ' 解析失败：' + e.message);
    }
    folders.set(key, { file, raw, meta });
    return meta;
  }

  for (const main of list(GAL, true)) {
    const dir = path.join(GAL, main);
    const folder = 'gallery/' + main;
    const meta = readMeta(dir, folder);
    const items = [];
    const images = list(dir, false);
    for (const f of images) {
      const rel = folder + '/' + f;
      const m = meta[f] || {};
      entries.set(rel, folder);
      items.push({
        type: 'image',
        file: rel,
        title: m.title || deriveTitle(f),
        note: m.note || '',
        cat: m.cat || ''
      });
      MAP[f] = rel;
      MAP[f.replace(/^\d+[_-]/, '')] = rel;
    }

    for (const sub of list(dir, true)) {
      const sdir = path.join(dir, sub);
      const series = folder + '/' + sub;
      const files = list(sdir, false);
      const smeta = readMeta(sdir, series);
      if (!files.length) continue;
      if (!Object.keys(smeta).length) {
        /* 新建系列说明时保留原先从上级目录继承的图注。 */
        for (const f of files) if (meta[f]) smeta[f] = { ...meta[f] };
      }
      entries.set(series, series);
      items.push({
        type: 'series',
        dir: series,
        cover: series + '/' + files[0],
        files: files.map((f) => series + '/' + f),
        title: smeta._title || sub,
        note: smeta._note || '',
        cat: smeta._cat || sub,
        count: files.length
      });
      for (const f of files) {
        const rel = series + '/' + f;
        const m = smeta[f] || {};
        entries.set(rel, series);
        if (!MAP[f]) MAP[f] = rel;
        MAP[f.replace(/^\d+[_-]/, '')] ||= rel;
        if (m.title) MAP['__title__' + rel] = m.title;
        if (typeof m.note === 'string') MAP['__note__' + rel] = m.note;
      }
    }

    GALLERY[main] = items;
    if (verbose) {
      const gone = Object.keys(meta).filter((k) => !k.startsWith('_') && !images.includes(k));
      if (gone.length) console.log('  ! ' + main + '/_meta.json 中不在本目录的图片：' + gone.join(', '));
      console.log('  ' + main + ': ' + items.length + ' 项');
    }
  }

  const source = `/* 由 tools/scan-gallery.mjs 生成，请勿手改。
 * 图片放在 assets/img/gallery/<主文件夹>/ ，子文件夹 = 一个系列。
 * 增删图片后运行：node tools/scan-gallery.mjs
 */
window.GALLERY = ${JSON.stringify(GALLERY, null, 2)};
window.GALLERY_MAP = ${JSON.stringify(MAP, null, 2)};
`;
  return { entries, folders, source };
}

if (process.argv[1] && !path.relative(SCRIPT, process.argv[1])) {
  const { source } = scanGallery(new Map(), true);
  fs.writeFileSync(INDEX, source, 'utf8');
  console.log('扫描完成，清单已写入 ' + path.relative(ROOT, INDEX));
}
