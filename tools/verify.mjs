/* ==========================================================================
   verify.mjs — 用 CDP 驱动真实浏览器（Edge headless）验证页面
   用法： node tools/verify.mjs http://127.0.0.1:8777 shots
   需要浏览器已带 --remote-debugging-port=9222 启动
   ========================================================================== */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';

const CDP = process.env.CDP_BASE || 'http://127.0.0.1:9222';
const ROOT = (process.argv[2] || 'http://127.0.0.1:8777').replace(/\/$/, '');
const OUTDIR = process.argv[3] || 'shots';
mkdirSync(OUTDIR, { recursive: true });

/* --------------------------------------------------------------------------
   期望值不写死：直接从 assets/js/data.js 算出来
   这样加图 / 改分类 / 加角色之后，验证会自动跟着变
   -------------------------------------------------------------------------- */
const ARCHIVE = (() => {
  const src = readFileSync(new URL('../assets/js/data.js', import.meta.url), 'utf8');
  const box = {};
  new Function('window', src)(box);
  return box.ARCHIVE;
})();
const GAL_IDX = (() => {
  try {
    const src = readFileSync(new URL('../assets/js/gallery-index.js', import.meta.url), 'utf8');
    const box = {};
    new Function('window', src)(box);
    return { gallery: box.GALLERY || null, map: box.GALLERY_MAP || null };
  } catch (e) { return { gallery: null, map: null }; }
})();
const GALLERY_INDEX = GAL_IDX.gallery;
const GALLERY_MAP = GAL_IDX.map;
const pad2 = (n) => String(n).padStart(2, '0');
const EXPECT = (() => {
  const files = new Set();
  const groups = ARCHIVE.characters.map(c => [c.id, c.images]);
  groups.push(['together', ARCHIVE.together]);
  for (const [id, fallback] of groups) {
    const items = GALLERY_INDEX?.[id] || fallback;
    for (const item of items) {
      for (const file of item.files || [item.file]) files.add(GALLERY_MAP?.[file] || file);
    }
  }
  const byId = {};
  ARCHIVE.characters.forEach((c) => {
    const catCount = {};
    const srcList = (GALLERY_INDEX && GALLERY_INDEX[c.id]) ? GALLERY_INDEX[c.id].map((it) => ({ cat: it.cat || (it.type === 'series' ? '系列' : '单图') })) : c.images;
    srcList.forEach((i) => { catCount[i.cat] = (catCount[i.cat] || 0) + 1; });
    byId[c.id] = {
      items: (GALLERY_INDEX && GALLERY_INDEX[c.id]) ? GALLERY_INDEX[c.id].length : c.images.length,
      fields: c.fields.length,
      tbd: c.fields.filter((f) => f.v == null).length,
      slots: (c.emptySlots || []).length,
      hasHead: !!(c.head && c.head.image),
      catCount: catCount
    };
  });
  return {
    chars: pad2(ARCHIVE.characters.length),
    files: pad2(files.size),
    cats: pad2(ARCHIVE.categories.length),
    slots: pad2(ARCHIVE.characters.reduce((n, c) => n + (c.emptySlots || []).length, 0)),
    together: ARCHIVE.together.length,
    duoNames: ARCHIVE.characters.map((c) => c.latin),
    byId: byId
  };
})();

const version = await (await fetch(`${CDP}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let msgId = 0;
const pending = new Map();
const listeners = new Map();

ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id != null) {
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id);
    m.error ? p.reject(new Error(`${m.method || ''} ${JSON.stringify(m.error)}`)) : p.resolve(m.result);
    return;
  }
  (listeners.get(m.method) || []).forEach((fn) => fn(m.params, m.sessionId));
};
function send(method, params = {}, sessionId) {
  const id = ++msgId;
  const payload = { id, method, params };
  if (sessionId) payload.sessionId = sessionId;
  ws.send(JSON.stringify(payload));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
function on(method, fn) {
  if (!listeners.has(method)) listeners.set(method, []);
  listeners.get(method).push(fn);
}
/* 展开后，角色索引和副标题必须留在固定顶栏下方。 */
const clearOfHeader = `(element) => {
  const r = element.getBoundingClientRect();
  const bar = document.querySelector('.topbar').getBoundingClientRect();
  return r.top >= 0 && r.left >= 0 && r.right <= innerWidth &&
    r.top >= bar.bottom;
}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let cur = null;
/* 第三方统计（不蒜子等）挂了不算页面问题，单独放过 */
const THIRD_PARTY = /busuanzi|getloli|counterapi|laobi\.icu|visitor-badge/i;
const reqUrls = new Map();
on('Network.requestWillBeSent', (p, sid) => {
  if (cur && sid === cur.sessionId) reqUrls.set(p.requestId, p.request.url || '');
});
on('Runtime.consoleAPICalled', (p, sid) => {
  if (!cur || sid !== cur.sessionId) return;
  cur.console.push({ type: p.type, text: (p.args || []).map((a) => a.value ?? a.description ?? a.type).join(' ') });
});
on('Runtime.exceptionThrown', (p, sid) => {
  if (!cur || sid !== cur.sessionId) return;
  cur.exceptions.push(`${p.exceptionDetails.text} ${p.exceptionDetails.exception?.description || ''}`.trim());
});
on('Log.entryAdded', (p, sid) => {
  if (!cur || sid !== cur.sessionId) return;
  if (THIRD_PARTY.test(p.entry.text || '') || THIRD_PARTY.test(p.entry.url || '')) return;
  if (p.entry.level === 'error' || p.entry.level === 'warning') {
    cur.logs.push(`${p.entry.level} ${p.entry.text} ${p.entry.url || ''}`.trim());
  }
});
on('Network.loadingFailed', (p, sid) => {
  if (!cur || sid !== cur.sessionId || p.canceled) return;
  if (THIRD_PARTY.test(reqUrls.get(p.requestId) || '')) return;
  cur.failed.push(`${p.type || ''} ${p.errorText || ''}`.trim());
});

const failedAssertions = [];
function expect(label, actual, wanted) {
  const ok = JSON.stringify(actual) === JSON.stringify(wanted);
  if (!ok) failedAssertions.push(`${label}: got ${JSON.stringify(actual)}, want ${JSON.stringify(wanted)}`);
  return ok;
}

async function evaluate(sessionId, expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sessionId);
  if (r.exceptionDetails) throw new Error(`evaluate: ${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description || ''}`);
  return r.result.value;
}

async function screenshot(sessionId, file, full) {
  let params = { format: 'png' };
  if (full) {
    const m = await send('Page.getLayoutMetrics', {}, sessionId);
    const cs = m.cssContentSize || m.contentSize;
    params = {
      format: 'png', captureBeyondViewport: true,
      clip: { x: 0, y: 0, width: Math.min(Math.ceil(cs.width), 1600), height: Math.min(Math.ceil(cs.height), 9000), scale: 1 }
    };
  }
  const r = await send('Page.captureScreenshot', params, sessionId);
  writeFileSync(file, Buffer.from(r.data, 'base64'));
}

const SCROLL_ALL = `(async () => {
  const h = document.documentElement.scrollHeight;
  for (let y = 0; y < h; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 55)); }
  window.scrollTo(0, 0); await new Promise(r => setTimeout(r, 450));
  return h;
})()`;

const BROKEN = `(() => {
  const all = [...document.images];
  /* 没有 src 的（比如还没轮到的轮换层）不算坏图 */
  const withSrc = all.filter(i => {
    if (!i.getAttribute('src')) return false;
    /* 第三方计数失败时，确认破图已隐藏且本地计数实际可见。 */
    if (i.matches('.js-moe[hidden]') && !i.getClientRects().length) {
      const fallback = i.closest('.js-counter')?.querySelector('.js-counter-fallback');
      if (fallback?.getClientRects().length) return false;
    }
    return true;
  });
  return { total: all.length,
    broken: withSrc.filter(i => i.complete && i.naturalWidth === 0).map(i => i.dataset.file || i.src) };
})()`;

async function runPage(name, url, kind, opts) {
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  cur = { sessionId, console: [], exceptions: [], logs: [], failed: [] };
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Log.enable', {}, sessionId);
  await send('Network.enable', {}, sessionId);
  /* 每次当作全新访客，避免上一轮存的主题影响断言 */
  try {
    const u = new URL(url);
    await send('Storage.clearDataForOrigin',
      { origin: u.protocol === 'file:' ? 'file://' : u.origin, storageTypes: 'local_storage' }, sessionId);
  } catch (e) {}
  if (opts && opts.mobile) {
    await send('Emulation.setDeviceMetricsOverride',
      { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, sessionId);
  } else {
    await send('Emulation.setDeviceMetricsOverride',
      { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  }

  const loaded = new Promise((res) => {
    const t = setTimeout(res, 9000);
    on('Page.loadEventFired', (p, sid) => { if (sid === sessionId) { clearTimeout(t); res(); } });
  });
  await send('Page.navigate', { url }, sessionId);
  await loaded;
  await sleep(1600);

  const docHeight = await evaluate(sessionId, SCROLL_ALL);
  await sleep(400);

  const result = { name, url, docHeight };
  result.checks = await evaluate(sessionId, `({
    title: document.title,
    introRemoved: !document.querySelector('.intro'),
    headerAcrossTop: (() => {
      const bar = document.querySelector('.topbar').getBoundingClientRect();
      return bar.top === 0 && bar.left === 0 && bar.width === document.documentElement.clientWidth &&
        bar.height < 100 && getComputedStyle(document.querySelector('.topbar')).flexDirection === 'row';
    })(),
    fixedHeader: getComputedStyle(document.querySelector('.topbar')).position === 'fixed',
    overflow: document.documentElement.scrollWidth > innerWidth,
    broken: (${BROKEN}),
    fontBahnschrift: document.fonts.check('16px "Bahnschrift SemiCondensed"'),
    fontNoto: document.fonts.check('16px "Noto Sans SC"'),
    fontCascadia: document.fonts.check('16px "Cascadia Mono"')
  })`);

  if (kind === 'index') {
    /* 先清主题状态，避免上次运行残留（localStorage 会跨运行保留） */
    await evaluate(sessionId, `try{localStorage.removeItem('asu-archive-theme');localStorage.removeItem('asu-archive-theme:prev');localStorage.removeItem('asu-archive-theme:unlock');}catch(e){} 1`);
    await evaluate(sessionId, `location.reload(); 1`);
    await sleep(1600);

    Object.assign(result.checks, await evaluate(sessionId, `({
      duoItems: document.querySelectorAll('.duo__item').length,
      duoNames: [...document.querySelectorAll('.duo__name')].map(e => e.textContent),
      selectorVisible: document.querySelector('#duoRow').getBoundingClientRect().bottom <= innerHeight,
      controlsClear: document.querySelector('#heroNav').getBoundingClientRect().bottom <=
        document.querySelector('#duoRow').getBoundingClientRect().top,
      glass: getComputedStyle(document.querySelector('.hero__actions .btn'), '::before').backdropFilter,
      instructions: /选择角色|本地演示|点击查看大图|展开详情|LOCAL DEMO|BUILD ·/.test(document.body.innerText),
      rosterGone: document.querySelector('#roster') === null,
      heroIndexGone: document.querySelector('#heroIndex') === null,
    plusLayer: !!document.querySelector('.plus-field'),
    plusCells: (window.__PLUS_FIELD__ && window.__PLUS_FIELD__.stats().cells) || 0,
      detailClosed: Math.round(document.querySelector('#duoDetail').getBoundingClientRect().height) === 0,
      shots: document.querySelectorAll('.shot').length,
      stats: [...document.querySelectorAll('.hero__stat b')].map(e => e.textContent),
      specRows: document.querySelectorAll('.spec__row').length,
      aboutCount: document.querySelectorAll('#aboutText p').length,
      heroName: document.querySelector('#heroTitle').innerText.replace(/\\s+/g, '|'),
      heroBg: document.querySelector('#heroImg').src.split('/').pop(),
      slides: document.querySelectorAll('.hero__slide').length,
      slideOn: document.querySelectorAll('.hero__slide.is-on').length,
      arrows: document.querySelectorAll('.hero__arrow').length,
      revealed: document.querySelectorAll('[data-reveal].is-in').length,
      theme: document.body.dataset.theme || null,
      headingColor: getComputedStyle(document.querySelector('.hero__title-l1')).color,
      subtitleColor: getComputedStyle(document.querySelector('.hero__title-l2')).color,
      accentDefault: getComputedStyle(document.body).getPropertyValue('--accent').trim()
    })`));

    /* 交互：点开灯箱 */
    await evaluate(sessionId, `document.querySelector('.shot').click(); 1`);
    await sleep(600);
    result.lightbox = await evaluate(sessionId, `(() => {
      const lb = document.querySelector('.lb');
      return { open: !!lb && lb.classList.contains('is-open'),
        file: (document.querySelector('#lbImg').getAttribute('src') || '').split('/').pop(),
        title: document.querySelector('#lbTitle').textContent,
        titleColor: getComputedStyle(document.querySelector('#lbTitle')).color,
        counter: document.querySelector('#lbCount').textContent + '/' + document.querySelector('#lbTotal').textContent,
        nav: [document.querySelector('#lbPrev').disabled, document.querySelector('#lbNext').disabled] };
    })()`);
    await screenshot(sessionId, `${OUTDIR}/${name}--lightbox.png`, false);
    await evaluate(sessionId, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`);
    await sleep(450);
    result.lightboxClosed = await evaluate(sessionId,
      `!(document.querySelector('.lb') || {}).classList?.contains('is-open')`);

    /* 索引交互：第一下展开，展开块在下方长大 */
    await evaluate(sessionId, `document.querySelectorAll('.duo__item')[0].click(); 1`);
    await sleep(950);
    result.duoOpen = await evaluate(sessionId, `(() => {
      const d = document.querySelector('#duoDetail');
      const it = document.querySelectorAll('.duo__item')[0];
      return { h: Math.round(d.getBoundingClientRect().height),
        side: d.dataset.side,
        openClass: d.classList.contains('is-open'),
        visible: d.getBoundingClientRect().bottom <= innerHeight &&
          (${clearOfHeader})(it),
        expanded: it.getAttribute('aria-expanded'),
        cue: it.getAttribute('aria-label'),
        enterVisible: getComputedStyle(it.querySelector('.duo__cue .enter')).display !== 'none',
        latin: d.querySelector('.duo__latin')?.textContent,
        accent: getComputedStyle(document.body).getPropertyValue('--accent').trim(),
        gap: d.getBoundingClientRect().top - document.querySelector('#duoRow').getBoundingClientRect().bottom,
        hasCloseButton: !!d.querySelector('.duo__close'),
        headingColor: getComputedStyle(document.querySelector('.hero__title-l1')).color,
        subtitleColor: getComputedStyle(document.querySelector('.hero__title-l2')).color,
        subtitleVisible: (${clearOfHeader})(document.querySelector('.hero__title-l2')),
        cta: d.querySelector('.duo__cta a')?.getAttribute('href') };
    })()`);
    await screenshot(sessionId, `${OUTDIR}/${name}--expanded.png`, false);

    /* 切换到右侧角色：内容换人、面板高度继续动画 */
    await evaluate(sessionId, `document.querySelectorAll('.duo__item')[1].click(); 1`);
    await sleep(950);
    result.duoSwitch = await evaluate(sessionId, `(() => {
      const d = document.querySelector('#duoDetail');
      const it = document.querySelectorAll('.duo__item')[1];
      return { side: d.dataset.side, latin: d.querySelector('.duo__latin')?.textContent,
        expanded: it.getAttribute('aria-expanded'),
        accent: getComputedStyle(document.body).getPropertyValue('--accent').trim(),
        gap: d.getBoundingClientRect().top - document.querySelector('#duoRow').getBoundingClientRect().bottom,
        hasCloseButton: !!d.querySelector('.duo__close'),
        headingColor: getComputedStyle(document.querySelector('.hero__title-l1')).color,
        subtitleColor: getComputedStyle(document.querySelector('.hero__title-l2')).color,
        subtitleVisible: (${clearOfHeader})(document.querySelector('.hero__title-l2')),
        h: Math.round(d.getBoundingClientRect().height) };
    })()`);
    await screenshot(sessionId, `${OUTDIR}/${name}--expanded-right.png`, false);

    /* ESC 收起 */
    await evaluate(sessionId, `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); 1`);
    await sleep(800);
    result.duoClosed = await evaluate(sessionId,
      `Math.round(document.querySelector('#duoDetail').getBoundingClientRect().height)`);

    result.closedColor = await evaluate(sessionId,
      "getComputedStyle(document.querySelector('.hero__title-l2')).color");

    /* 快速连点时，只有最后一张应留在台上，回到第 1 张后再检查主题。 */
    await evaluate(sessionId, `(() => {
      document.querySelector('#heroPlay').click();
      const thumbs = document.querySelectorAll('.hero__thumb');
      thumbs[thumbs.length - 1].click();
      thumbs[0].click();
      document.querySelector('.hero__arrow[data-dir="1"]').click();
    })()`);
    await sleep(1050);
    result.carousel = await evaluate(sessionId, `({
      count: document.querySelectorAll('.hero__thumb').length,
      active: [...document.querySelectorAll('.hero__thumb')].findIndex(b => b.getAttribute('aria-pressed') === 'true'),
      visible: [...document.querySelectorAll('.hero__slide')].filter(i => +getComputedStyle(i).opacity > 0).length,
      paused: document.querySelector('.hero__meter').getAnimations()[0]?.playState
    })`);
    await evaluate(sessionId, `document.querySelector('.hero__thumb').click(); 1`);
    await sleep(850);

    const fxProbe = `(() => {
      const g = (s) => { const e = document.querySelector(s); if (!e) return 'none';
        return getComputedStyle(e).opacity; };
      return {
        stars: g('.sf-stars'), trail: g('.sf-trail'), vign: g('.sf-vignette'),
        stage: g('.xt-stage'), xtTrail: g('.xt-trail')
      };
    })()`;
    /* ---- 主题组：白天/夜晚  ⇄  极限/星空 ---- */
    result.pairBtn = await evaluate(sessionId, `({
      exists: !!document.querySelector('#pairToggle'),
      label: document.querySelector('#pairToggle').getAttribute('aria-label'),
      pressed: document.querySelector('#pairToggle').getAttribute('aria-pressed'),
      oldGone: document.querySelector('#skinToggle') === null &&
               document.querySelector('#extremeToggle') === null
    })`);

    // 极限要沿用原站字标、标题层级与玻璃按钮。
    const lightLayout = `(() => {
      const style = (selector, pseudo) => getComputedStyle(document.querySelector(selector), pseudo);
      const button = style('.hero__actions .btn');
      return [
        style('.hero__title .wordmark svg').display, style('.hero__title-l1').fontFamily, style('.hero__title-l1').fontWeight,
        style('.hero__title-l2').fontFamily, style('.section-head h2').fontFamily,
        button.borderWidth, button.borderStyle, button.borderRadius, button.backgroundColor,
        style('.hero__actions .btn', '::before').backdropFilter,
        style('.duo', '::before').backdropFilter
      ];
    })()`;
    result.lightLayout = await evaluate(sessionId, lightLayout);
    result.fxDay = await evaluate(sessionId, fxProbe);

    /* 组内翻转：白天 → 夜晚 */
    await evaluate(sessionId, `document.querySelector('#themeToggle').click(); 1`);
    await sleep(1600);
    result.fxNight = await evaluate(sessionId, fxProbe);
    result.toggle = await evaluate(sessionId, `({
      theme: document.body.dataset.theme,
      label: document.querySelector('#themeToggle').getAttribute('aria-label'),
      pressed: document.querySelector('#themeToggle').getAttribute('aria-pressed'),
      bg: getComputedStyle(document.body).backgroundColor
    })`);
    await screenshot(sessionId, `${OUTDIR}/${name}--night.png`, false);

    /* ??? 整组替换：夜晚 → 星空 */
    await evaluate(sessionId, `document.querySelector('#pairToggle').click(); 1`);
    await sleep(1600);
    result.scifi = await evaluate(sessionId, `({
      theme: document.body.dataset.theme,
      label: document.querySelector('#themeToggle').getAttribute('aria-label'),
      pairOn: document.querySelector('#pairToggle').classList.contains('is-on'),
      pairPressed: document.querySelector('#pairToggle').getAttribute('aria-pressed'),
      stars: !!document.querySelector('.sf-stars'),
      orbRings: document.querySelectorAll('.sf-orb__ring').length,
      trailCanvas: !!document.querySelector('.sf-trail'),
      frame: !!document.querySelector('.sf-frame'),
      bg: getComputedStyle(document.body).backgroundColor
    })`);
    await screenshot(sessionId, `${OUTDIR}/${name}--scifi.png`, false);

    /* 组内翻转：星空 → 极限 */
    await evaluate(sessionId, `document.querySelector('#themeToggle').click(); 1`);
    await sleep(1600);
    result.extremeLayout = await evaluate(sessionId, lightLayout);
    result.extreme = await evaluate(sessionId, `({
      theme: document.body.dataset.theme,
      label: document.querySelector('#themeToggle').getAttribute('aria-label'),
      fixedHeader: getComputedStyle(document.querySelector('.topbar')).position === 'fixed',
      stage: getComputedStyle(document.querySelector('.xt-stage')).display !== 'none',
      // 按 SVG 实际坐标测量斜线与字标的间距，覆盖桌面和超宽屏。
      cutClear: (() => {
        const axis = document.querySelector('.xt-axis .xt-blue');
        const rect = document.querySelector('.hero__title-l1 .wordmark').getBoundingClientRect();
        const map = axis.getScreenCTM();
        const a = axis.getPointAtLength(0).matrixTransform(map);
        const b = axis.getPointAtLength(axis.getTotalLength()).matrixTransform(map);
        const atBottom = a.x + (b.x - a.x) * (rect.bottom - a.y) / (b.y - a.y);
        return b.x < a.x && rect.width > 0 && atBottom > rect.right + 8;
      })(),
      subtitleWeight: getComputedStyle(document.querySelector('.hero__title-l2')).fontWeight,
      glass: getComputedStyle(document.querySelector('.duo'), '::before').backgroundColor,
      gold: getComputedStyle(document.querySelector('.xt-axis .xt-gold')).stroke,
      blue: getComputedStyle(document.querySelector('.xt-axis .xt-blue')).stroke,
      button: getComputedStyle(document.querySelector('.hero__actions .btn')).color,
      marker: getComputedStyle(document.querySelector('.hero__actions .btn'), '::after').backgroundColor,
      birds: document.querySelectorAll('.xt-flight use').length,
      decorationsSilent: document.querySelector('.xt-stage').getAttribute('aria-hidden') === 'true'
        && !document.querySelector('.xt-stage').textContent.trim(),
      trailAccessible: getComputedStyle(document.querySelector('.xt-trail')).pointerEvents === 'none',
      trail: !!document.querySelector('.xt-trail'),
      pressed: document.querySelector('#themeToggle').getAttribute('aria-pressed'),
      bg: getComputedStyle(document.body).backgroundColor
    })`);
    await screenshot(sessionId, `${OUTDIR}/${name}--extreme.png`, false);

    // 用真实画布上的像素验证笔画出现和消退，避免空画布也通过检查。
    result.ink = await evaluate(sessionId, `(async () => {
      const c = document.querySelector('.xt-trail');
      const sample = document.createElement('canvas');
      sample.width = 220;
      sample.height = 60;
      const ctx = sample.getContext('2d', { willReadFrequently: true });
      const scale = c.width / innerWidth;
      const painted = () => {
        ctx.clearRect(0, 0, sample.width, sample.height);
        ctx.drawImage(c, 85 * scale, 100 * scale, 220 * scale, 60 * scale, 0, 0, 220, 60);
        return ctx.getImageData(0, 0, 220, 60).data.some((v, i) => i % 4 === 3 && v > 0);
      };
      const move = x => window.dispatchEvent(new PointerEvent('pointermove', {
        clientX: x, clientY: 130, pointerType: 'mouse'
      }));
      [100, 148, 201, 279].forEach(move);
      const short = window.__EXTREME_ATMOSPHERE__.debug().birds;
      move(345);
      const long = window.__EXTREME_ATMOSPHERE__.debug().birds;
      await new Promise(requestAnimationFrame);
      const drawn = painted();
      await new Promise(resolve => setTimeout(resolve, 1310));
      await new Promise(requestAnimationFrame);
      return { drawn, short, long, cleared: !painted() && !window.__EXTREME_ATMOSPHERE__.debug().running };
    })()`);

    /* 再点一次：极限 → 白天（整组换回） */
    await evaluate(sessionId, `document.querySelector('#pairToggle').click(); 1`);
    await sleep(1500);
    result.pairBack = await evaluate(sessionId, `({
      theme: document.body.dataset.theme,
      label: document.querySelector('#themeToggle').getAttribute('aria-label'),
      pairOn: document.querySelector('#pairToggle').classList.contains('is-on')
    })`);
  }

  if (kind === 'duomobile') {
    Object.assign(result.checks, await evaluate(sessionId, `({
      items: document.querySelectorAll('.duo__item').length,
      column: getComputedStyle(document.querySelector('.duo__row')).flexDirection,
      detailClosed: Math.round(document.querySelector('#duoDetail').getBoundingClientRect().height) === 0,
      vw: window.innerWidth
    })`));
    await evaluate(sessionId, `document.querySelectorAll('.duo__item')[1].click(); 1`);
    await sleep(950);
    result.tapOpen = await evaluate(sessionId, `(() => {
      const d = document.querySelector('#duoDetail');
      const it = document.querySelectorAll('.duo__item')[1];
      return { h: Math.round(d.getBoundingClientRect().height),
        side: d.dataset.side, expanded: it.getAttribute('aria-expanded'),
        latin: d.querySelector('.duo__latin')?.textContent,
        infoWidth: Math.round(d.querySelector('.duo__info').getBoundingClientRect().width) };
    })()`);
    await screenshot(sessionId, `${OUTDIR}/${name}--expanded.png`, false);
  }

  if (kind === 'character') {
    Object.assign(result.checks, await evaluate(sessionId, `({
      latin: document.querySelector('.dh__latin').textContent,
      cn: document.querySelector('.dh__cn')?.textContent || null,
      fields: document.querySelectorAll('.field').length,
      tbd: document.querySelectorAll('.tbd').length,
      chips: [...document.querySelectorAll('.chip')].map(c => c.textContent.replace(/\\s+/g, ' ').trim()),
      items: document.querySelectorAll('.gitem').length,
      emptySlots: document.querySelectorAll('.empty-slot').length,
      plateImg: (!!document.querySelector('.portrait__main') || !!document.querySelector('.plate__img')),
      plateEmpty: !!document.querySelector('.plate__empty'),
      theme: document.body.dataset.theme || null,
      charTheme: document.body.dataset.char || null,
      offsetText: (() => {
        const t = document.querySelector('.dh__latin.t-off');
        if (!t) return null;
        const s = getComputedStyle(t, '::before');
        return { data: t.dataset.text, stroke: s.webkitTextStrokeWidth, color: s.color };
      })(),
      xcard: document.querySelector('#xcard')?.getAttribute('href')
    })`));

    /* 交互：切换筛选 → 点开大图 */
    const chipLabel = await evaluate(sessionId, `(() => {
      const c = [...document.querySelectorAll('.chip')].find(x => x.dataset.filter === '头像');
      if (!c) return null; c.click(); return '头像';
    })()`);
    await sleep(500);
    result.filterTest = {
      chip: chipLabel,
      ...(await evaluate(sessionId, `({
        items: document.querySelectorAll('.gitem').length,
        emptySlots: document.querySelectorAll('.empty-slot').length,
        on: [...document.querySelectorAll('.chip.is-on')].map(c => c.dataset.filter)
      })`))
    };
    await evaluate(sessionId, `document.querySelector('.chip[data-filter="ALL"]').click(); 1`);
    await sleep(400);
    await evaluate(sessionId, `document.querySelector('.gitem')?.click(); 1`);
    await sleep(600);
    result.lightbox = await evaluate(sessionId, `(() => {
      const lb = document.querySelector('.lb');
      return { open: !!lb && lb.classList.contains('is-open'),
        file: (document.querySelector('#lbImg').getAttribute('src') || '').split('/').pop(),
        title: document.querySelector('#lbTitle').textContent };
    })()`);
    await screenshot(sessionId, `${OUTDIR}/${name}--lightbox.png`, false);
    await evaluate(sessionId, `document.querySelector('#lbClose').click(); 1`);
    await sleep(300);
  }

  if (kind === 'indexfile') {
    Object.assign(result.checks, await evaluate(sessionId, `({
      duoItems: document.querySelectorAll('.duo__item').length,
      shots: document.querySelectorAll('.shot').length,
      bg: getComputedStyle(document.body).backgroundColor,
      heroImgOk: (() => { const i = document.querySelector('#heroImg'); return !!i && i.complete && i.naturalWidth > 0; })()
    })`));
  }

  await screenshot(sessionId, `${OUTDIR}/${name}.png`, false);
  await screenshot(sessionId, `${OUTDIR}/${name}--full.png`, true);
  result.console = cur.console;
  result.exceptions = cur.exceptions;
  result.logs = cur.logs;
  result.failed = cur.failed;
  await send('Target.closeTarget', { targetId });
  cur = null;
  return result;
}

const pages = [
  ['index', `${ROOT}/index.html`, 'index', null],
  ['a-su', `${ROOT}/character.html?id=a-su`, 'character', null],
  ['pugua', `${ROOT}/character.html?id=pugua`, 'character', null],
  ['file-index', 'file:///' + process.cwd().replace(/\\/g, '/') + '/index.html', 'indexfile', null],
  ['index-mobile', `${ROOT}/index.html`, 'duomobile', { mobile: true }]
];

const report = {};
for (const [name, url, kind, opts] of pages) report[name] = await runPage(name, url, kind, opts);

/* 第二下点击应当进档案：单独开一个 target 测，避免打乱前面的页面 */
async function testNavigate() {
  const { targetId } = await send('Target.createTarget', { url: `${ROOT}/index.html` });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await sleep(2000);
  await evaluate(sessionId, `document.querySelectorAll('.duo__item')[0].click(); 1`);
  await sleep(900);
  const afterFirst = await evaluate(sessionId, `location.pathname.split('/').pop()`);
  await evaluate(sessionId, `document.querySelectorAll('.duo__item')[0].click(); 1`);
  await sleep(1800);
  const afterSecond = await evaluate(sessionId,
    `location.pathname.split('/').pop() + location.search`);
  // 换主题和进档案在同一帧触发，检查转场快照尚未完成时的主题传递。
  await evaluate(sessionId, `
    document.querySelector('#pairToggle').click();
    document.querySelector('#xcard').click(); 1`);
  await sleep(1800);
  const themeState = `[document.body.dataset.char, document.body.dataset.theme,
    document.querySelector('#pairToggle').getAttribute('aria-pressed')]`;
  const afterSwitch = await evaluate(sessionId, themeState);
  await evaluate(sessionId, `document.querySelector('#themeToggle').click(); 1`);
  await sleep(1000);
  await evaluate(sessionId, 'history.back(); 1');
  await sleep(1200);
  const afterBack = await evaluate(sessionId, themeState);

  // 旧链接在进入页面时迁移，角色、锚点和同一标签页的主题记忆都要保留。
  const ready = new Promise(resolve => {
    const timer = setTimeout(resolve, 5000);
    on('Page.domContentEventFired', (_, sid) => {
      if (sid === sessionId) { clearTimeout(timer); resolve(); }
    });
  });
  await send('Page.navigate', { url: ROOT + '/character.html?id=pugua&theme=heaven#gallery' }, sessionId);
  await ready;
  const legacyLink = await evaluate(sessionId, `[
    location.search + location.hash, document.body.dataset.theme,
    sessionStorage.getItem('asu-archive-live'), !document.querySelector('.intro')
  ]`);
  await send('Target.closeTarget', { targetId });
  return { afterFirst, afterSecond, afterSwitch, afterBack, legacyLink };
}
report.nav = await testNavigate();

/* ---- 断言 ---- */
const idx = report.index.checks;
expect('index.duoItems', idx.duoItems, ARCHIVE.characters.length);
expect('index.duoNames', idx.duoNames, EXPECT.duoNames);
expect('index.selectorVisible', idx.selectorVisible, true);
expect('index.controlsClear', idx.controlsClear, true);
expect('index.lightbox.titleColor', report.index.lightbox.titleColor, 'rgb(244, 246, 249)');
expect('index.duoOpen.visible', report.index.duoOpen.visible, true);
expect('extreme.fixedHeader', report.index.extreme.fixedHeader, true);
expect('index.rosterGone', idx.rosterGone, true);
expect('index.heroIndexGone', idx.heroIndexGone, true);
expect('index.detailClosed', idx.detailClosed, true);
expect('index.shots', idx.shots, (GALLERY_INDEX && GALLERY_INDEX.together) ? Math.min(8, GALLERY_INDEX.together.length) : ARCHIVE.together.length);
expect('index.specRows', idx.specRows, ARCHIVE.about && ARCHIVE.about.table ? ARCHIVE.about.table.length : 0);
expect('index.stats', idx.stats, [EXPECT.chars, EXPECT.files, EXPECT.cats]);
expect('index.slides', idx.slides, 2);   /* 轮换只占两个图层，张数看下面的 slideList */
expect('index.slideList>=2', ARCHIVE.hero.slides.length >= 2, true);
expect('index.slideOn', idx.slideOn, 1);
expect('index.arrows', idx.arrows, 2);
expect('index.carousel.count', report.index.carousel.count, ARCHIVE.hero.slides.length);
expect('index.carousel.active', report.index.carousel.active, 1);
expect('index.carousel.visible', report.index.carousel.visible, 1);
expect('index.carousel.paused', report.index.carousel.paused, 'paused');
const slide0 = (typeof ARCHIVE.hero.slides[0] === 'string' ? ARCHIVE.hero.slides[0] : ARCHIVE.hero.slides[0].file);
  expect('index.heroBg', idx.heroBg, (GALLERY_MAP && GALLERY_MAP[slide0]) ? GALLERY_MAP[slide0].split('/').pop() : slide0);
expect('index.lightbox.open', report.index.lightbox.open, true);
expect('index.lightbox.counter', report.index.lightbox.counter, '01/' + pad2((GALLERY_INDEX && GALLERY_INDEX.together) ? GALLERY_INDEX.together.length : ARCHIVE.together.length));
expect('index.lightboxClosed', report.index.lightboxClosed, true);
expect('index.duoOpen.side', report.index.duoOpen.side, 'left');
expect('index.duoOpen.openClass', report.index.duoOpen.openClass, true);
expect('index.about段落', report.index.aboutCount !== 0, true);
expect('index.duoOpen.expanded', report.index.duoOpen.expanded, 'true');
expect('index.duoOpen.latin', report.index.duoOpen.latin, ARCHIVE.characters[0].latin);
expect('index.duoOpen.cta', report.index.duoOpen.cta, 'character.html?id=a-su');
expect('index.duoOpen.height>150', report.index.duoOpen.h > 150, true);
expect('index.duoOpen.cue', report.index.duoOpen.cue, ARCHIVE.characters[0].name + '，' + ARCHIVE.labels.hints.cueEnter);
expect('index.duoOpen.enterVisible', report.index.duoOpen.enterVisible, true);
expect('index.instructions', idx.instructions, false);
expect('index.glass', idx.glass.includes('blur('), true);
expect('index.duoSwitch.side', report.index.duoSwitch.side, 'right');
expect('index.duoSwitch.latin', report.index.duoSwitch.latin, ARCHIVE.characters[1].latin);
expect('index.duoSwitch.expanded', report.index.duoSwitch.expanded, 'true');
expect('index.duoClosed.height', report.index.duoClosed, 0);
expect('index.resetSubtitle', report.index.closedColor, idx.subtitleColor);
for (const [state, color] of [['duoOpen', 'rgb(47, 128, 189)'], ['duoSwitch', 'rgb(139, 163, 31)']]) {
  const preview = report.index[state];
  expect(state + '.headingColor', preview.headingColor, idx.headingColor);
  expect(state + '.subtitleColor', preview.subtitleColor, color);
  expect(state + '.subtitleVisible', preview.subtitleVisible, true);
  expect(state + '.gap', preview.gap, 0);
  expect(state + '.hasCloseButton', preview.hasCloseButton, false);
}
expect('index.theme', idx.theme, 'day');
expect('index.accentDefault（默认灰）', idx.accentDefault, '#8d97a3');
expect('index.duoOpen.accent（选中变蓝）', report.index.duoOpen.accent, '#2f80bd');
expect('index.duoSwitch.accent（切换变黄绿）', report.index.duoSwitch.accent, '#8ba31f');
expect('index.toggle.theme', report.index.toggle.theme, 'night');
expect('index.toggle.label', report.index.toggle.label, '切换到白天');
expect('index.toggle.pressed', report.index.toggle.pressed, 'true');
expect('index.toggle.bg（主题黑）', report.index.toggle.bg, 'rgb(8, 9, 11)');
expect('pairBack.theme（整组换回白天）', report.index.pairBack.theme, 'day');

  /* 主题组 */
  /* 特效不串味：黑白日里这些层必须完全透明 */
  const fxKeys = ['stars', 'trail', 'vign', 'stage', 'xtTrail'];
  fxKeys.forEach((k) => {
    expect('day.fx.' + k + '（应为 0）', report.index.fxDay[k], '0');
    expect('night.fx.' + k + '（应为 0）', report.index.fxNight[k], '0');
  });
  expect('pairBtn.exists', report.index.pairBtn.exists, true);
  expect('pairBtn.label', report.index.pairBtn.label, '切换到极限');
  expect('pairBtn.pressed（默认关闭）', report.index.pairBtn.pressed, 'false');
  expect('pairBtn.oldButtonsGone', report.index.pairBtn.oldGone, true);
  expect('index.plusLayer', report.index.checks.plusLayer, true);
  expect('index.plusCells > 100', report.index.checks.plusCells > 100, true);
  /* ??? 之后：夜晚 → 星空 */
  expect('index.scifi.theme', report.index.scifi.theme, 'scifi');
  expect('index.scifi.label', report.index.scifi.label, '切换到极限');
  expect('index.scifi.pairOn', report.index.scifi.pairOn, true);
  expect('index.scifi.pressed', report.index.scifi.pairPressed, 'true');
  expect('index.scifi.stars', report.index.scifi.stars, true);
  expect('index.scifi.orbRings', report.index.scifi.orbRings, 0);
  expect('index.scifi.trailCanvas', report.index.scifi.trailCanvas, true);
  expect('index.scifi.frame', report.index.scifi.frame, true);
  expect('index.scifi.bg（深空底）', report.index.scifi.bg, 'rgb(4, 7, 12)');
  /* 主按钮在组内翻转：星空 → 极限 */
  expect('extreme.theme', report.index.extreme.theme, 'extreme');
  expect('extreme.label', report.index.extreme.label, '切换到星空');
  expect('extreme.pressed', report.index.extreme.pressed, 'false');
  expect('extreme.layout', report.index.extremeLayout, report.index.lightLayout);
  expect('extreme.cutClear', report.index.extreme.cutClear, true);
  expect('extreme.subtitleWeight', report.index.extreme.subtitleWeight, '500');
  expect('extreme.glass', report.index.extreme.glass, 'rgba(255, 255, 255, 0.5)');
  expect('extreme.gold', report.index.extreme.gold, 'rgb(189, 141, 48)');
  expect('extreme.blue', report.index.extreme.blue, 'rgb(0, 47, 167)');
  expect('extreme.button', report.index.extreme.button, 'rgb(196, 30, 22)');
  expect('extreme.marker', report.index.extreme.marker, 'rgb(227, 43, 26)');
  expect('extreme.birds', report.index.extreme.birds, 2);
  expect('extreme.shortStroke', report.index.ink.short, 0);
  expect('extreme.longStroke', report.index.ink.long, 1);
  expect('extreme.trailAccessible', report.index.extreme.trailAccessible, true);
  expect('extreme.ink.drawn', report.index.ink.drawn, true);
  expect('extreme.ink.cleared', report.index.ink.cleared, true);
  expect('extreme.trail（飞鸟轨迹层）', report.index.extreme.trail, true);
  expect('extreme.stage（平面图层）', report.index.extreme.stage, true);
  expect('extreme.decorationsSilent', report.index.extreme.decorationsSilent, true);
  /* 再点：整组换回白天 */
  expect('pairBack.label', report.index.pairBack.label, '切换到夜晚');
  expect('pairBack.pairOn', report.index.pairBack.pairOn, false);
expect('nav.afterFirstClick', report.nav.afterFirst, 'index.html');
expect('nav.afterSecondClick', report.nav.afterSecond, 'character.html?id=a-su');
expect('nav.afterSwitch', report.nav.afterSwitch, ['pugua', 'extreme', 'true']);
expect('nav.afterBack', report.nav.afterBack, ['a-su', 'scifi', 'true']);
expect('nav.legacyLink', report.nav.legacyLink, ['?id=pugua&theme=extreme#gallery', 'extreme', 'extreme', true]);

const asu = report['a-su'].checks;
expect('a-su.items', asu.items, EXPECT.byId['a-su'].items);
expect('a-su.fields', asu.fields, EXPECT.byId['a-su'].fields);
expect('a-su.tbd', asu.tbd, EXPECT.byId['a-su'].tbd);
expect('a-su.emptySlots', asu.emptySlots, EXPECT.byId['a-su'].slots);
expect('a-su.plateImg', asu.plateImg, true);
expect('a-su.theme', asu.theme, 'day');
expect('a-su.charTheme', asu.charTheme, 'a-su');
expect('a-su.crossLink', asu.xcard, 'character.html?id=pugua');
expect('a-su.lightbox.open', report['a-su'].lightbox.open, true);

const pug = report.pugua.checks;
expect('pugua.items', pug.items, EXPECT.byId['pugua'].items);
expect('pugua.fields', pug.fields, EXPECT.byId['pugua'].fields);
expect('pugua.tbd', pug.tbd, EXPECT.byId['pugua'].tbd);
expect('pugua.emptySlots', pug.emptySlots, EXPECT.byId['pugua'].slots);
expect('pugua.plateImg', pug.plateImg, true);
expect('pugua.filterTest.items', report.pugua.filterTest.items, EXPECT.byId['pugua'].catCount['头像'] || 0);
expect('pugua.filterTest.emptySlots', report.pugua.filterTest.emptySlots, 0);

const fi = report['file-index'].checks;
expect('file-index.duoItems', fi.duoItems, 2);
expect('file-index.css', fi.bg, 'rgb(243, 245, 247)');   /* 默认白天主题底色 */
expect('file-index.heroImg', fi.heroImgOk, true);

const mob = report['index-mobile'];
expect('mobile.vw', mob.checks.vw, 390);
expect('mobile.column', mob.checks.column, 'row');   /* 手机上索引条也是左右并排 */
expect('mobile.detailClosed', mob.checks.detailClosed, true);
expect('mobile.tapOpen.side', mob.tapOpen.side, 'right');
expect('mobile.tapOpen.latin', mob.tapOpen.latin, ARCHIVE.characters[1].latin);
expect('mobile.tapOpen.expanded', mob.tapOpen.expanded, 'true');
expect('mobile.tapOpen.height>250', mob.tapOpen.h > 250, true);
expect('mobile.tapOpen.infoHalfWidth', mob.tapOpen.infoWidth < 240, true);   /* 展开面板仍是插画一侧 + 文字一侧 */

for (const [name, r] of Object.entries(report)) {
  if (!r || !r.checks) continue;
  expect(name + '.fixedHeader', r.checks.fixedHeader, true);
  expect(name + '.overflow', r.checks.overflow, false);
  const broken = r.checks.broken.broken;
  if (broken.length) failedAssertions.push(`${name} broken images: ${broken.join(', ')}`);
  expect(name + '.introRemoved', r.checks.introRemoved, true);
  expect(name + '.headerAcrossTop', r.checks.headerAcrossTop, true);
  const errs = r.console.filter((c) => c.type === 'error');
  if (errs.length) failedAssertions.push(`${name} console errors: ${JSON.stringify(errs)}`);
  if (r.exceptions.length) failedAssertions.push(`${name} exceptions: ${JSON.stringify(r.exceptions)}`);
  if (r.logs.length) failedAssertions.push(`${name} log errors: ${JSON.stringify(r.logs)}`);
  if (r.failed.length) failedAssertions.push(`${name} network failures: ${JSON.stringify(r.failed)}`);
}

writeFileSync(`${OUTDIR}/report.json`, JSON.stringify({ report, failedAssertions }, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log('\n===== ASSERTIONS =====');
if (failedAssertions.length) {
  failedAssertions.forEach((f) => console.log('FAIL  ' + f));
  process.exitCode = 1;
} else {
  console.log('ALL PASS');
}
await send('Browser.close').catch(() => {});
