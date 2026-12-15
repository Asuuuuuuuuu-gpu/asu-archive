/* ==========================================================================
   site.js — 渲染与交互
   依赖 data.js 里的 window.ARCHIVE，不需要任何框架 / 构建工具
   ========================================================================== */
(function () {
  'use strict';

  var D = window.ARCHIVE;

/* ---------------------------------------------------------------- 界面文字 */
function L(path, fallback) {
  var v = (D && D.labels) || {};
  var ks = String(path).split('.');
  for (var i = 0; i < ks.length; i++) { v = (v == null) ? v : v[ks[i]]; }
  return (typeof v === 'string' && v) ? v : (fallback || '');
}
function applyLabels() {
  $$('[data-label]').forEach(function (el) {
    var v = L(el.getAttribute('data-label'), null);
    if (v) el.textContent = v;
  });
  $$('[data-label-short]').forEach(function (el) {
    var v = L(el.getAttribute('data-label-short'), null);
    if (v) el.setAttribute('data-short', v);
  });
  var ti = ((D.labels || {}).titles || {})[document.body.dataset.page || 'index'];
  if (ti) document.title = ti;
}
  if (!D) return;

  /* 点阵背景里的字：'archive' 或角色 id（模块级，首页与角色页共用） */
  function paintPlusText(key) {
    window.__PLUS_TEXT__ = key;
    if (window.__PLUS_FIELD__) window.__PLUS_FIELD__.setText(key);
  }

  var IMG = 'assets/img/';
  /* 单文件构建时 window.__IMG__ 里是 base64；正常目录版继续走 assets/img/ */
  function img(file) {
    if (window.__IMG__ && window.__IMG__[file]) return window.__IMG__[file];
    /* 图片放在 assets/img/gallery/<主文件夹>/ 里，由 tools/scan-gallery.mjs 登记路径 */
    if (window.GALLERY_MAP && window.GALLERY_MAP[file]) return IMG + window.GALLERY_MAP[file];
    return IMG + file;
  }
  /* 跨页先盖住旧画面，目标页从同一张素色底开始，避免两张插画直接交叠。 */
  var departure = null;
  var themeScan = null;
  var routeKey = 'asu-archive-entry';
  var motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');

  function clearDeparture() {
    if (departure) departure.remove();
    departure = null;
  }

  function nav(href) {
    if (typeof window.__ARCHIVE_ROUTE__ === 'function') { window.__ARCHIVE_ROUTE__(href); return; }
    if (departure) return;
    if (themeScan) {
      themeScan.skipTransition();
      if (document.body.dataset.theme !== theme) applyTheme(theme);
    }
    var target = new URL(href, location.href);
    /* 特殊主题随站内跳转传递。文件预览或存储受限时普通主题也走这条路径。 */
    if (pairOf(theme) === 'other' || location.protocol === 'file:' || (storedTheme() || 'day') !== theme) {
      target.searchParams.set('theme', theme);
    }
    if (motionPreference.matches || !Element.prototype.animate) { location.href = target.href; return; }

    // 字标跟随目的页，返回首页的色块跟随来源角色。
    var role = target.searchParams.get('id');
    var from = !role && document.body.dataset.page === 'character' ? document.body.dataset.char : null;
    var veil = document.createElement('div');
    veil.className = 'departure';
    veil.setAttribute('aria-hidden', 'true');
    veil.dataset.role = role || from || 'a-su';
    var paper = document.createElement('div');
    paper.className = 'departure__paper';
    veil.appendChild(paper);
    /* 能传递状态时，旧页与目标页各闪一次。禁用存储时两次都由目标页完成。 */
    try {
      sessionStorage.setItem(routeKey, JSON.stringify({ url: target.href, from: from, at: Date.now() }));
      veil.appendChild(entryCaption(role));
    } catch (_) {
      if (from) target.searchParams.set('from', from);
    }
    document.body.appendChild(veil);
    departure = veil;

    function commit() {
      if (departure !== veil) return;
      location.href = target.href;
    }
    var cover = theme === 'extreme' ? [
      { clipPath: 'polygon(0 0,0 0,-24% 100%,0 100%)' },
      { clipPath: 'polygon(0 0,124% 0,100% 100%,0 100%)' }
    ] : [
      { maskPosition: '100% 0%', opacity: .35 },
      { maskPosition: '12% 0%', opacity: 1, offset: .6 },
      { maskPosition: '0% 0%', opacity: 1 }
    ];
    var fade = paper.animate(cover, { duration: 205, easing: 'cubic-bezier(.38,0,.4,1)', fill: 'forwards' });
    fade.finished.then(commit, commit);
  }

  function entryCaption(role) {
    var caption = document.createElement('div');
    caption.className = 'intro__caption';
    caption.lang = 'en';
    var fallback = role === 'a-su' ? 'for Asu' : role === 'pugua' ? 'for PuGua' : 'for Asu&PuGua';
    caption.innerHTML = '<span></span><small></small>';
    caption.firstChild.textContent = L('transition.title', 'Archive');
    caption.lastChild.textContent = L('transition.' + (role || 'index'), fallback);
    return caption;
  }

  function entryState() {
    var previous;
    try {
      previous = JSON.parse(sessionStorage.getItem(routeKey));
      sessionStorage.removeItem(routeKey);
    } catch (_) {}
    var continued = previous && previous.url === location.href && Date.now() - previous.at < 10000;
    var from = continued && previous.from;
    if (document.body.dataset.page === 'index') {
      // 禁用会话存储时只读取一次来源，刷新首页仍走常规开场。
      var url = new URL(location.href);
      var fallback = url.searchParams.get('from');
      if (fallback === 'a-su' || fallback === 'pugua') {
        from = from || fallback;
        url.searchParams.delete('from');
        try { history.replaceState(history.state, '', url.href); } catch (_) {}
      }
    }
    return { role: document.body.dataset.char, from: from, continued: !!continued };
  }

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  var reduceMotion = motionPreference.matches;

  /* ---------------------------------------------------------------- 主题开关 */
  var theme;
  var THEME_KEY = 'asu-archive-theme';
  var LIVE_KEY = 'asu-archive-live';

  function storedTheme() {
    var live, base;
    try { live = sessionStorage.getItem(LIVE_KEY); } catch (_) {}
    if (live === 'heaven') return 'extreme';
    if (live === 'extreme' || live === 'scifi') return live;
    try { base = localStorage.getItem(THEME_KEY); } catch (_) {}
    return base === 'night' || base === 'day' ? base : null;
  }

  /* 白天/夜晚跨次保存，极限/星空只保留在当前标签页。 */
  function writeTheme(t) {
    if (pairOf(t) === 'other') {
      try { sessionStorage.setItem(LIVE_KEY, t); } catch (_) {}
    } else {
      try { sessionStorage.removeItem(LIVE_KEY); } catch (_) {}
      try { localStorage.setItem(THEME_KEY, t); } catch (_) {}
    }
  }

  /* 保留角色 id 和锚点，防止刷新时旧参数覆盖新选择。 */
  function syncThemeParam(t) {
    var url = new URL(location.href);
    if (!url.searchParams.has('theme') || url.searchParams.get('theme') === t) return;
    url.searchParams.set('theme', t);
    try { history.replaceState(history.state, '', url.href); } catch (_) {}
  }

  /* ---------------------------------------------------------------- 主题组
     主题是成对的：白天的对面是夜晚，极限的对面是星空。
     日月图标在组内切换，图层图标切换组。 */
  var PAIRS = {
    real: { a: 'day', b: 'night', la: '白天', lb: '夜晚' },
    other: { a: 'extreme', b: 'scifi', la: '极限', lb: '星空' }
  };

  function pairOf(t) {
    return t === 'extreme' || t === 'scifi' ? 'other' : 'real';
  }

  function applyTheme(t) {
    document.body.dataset.theme = t;

    var p = pairOf(t);
    var P = PAIRS[p];
    var isB = t === P.b;
    document.documentElement.classList.toggle('dark', isB);
    document.documentElement.style.colorScheme = isB ? 'dark' : 'light';
    var swatch = $('meta[name="theme-color"]');
    if (swatch) swatch.content = isB ? '#10151c' : '#f1f4f6';

    var btn = $('#themeToggle');
    if (btn) {
      btn.classList.toggle('is-night', isB);
      btn.setAttribute('aria-pressed', isB ? 'true' : 'false');
      btn.title = '切换到' + (isB ? P.la : P.lb);
      btn.setAttribute('aria-label', btn.title);
    }

    var pt = $('#pairToggle');
    if (pt) {
      pt.classList.toggle('is-on', p === 'other');
      pt.setAttribute('aria-pressed', p === 'other' ? 'true' : 'false');
      var otherPair = PAIRS[p === 'other' ? 'real' : 'other'];
      pt.title = '切换到' + (isB ? otherPair.lb : otherPair.la);
      pt.setAttribute('aria-label', pt.title);
    }

    if (window.__SF_ATMOSPHERE__) window.__SF_ATMOSPHERE__.refresh();
    if (window.__EXTREME_ATMOSPHERE__) window.__EXTREME_ATMOSPHERE__.refresh();
  }

  function initTheme() {
    var root = document.documentElement;
    theme = root.dataset.initialTheme || storedTheme() || 'day';
    delete root.dataset.initialTheme;
    applyTheme(theme);
    if (theme === 'extreme' || new URLSearchParams(location.search).has('theme')) {
      writeTheme(theme);
      syncThemeParam(theme);
    }

    window.addEventListener('pageshow', function (e) {
      if (!e.persisted) return;
      clearDeparture();
      theme = storedTheme() || theme;
      syncThemeParam(theme);
      applyTheme(theme);
    });

    /* 点击就保存选择，不等浏览器完成换色快照，避免紧接着跳页时丢失。 */
    function changeTheme(next) {
      if (departure) return;
      theme = next;
      writeTheme(next);
      syncThemeParam(next);
      if (themeScan) themeScan.skipTransition();
      if (!document.startViewTransition || motionPreference.matches) {
        applyTheme(next);
        return;
      }
      var transition = document.startViewTransition(function () {
        if (theme !== next) return;
        root.dataset.scanFrom = document.body.dataset.theme;
        root.dataset.scan = next;
        applyTheme(next);
      });
      themeScan = transition;
      function clearScan() {
        if (themeScan !== transition) return;
        delete root.dataset.scan;
        delete root.dataset.scanFrom;
        themeScan = null;
      }
      // 连点时浏览器会拒绝上一帧的 ready，换色回调仍会执行。
      transition.ready.catch(function (error) {
        if (error.name !== 'AbortError') console.warn(error);
      });
      transition.finished.then(clearScan, clearScan);
    }

    /* 同亮度主题切换 */
    var pt = $('#pairToggle');
    if (pt) {
      pt.addEventListener('click', function () {
        if (pairOf(theme) === 'real') changeTheme(theme === 'night' ? 'scifi' : 'extreme');
        else changeTheme(theme === 'scifi' ? 'night' : 'day');
      });
    }

    /* 主按钮：在当前的组里翻转 */
    var btn = $('#themeToggle');
    if (!btn) return;
    btn.addEventListener('click', function () {
      var P = PAIRS[pairOf(theme)];
      changeTheme(theme === P.a ? P.b : P.a);
    });
  }

  /* 图片加载失败时的兜底（本地删了图也不会整块塌掉） */
  document.addEventListener('error', function (e) {
    var t = e.target;
    if (!t || t.tagName !== 'IMG' || t.dataset.broken || t.classList.contains('js-moe')) return;
    t.dataset.broken = '1';
    var box = document.createElement('div');
    box.className = 'img-missing';
    box.textContent = 'IMAGE NOT FOUND · ' + (t.dataset.file || '');
    t.replaceWith(box);
  }, true);

  /* ---------------------------------------------------------------- 数字统计 */
  /* 与画廊共用索引。系列占一个展示位置，插图数按文件统计。 */
  function galleryItems(id, fallback) {
    var items = window.GALLERY && window.GALLERY[id];
    if (!items) return fallback;
    return items.map(function (it) {
      var series = it.type === 'series' ? it.files : null;
      return {
        file: series ? it.cover : it.file,
        title: it.title,
        note: it.note || '',
        cat: it.cat || (series ? '系列' : '单图'),
        series: series,
        count: series ? series.length : 0
      };
    });
  }

  function characterById(id) {
    return D.characters.find(function (c) { return c.id === id; });
  }

  function imageCount(items) {
    return items.reduce(function (total, it) { return total + (it.count || 1); }, 0);
  }

  function archiveCount() {
    var files = new Set();
    function collect(it) {
      (it.series || [it.file]).forEach(function (file) { files.add(img(file)); });
    }
    D.characters.forEach(function (c) { galleryItems(c.id, c.images).forEach(collect); });
    galleryItems('together', D.together).forEach(collect);
    return files.size;
  }

  function galleryStats(items) {
    var categories = new Set(items.map(function (it) { return it.cat; }));
    return '<span>插图 <b>' + pad2(imageCount(items)) + '</b> 张</span>' +
      '<span>分类 <b>' + pad2(categories.size) + '</b></span>';
  }

  function openArtwork(items, index) {
    var item = items[index];
    if (!item.series) {
      LB.open(items, index);
      return;
    }
    LB.open(item.series.map(function (file, k) {
      var entry = D.together.find(function (it) { return img(it.file) === img(file); });
      var map = window.GALLERY_MAP || {};
      var title = map['__title__' + file];
      return {
        file: file,
        title: title || (item.title + ' · ' + pad2(k + 1)),
        note: map['__note__' + file] ?? ((entry && entry.note) || item.note),
        cat: item.cat
      };
    }), 0);
  }

  var pad2 = function (n) { return (n < 10 ? '0' : '') + n; };
  /* 「A_SU」和「A_su」这种同名中英写法，只显示一次 */
  var sameName = function (c) {
    return String(c.name).toLowerCase() === String(c.latin).toLowerCase();
  };

  /* 首页与档案页共用进场，锚点、历史恢复和减少动态效果直接显示内容。 */
  function initEntrance() {
    var entry = entryState();
    if (motionPreference.matches || (location.hash && location.hash !== '#index')) return;
    var navigation = performance.getEntriesByType('navigation')[0];
    if (navigation && navigation.type === 'back_forward') return;

    var art = $('.hero__bg, .dh__plate-order');
    if (!art || !art.getAnimations) return;
    var intro = document.createElement('div');
    intro.className = 'intro';
    intro.dataset.role = entry.role || entry.from || 'a-su';
    if (entry.from) intro.classList.add('is-return');
    if (entry.continued) intro.classList.add('is-continued');
    intro.setAttribute('aria-hidden', 'true');
    var field = document.createElement('div');
    field.className = 'intro__field';
    intro.appendChild(field);
    var mark = document.createElement('div');
    mark.className = 'intro__mark';
    /* 圆环与短进度条共享归一化路径，始终一起走完。 */
    var tracks = '<circle class="intro__ring" cx="200" cy="200" r="184" pathLength="1" transform="rotate(-90 200 200)"/>' +
      '<path class="intro__bar" d="M165 234H235" pathLength="1"/>';
    mark.innerHTML =
      '<svg class="intro__meter" viewBox="0 0 400 400" fill="none" aria-hidden="true">' +
        '<g class="intro__track">' + tracks + '</g>' +
        '<g class="intro__progress">' + tracks + '</g>' +
        '<path class="intro__ticks" d="M200 5v7m0 376v7M5 200h7m376 0h7"/>' +
      '</svg>';
    mark.appendChild(entryCaption(entry.role));
    intro.appendChild(mark);
    document.body.classList.add('is-entering');
    document.body.appendChild(intro);

    function clearIntro(event) {
      if (event.target === intro && event.animationName === 'intro-exit') intro.remove();
    }
    intro.addEventListener('animationend', clearIntro);
    intro.addEventListener('animationcancel', clearIntro);

    /* 所有入场动画结束后移除标记，避免切换动效偏好时重复播放。 */
    var arrivals = art.getAnimations({ subtree: true }).filter(function (animation) {
      return ['insert-art', 'art-in', 'slide-in', 'portrait-in'].includes(animation.animationName);
    });
    Promise.allSettled(intro.getAnimations().concat(arrivals).map(function (a) { return a.finished; })).then(function () {
      document.body.classList.remove('is-entering');
      intro.remove();
    });
  }

  /* ---------------------------------------------------------------- 顶栏 */
  function initTopbar() {
    var bar = $('#topbar');
    if (!bar) return;
    var links = $$('.nav a[href^="#"]', bar);
    var sections = links.map(function (link) { return $(link.hash); });
    var current;
    function tick() {
      bar.classList.toggle('is-stuck', window.scrollY > 24);
      var index = -1;
      sections.forEach(function (section, i) {
        if (section && section.getBoundingClientRect().top <= window.innerHeight * .32) index = i;
      });
      if (window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2) index = sections.length - 1;
      if (index === current) return;
      current = index;
      links.forEach(function (link, i) {
        link.classList.toggle('is-active', i === current);
        if (i === current) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }
    tick();
    window.addEventListener('scroll', tick, { passive: true });
    window.addEventListener('resize', tick, { passive: true });
  }

  /* ---------------------------------------------------------------- 鼠标视差 */
  function initParallax() {
    var bg = $('.hero__bg');
    if (!bg || reduceMotion) return;
    if (window.matchMedia('(hover: none)').matches) return;
    var raf = 0, tx = 0, ty = 0;
    window.addEventListener('pointermove', function (e) {
      tx = (e.clientX / window.innerWidth - 0.5) * -20;
      ty = (e.clientY / window.innerHeight - 0.5) * -14;
      if (raf) return;
      raf = window.requestAnimationFrame(function () {
        raf = 0;
        bg.style.setProperty('--px', tx.toFixed(1) + 'px');
        bg.style.setProperty('--py', ty.toFixed(1) + 'px');
      });
    }, { passive: true });
  }

  /* ---------------------------------------------------------------- 滚动进场 */
  var io = null;
  function initReveal() {
    var items = $$('[data-reveal]').filter(function (el) { return !el.dataset.observed; });
    items.forEach(function (el) { el.dataset.observed = '1'; });
    if (!('IntersectionObserver' in window) || reduceMotion) {
      items.forEach(function (el) { el.classList.add('is-in'); });
      return;
    }
    if (!io) {
      io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) {
            en.target.classList.add('is-in');
            io.unobserve(en.target);
          }
        });
      }, { rootMargin: '0px 0px -10% 0px', threshold: 0.06 });
    }
    items.forEach(function (el) { io.observe(el); });
  }

  /* ---------------------------------------------------------------- 灯箱 */
  var LB = (function () {
    var root, imgEl, tEl, sEl, cEl, totEl, catEl, prevB, nextB, closeB;
    var list = [], idx = 0, lastFocus = null, bound = false;

    function build() {
      root = document.createElement('div');
      root.className = 'lb';
      root.id = 'lb';
      root.setAttribute('role', 'dialog');
      root.setAttribute('aria-modal', 'true');
      root.setAttribute('aria-label', '图集预览');
      root.innerHTML =
        '<div class="lb__top"><span><b id="lbCount">01</b> / <span id="lbTotal">01</span></span>' +
        '<span id="lbCat">—</span></div>' +
        '<div class="lb__stage"><img class="lb__img" id="lbImg" alt=""></div>' +
        '<div class="lb__bar">' +
          '<div class="lb__meta"><div class="t" id="lbTitle"></div><div class="s" id="lbNote"></div></div>' +
          '<div class="lb__nav">' +
            '<button class="lb__btn" id="lbPrev" aria-label="上一张">&lsaquo;</button>' +
            '<button class="lb__btn" id="lbNext" aria-label="下一张">&rsaquo;</button>' +
            '<button class="lb__btn" id="lbClose" aria-label="关闭">&times;</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(root);

      imgEl = $('#lbImg', root); tEl = $('#lbTitle', root); sEl = $('#lbNote', root);
      cEl = $('#lbCount', root); totEl = $('#lbTotal', root); catEl = $('#lbCat', root);
      prevB = $('#lbPrev', root); nextB = $('#lbNext', root); closeB = $('#lbClose', root);

      prevB.addEventListener('click', function () { step(-1); });
      nextB.addEventListener('click', function () { step(1); });
      closeB.addEventListener('click', close);
      root.addEventListener('click', function (e) {
        if (e.target === root || e.target.classList.contains('lb__stage')) close();
      });
    }

    function draw() {
      var it = list[idx];
      if (!it) return;
      imgEl.dataset.file = it.file;
      imgEl.src = img(it.file);
      imgEl.alt = it.title || '';
      tEl.textContent = it.title || '';
      sEl.textContent = it.note || '';
      catEl.textContent = it.cat || 'ARCHIVE';
      cEl.textContent = pad2(idx + 1);
      totEl.textContent = pad2(list.length);
      var single = list.length < 2;
      prevB.disabled = single; nextB.disabled = single;
      cEl.parentNode.style.visibility = '';
      if (single) { prevB.style.visibility = 'hidden'; nextB.style.visibility = 'hidden'; }
      else { prevB.style.visibility = ''; nextB.style.visibility = ''; }
    }

    function step(d) {
      if (list.length < 2) return;
      idx = (idx + d + list.length) % list.length;
      draw();
    }

    function open(items, start) {
      if (!items || !items.length) return;
      if (!root) build();
      list = items; idx = start || 0;
      lastFocus = document.activeElement;
      document.body.classList.add('is-locked');
      $('main').inert = true;
      $('#topbar').inert = true;
      root.classList.add('is-open');
      draw();
      if (!bound) {
        bound = true;
        document.addEventListener('keydown', function (e) {
          if (!root.classList.contains('is-open')) return;
          if (e.key === 'Escape') { e.preventDefault(); close(); }
          else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
          else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
        });
      }
      closeB.focus({ preventScroll: true });
    }

    function close() {
      if (!root) return;
      root.classList.remove('is-open');
      document.body.classList.remove('is-locked');
      $('main').inert = false;
      $('#topbar').inert = false;
      if (lastFocus && lastFocus.focus) lastFocus.focus();
    }

    return { open: open, close: close };
  })();

  /* ---------------------------------------------------------------- 首页大图轮换 */
  function initHeroSlides(h) {
    var raw = (h.slides && h.slides.length) ? h.slides : [h.image];
    var slides = raw.map(function (s) {
      return typeof s === 'string'
        ? { file: s, art: false, char: '' }
        : { file: s.file, art: !!s.art, char: s.char || '', pos: s.pos || '', tone: s.tone || '', portrait: !!s.portrait };
    });
    var heroEl = $('#index');
    function paintSlideMeta(s) {
      if (!heroEl) return;
      heroEl.dataset.slide = s.art ? 'art' : 'photo';
      if (s.art && s.char) heroEl.dataset.slideChar = s.char;
      else delete heroEl.dataset.slideChar;
      paintPlusText(s.art && s.char ? s.char : 'archive');
    }
    var layers = $$('.hero__slide');
    var nav = $('#heroNav');
    var dotsWrap = $('#heroDots');
    if (!layers.length) return;

    function setLayer(layer, slide, src, source) {
      layer.dataset.file = slide.file;
      layer.dataset.kind = slide.art ? 'art' : 'photo';
      layer.parentElement.dataset.role = slide.art ? slide.char : '';
      layer.dataset.tone = slide.tone || '';
      layer.style.objectPosition = slide.pos || '';
      var role = slide.char && characterById(slide.char);
      layer.alt = role ? role.name : '双人插画';
      layer.classList.toggle('is-portrait', source ? source.naturalHeight > source.naturalWidth : !!slide.portrait);
      layer.src = src;
    }

    /* 首张直接展示，后续插画等切换时预载。 */
    var first = layers[0];
    first.addEventListener('load', function () {
      first.classList.toggle('is-portrait', first.naturalHeight > first.naturalWidth);
    }, { once: true });
    setLayer(first, slides[0], img(slides[0].file));
    paintSlideMeta(slides[0]);
    first.classList.add('is-on');
    if (layers[1]) layers[1].classList.remove('is-on');

    if (!nav) return;
    if (slides.length < 2) { nav.hidden = true; return; }

    var active = 0, cur = 0, requested = 0, revision = 0;
    var every = h.slideInterval || 20000;
    var motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    var play = $('#heroPlay');
    var paused = motion.matches, visible = true, clock, busy = Promise.resolve();
    var duration = 640;
    dotsWrap.replaceChildren();
    var thumbs = slides.map(function (s, i) {
      var b = document.createElement('button');
      var role = s.char && characterById(s.char);
      b.type = 'button';
      b.className = 'hero__thumb';
      b.setAttribute('aria-label', '第 ' + (i + 1) + ' 张，' + (role ? role.name : '双人插画'));
      var preview = new Image();
      preview.alt = '';
      preview.decoding = 'async';
      preview.fetchPriority = 'low';
      preview.src = img(s.file);
      b.appendChild(preview);
      b.addEventListener('click', function () { go(i, i < cur ? -1 : 1); });
      dotsWrap.appendChild(b);
      return b;
    });
    var meter = $('.hero__meter', nav) || document.createElement('i');
    meter.className = 'hero__meter';
    nav.appendChild(meter);

    /* 进度线本身就是计时器，离开首屏或打开预览时保留当前位置。 */
    function syncClock() {
      play.hidden = !!document.body.dataset.char;
      play.setAttribute('aria-label', paused ? '播放轮播' : '暂停轮播');
      play.classList.toggle('is-paused', paused);
      if (!clock || clock.playState === 'finished') return;
      if (paused || document.hidden || !visible || play.hidden) clock.pause();
      else clock.play();
    }

    function arm() {
      if (clock) clock.cancel();
      clock = meter.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
        { duration: every, fill: 'both' });
      clock.onfinish = function () {
        if (this === clock) go((cur + 1) % slides.length, 1);
      };
      syncClock();
    }

    function paintDots() {
      $('#heroPosition').innerHTML = '<b>' + pad2(cur + 1) + '</b> / ' + pad2(slides.length);
      thumbs.forEach(function (button, i) {
        button.setAttribute('aria-pressed', String(i === cur));
      });
    }

    /* 两层都按整张画布裁切，立绘和竖图的透明区域也能沿同一条斜线交接。 */
    async function wipe(front, back, dir) {
      if (motion.matches) return;
      var options = { duration: duration, fill: 'both', easing: 'cubic-bezier(.65,0,.14,1)' };
      var left = 'polygon(-16% 0, 0 0, -16% 100%, -16% 100%)';
      var fullLeft = 'polygon(-16% 0, 116% 0, 100% 100%, -16% 100%)';
      var right = 'polygon(116% 0, 116% 0, 116% 100%, 100% 100%)';
      var fullRight = 'polygon(0 0, 116% 0, 116% 100%, -16% 100%)';
      var incoming = dir > 0 ? [left, fullLeft] : [right, fullRight];
      var outgoing = dir > 0 ? [fullRight, right] : [fullLeft, left];
      front.classList.add('is-leaving');
      var animations = [
        front.parentElement.animate({ clipPath: outgoing }, { ...options, duration: duration - 16 }),
        back.parentElement.animate({ clipPath: incoming }, options),
        back.animate({ scale: [1.065, 1] }, { duration: duration + 100, easing: 'ease-out' })
      ];
      await Promise.allSettled(animations.slice(0, 2).map(function (a) { return a.finished; }));
      front.classList.remove('is-leaving');
      animations[0].cancel();
      animations[1].cancel();
    }

    /* 请求可以并行解码，退场画布只能在上次裁切完成后复用。 */
    async function go(next, dir) {
      var ticket = ++revision;
      requested = next;
      if (clock) clock.cancel();
      clock = null;
      if (next === cur) { arm(); return; }
      var back = layers[1 - active], front = layers[active];
      var slide = slides[next];
      var pre = new Image();
      pre.src = img(slide.file);
      try {
        await Promise.all([pre.decode(), busy]);
        if (ticket !== revision) return;
        setLayer(back, slide, pre.src, pre);
        await back.decode();
      } catch (err) {
        if (ticket === revision) { requested = cur; arm(); }
        return;
      }
      if (ticket !== revision) return;
      active = 1 - active;
      cur = next;
      paintSlideMeta(slide);
      back.classList.add('is-on');
      front.classList.remove('is-on');
      back.removeAttribute('aria-hidden');
      front.setAttribute('aria-hidden', 'true');
      paintDots();
      busy = wipe(front, back, dir);
      arm();
    }

    $$('.hero__arrow', nav).forEach(function (b) {
      b.addEventListener('click', function () {
        var dir = Number(b.dataset.dir);
        go((requested + dir + slides.length) % slides.length, dir);
      });
    });
    nav.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var dir = e.key === 'ArrowLeft' ? -1 : 1;
      var next = (requested + dir + slides.length) % slides.length;
      if (thumbs.includes(e.target)) thumbs[next].focus({ preventScroll: true });
      go(next, dir);
    });
    play.addEventListener('click', function () {
      paused = !paused;
      syncClock();
    });
    motion.addEventListener('change', function () {
      if (motion.matches) { paused = true; syncClock(); }
    });
    document.addEventListener('visibilitychange', syncClock);
    document.addEventListener('duochange', syncClock);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        visible = entries[0].isIntersecting;
        syncClock();
      }).observe(heroEl);
    }
    paintDots();
    arm();
  }

  /* ---------------------------------------------------------------- 通用片段 */
  function imgTag(file, alt, cls, extra) {
    return '<img class="' + cls + ' js-lazy" src="' + esc(img(file)) + '" alt="' + esc(alt) + '"' +
      ' data-file="' + esc(file) + '" loading="lazy" decoding="async" ' + (extra || '') + '>';
  }

  /* 多图角标：两个重叠的方框 + 张数，用在系列封面上 */
  function countBadge(n) {
    return '<span class="gitem__count" title="多图 · ' + n + ' 张">' +
      '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">' +
      '<rect x="1.7" y="1.7" width="9.2" height="9.2" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/>' +
      '<rect x="5.6" y="5.6" width="8.7" height="8.7" rx="1.5" fill="currentColor" fill-opacity=".22" stroke="currentColor" stroke-width="1.4"/>' +
      '</svg><b>' + pad2(n) + '</b></span>';
  }

  function fieldHTML(f) {
    var v;
    if (f.v == null || f.v === '') {
      v = '<span class="tbd" title="尚未补充">' + esc(L('hints.tbd', '待补充')) + '</span>';
    } else if (f.link) {
      v = '<a href="character.html?id=' + encodeURIComponent(f.link) + '">' + esc(f.v) + '</a>';
    } else {
      v = esc(f.v);
    }
    return '<div class="field' + (f.wide ? ' field--wide' : '') + '">' +
      '<div class="field__k">' + esc(f.k) + '</div>' +
      '<div class="field__v">' + v + '</div></div>';
  }

  function sectionHead(idx, cn, en, meta, reveal) {
    return '<div class="section-head" data-reveal><div class="section-head__idx"><i></i>' + idx + '</div>' +
      '<div class="section-head__t"><h2>' + esc(cn) + '</h2><span>' + esc(en) + '</span></div>' +
      '<div class="section-head__meta">' + (meta || '') + '</div></div>';
  }

  /* ==========================================================================
     首页
     ========================================================================== */
  /* 站名字标。可编辑的标题仍保留原文，改名后自动回退到站点字体。 */
  function wordmark(name) {
    var caps = String(name).toUpperCase();
    if (!['A_SU&PUGUA', 'A_SU', 'PUGUA'].includes(caps)) return esc(name);
    var glyphs = {
      A: [80, 'M0 80 28 0H52L80 80H59L54 64H26L21 80ZM31 48H49L40 19Z'],
      _: [40, 'M0 68H40V83H0Z'],
      S: [66, 'M65 25H45V19L42 16H23L20 19V28L23 31H51L65 45V67L52 80H13L0 67V55H20V61L23 64H42L45 61V52L42 49H14L0 35V13L13 0H52L65 13Z'],
      U: [68, 'M0 0H20V58L25 63H43L48 58V0H68V65L53 80H15L0 65Z'],
      '&': [74, 'M73 80H52L47 74L41 80H12L0 68V47L13 36L6 28V11L17 0H48L58 10V24H41V17L39 15H25L23 17V23L47 49L53 43V35H69V48L58 60ZM18 52V62L21 65H36L22 49Z'],
      P: [65, 'M0 0H52L65 13V42L52 55H20V80H0ZM20 17V38H41L45 34V21L41 17Z'],
      G: [69, 'M0 15 15 0H54L68 14V26H48V21L44 17H25L20 22V58L25 63H44L49 58V50H33V34H69V65L54 80H15L0 65Z']
    };
    var x = 0;
    var letters = caps.split('').map(function (key, i) {
      var glyph = glyphs[key];
      var start = x;
      x += glyph[0] + (key === 'A' || key === '_' ? 2 : 6);
      return '<path style="--i:' + i + '" transform="translate(' + start + ')" d="' + glyph[1] + '"/>';
    }).join('');
    return '<span class="wordmark">' + esc(name) +
      '<svg aria-hidden="true" viewBox="0 0 ' + (x - 2) + ' 84" fill="currentColor" fill-rule="evenodd" preserveAspectRatio="none">' +
      letters + '</svg></span>';
  }

  function renderIndex() {
    var h = D.hero, totalImages = archiveCount();

    /* 回到首页时恢复中性灰。 */
    delete document.body.dataset.char;
    delete document.body.dataset.surface;

    initHeroSlides(h);
    $('#heroTitle').innerHTML =
      '<span class="hero__title-l1">' + wordmark(h.title1) + '</span>' +
      '<span class="hero__title-l2">' + esc(h.title2) + '</span>';
    $('#heroCn').textContent = h.cn;
    $('#heroLead').textContent = h.lead;
    $('#heroStats').innerHTML = [
      [D.characters.length, L('stats.0', '角色')],
      [totalImages, L('stats.1', '插图')],
      [D.categories.length, L('stats.2', '分类')]
    ].map(function (entry) {
      return '<div class="hero__stat"><b>' + pad2(entry[0]) + '</b><span>' + esc(entry[1]) + '</span></div>';
    }).join('');

    var togetherList = galleryItems('together', D.together);
    $('#shotsCount').textContent = imageCount(togetherList) + ' 张插图';
    /* 双人图集：分页（每页 8 张，2 行 × 4 列），图再多也不会把页面拉长到滑不动 */
    var PER_PAGE = 8;
    var pageCount = Math.max(1, Math.ceil(togetherList.length / PER_PAGE));
    var page = 1;

    function paintShots() {
      var start = (page - 1) * PER_PAGE;
      var slice = togetherList.slice(start, start + PER_PAGE);
      $('#shots').classList.toggle('shots--pair', slice.length === 2);
      $('#shots').innerHTML = slice.map(function (t, i) {
        var gi = start + i;
        return '<figure class="shot" role="button" tabindex="0" data-shot="' + gi + '"' +
          ' aria-label="查看 ' + esc(t.title) + '">' +
          imgTag(t.file, t.title, '') +
          (t.count ? countBadge(t.count) : '') +
        '<figcaption class="shot__bar"><span class="shot__no">' + pad2(gi + 1) + '</span>' +
          '<span>' + esc(t.title) + (t.note ? ' · ' + esc(t.note) : '') + '</span></figcaption></figure>';
      }).join('');

      $$('#shots .shot').forEach(function (el) {
        var open = function () {
          openArtwork(togetherList, Number(el.dataset.shot));
        };
        el.addEventListener('click', open);
        el.addEventListener('keydown', function (e) {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
        });
      });

      var pager = $('#shotsPager');
      if (!pager && $('#shots')) {
        pager = document.createElement('div');
        pager.id = 'shotsPager';
        pager.className = 'shots__pager';
        $('#shots').parentNode.insertBefore(pager, $('#shots').nextSibling);
      }
      if (pager) {
        if (pageCount <= 1) {
          pager.hidden = true;
          pager.innerHTML = '';
        } else {
          pager.hidden = false;
          var btns = '<button type="button" class="pg" data-pg="prev"' + (page === 1 ? ' disabled' : '') + ' aria-label="上一页">‹</button>';
          for (var p = 1; p <= pageCount; p++) {
            btns += '<button type="button" class="pg' + (p === page ? ' is-on' : '') + '" data-pg="' + p + '">' + pad2(p) + '</button>';
          }
          btns += '<button type="button" class="pg" data-pg="next"' + (page === pageCount ? ' disabled' : '') + ' aria-label="下一页">›</button>';
          pager.innerHTML = btns + '<span class="shots__pgnum">' + pad2(page) + ' / ' + pad2(pageCount) + '</span>';
          $$('#shotsPager .pg').forEach(function (b) {
            b.addEventListener('click', function () {
              var v = b.dataset.pg;
              if (v === 'prev') page = Math.max(1, page - 1);
              else if (v === 'next') page = Math.min(pageCount, page + 1);
              else page = Number(v);
              paintShots();
              var top = $('#shots');
              if (top && top.getBoundingClientRect().top < 0) top.scrollIntoView({ block: 'start', behavior: 'smooth' });
            });
          });
        }
      }
    }

    paintShots();

    /* 关于：标题与段落来自 data.js，段落里可以带换行 */
    var ab = D.about || {};
    if (ab.title && $('#aboutTitle')) $('#aboutTitle').textContent = ab.title;
    if (ab.subtitle && $('#aboutSub')) $('#aboutSub').textContent = ab.subtitle;
    if ($('#aboutText')) {
      /* 容错：paragraphs 可能是数组，也可能是一整段字符串（旧数据 / 手改） */
      var ps = ab.paragraphs;
      if (typeof ps === 'string') ps = ps.split(/\n\s*\n|\n/);
      if (!Array.isArray(ps)) ps = [];
      $('#aboutText').innerHTML = ps.map(function (t) {
        return '<p>' + esc(String(t).trim()) + '</p>';
      }).join('');
    }

    /* 关于 / 规格 */
    var specTable = (D.about && Array.isArray(D.about.table)) ? D.about.table : [];
    if ($('#spec')) {
      $('#spec').innerHTML = specTable.map(function (r) {
        return '<div class="spec__row"><div class="spec__k">' + esc(r.k || '') + '</div>' +
          '<div class="spec__v">' + esc(/^插图总数[：:]?$/.test(r.k) ? totalImages : r.v || '') + '</div></div>';
      }).join('');
    }
  }

  /* ==========================================================================
     详情页
     ========================================================================== */
  function renderCharacter() {
    var id = window.__CHAR_ID__ || new URLSearchParams(location.search).get('id');
    var c = characterById(id) || D.characters[0];

    var other = D.characters.filter(function (x) { return x.id !== c.id; })[0];
    var galItems = galleryItems(c.id, c.images);

    document.title = c.latin + ' · ' + D.site.name;
    var desc = $('meta[name="description"]');
    if (desc) desc.setAttribute('content', c.name + ' 的角色档案与设定图集 — ' + D.site.name);

    /* 角色页只挂强调色和页面底色。 */
    document.body.dataset.char = c.id;
    paintPlusText(c.id);
    document.body.dataset.surface = 'char';

    /* 左栏 */
    $('#dhLeft').innerHTML =
      '<span class="dh__rule" aria-hidden="true"></span>' +
      '<h1 class="dh__latin">' + wordmark(c.latin) + '</h1>' +
      (sameName(c) ? '' : '<p class="dh__cn">' + esc(c.name) + '</p>') +
      '<div class="dh__tags">' + c.tags.map(function (t) {
        return '<span class="tag">' + esc(t) + '</span>';
      }).join('') + '</div>' +
      '<p class="dh__lead">' + esc(c.lead) + '</p>' +
      '<div class="dh__mini">' +
        '<span>' + esc(c.code) + '</span>' +
        galleryStats(galItems) +
        ((c.emptySlots || []).length ? '<span>空位 <b>' + pad2(c.emptySlots.length) + '</b></span>' : '') +
      '</div>' +
      '<div class="dh__actions">' +
        '<a class="btn" href="#gallery">' + esc(L('buttons.gallery', '查看画廊')) + ' <span class="arw">&rarr;</span></a>' +
        '<a class="btn btn--ghost" href="index.html#index">' + esc(L('buttons.back', '返回索引')) + '</a>' +
      '</div>';

    /* 右栏：立绘裁切头像 + 描边残影；没有裁切就退回旧的头像位 / 空位 */
    var plate = $('#plate');
    $('.dh__inner').dataset.name = D.hero.title2;
    if (c.head && c.head.image) {
      plate.classList.add('plate--head');
      plate.innerHTML =
        '<div class="portrait__grid"></div>' +
        '<span class="portrait__word" aria-hidden="true">' + esc(c.name) + '</span>' +
        '<img class="portrait__ghost" src="' + esc(img(c.head.line || c.head.image)) + '" alt="" aria-hidden="true" decoding="async">' +
        '<img class="portrait__main" src="' + esc(img(c.head.image)) + '" alt="' +
          esc(c.name) + ' 立绘" decoding="async" fetchpriority="high">';
    } else if (c.portrait && c.portrait.image) {
      plate.innerHTML = imgTag(c.portrait.image, c.name + ' 立绘', 'plate__img', '');
    } else {
      plate.innerHTML = '<div class="plate__empty">暂无立绘</div>';
    }

    /* 档案表 */
    $('#dossierGrid').innerHTML = c.fields.map(fieldHTML).join('');

    var galCats = [];
    galItems.forEach(function (i) { if (galCats.indexOf(i.cat) < 0) galCats.push(i.cat); });

    /* 画廊 */
    var gal = (function () {
      var filter = 'ALL';

      function itemHTML(it, i, list) {
        return '<figure class="gitem" role="button" tabindex="0" data-i="' + i + '"' +
          ' style="animation-delay:' + (i * 35) + 'ms" aria-label="查看 ' + esc(it.title) + '">' +
          imgTag(it.file, it.title, '') +
          (it.count ? countBadge(it.count) : '') +
          '<span class="gitem__tag">' + esc(it.cat) + '</span>' +
          '<div class="gitem__ov"><span class="gitem__t">' + esc(it.title) + '</span>' +
          '<span class="gitem__c">' + esc(it.cat) + '</span></div></figure>';
      }

      function slotHTML(s) {
        return '<div class="empty-slot"><b>EMPTY SLOT</b>' +
          '<span>' + esc(s.cat) + ' · ' + esc(s.note || '') + '</span>' +
          '<span>待补充 · 放进 assets/img/ 后改 data.js</span></div>';
      }

      function paint() {
        var list = filter === 'ALL'
          ? galItems.slice().sort(function (a, b) {
              return galCats.indexOf(a.cat) - galCats.indexOf(b.cat);
            })
          : galItems.filter(function (i) { return i.cat === filter; });
        var slots = (c.emptySlots || []).filter(function (s) {
          return filter === 'ALL' || s.cat === filter;
        });

        var html = list.map(function (it, i) { return itemHTML(it, i, list); }).join('');
        html += slots.map(slotHTML).join('');
        $('#masonry').innerHTML = html;

        $$('#masonry .gitem').forEach(function (el) {
          var open = function () {
            openArtwork(list, Number(el.dataset.i));
          };
          el.addEventListener('click', open);
          el.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
          });
        });
      }

      function paintFilters() {
        var all = [['ALL', '全部', galItems.length]].concat(
          galCats.map(function (cat) {
            var n = galItems.filter(function (i) { return i.cat === cat; }).length;
            var empty = (c.emptySlots || []).some(function (s) { return s.cat === cat; });
            return [cat, cat, n, empty];
          }).filter(function (r) { return r[2] > 0 || r[3]; })
        );
        $('#filters').innerHTML = all.map(function (r) {
          var on = filter === r[0] ? ' is-on' : '';
          return '<button class="chip' + on + '" aria-pressed="' + (filter === r[0]) + '" data-filter="' + esc(r[0]) + '">' +
            '<span class="rhombus" style="width:5px;height:5px"></span>' +
            esc(r[1]) + ' <em>' + pad2(r[2]) + '</em></button>';
        }).join('');
        $$('#filters .chip').forEach(function (b) {
          b.addEventListener('click', function () {
            filter = b.dataset.filter;
            $$('#filters .chip').forEach(function (chip) {
              chip.classList.toggle('is-on', chip === b);
              chip.setAttribute('aria-pressed', String(chip === b));
            });
            paint();
            initReveal();
          });
        });
      }

      return {
        init: function () {
          paintFilters();
          paint();
        }
      };
    })();
    gal.init();

    /* 交叉链接 */
    if (other) {
      $('#xcard').href = 'character.html?id=' + encodeURIComponent(other.id);
      $('#xcard').innerHTML =
        '<div>' +
        '<div class="xcard__n">' + esc(other.latin) + '</div>' +
        '<div class="xcard__cn">' + esc(other.name) + '</div></div>' +
        '<div class="xcard__arw">&rarr;</div>';
    } else {
      $('#xcard').parentNode.remove();
    }


  }

  /* ==========================================================================
     首页唯一索引 —— 悬停微放大 / 点一下展开详情 / 再点一下进档案
     ========================================================================== */
  var Duo = (function () {
    var row, detail, openId = null, returnY = null;

    function sideOf(id) { return id === D.characters[0].id ? 'left' : 'right'; }

    function stripHTML() {
      return D.characters.map(function (c, i) {
        var s = i === 0 ? 'left' : 'right';
        return '<button type="button" class="duo__item" data-id="' + esc(c.id) + '"' +
          ' data-side="' + s + '" aria-expanded="false" aria-controls="duoDetail"' +
          ' aria-label="' + esc(c.name + '，' + L('hints.cueOpen', '展开详情')) + '"' +
          ' style="--origin:' + s + ' center">' +
          '<span class="duo__no">' + esc(c.index) + '</span>' +
          '<span class="duo__label"><span class="duo__name">' + esc(c.latin) + '</span>' +
            (sameName(c) ? '' : '<span class="duo__cn">' + esc(c.name) + '</span>') +
          '</span>' +
          '<svg class="duo__cue" viewBox="0 0 24 24" aria-hidden="true">' +
            '<path class="expand" d="M3 12h18M12 3v18"/><path class="enter" d="M4 20 20 4M5 4h15v15"/>' +
          '</svg>' +
        '</button>';
      }).join('');
    }

    function detailHTML(c) {
      var items = galleryItems(c.id, c.images);
      return '<div class="duo__inner">' +
        '<div class="duo__art">' +
          '<img src="' + esc(img(c.card.image)) + '" alt="' + esc(c.name) + ' 插画"' +
            ' data-file="' + esc(c.card.image) + '" decoding="async"' +
            ' onload="this.classList.toggle(\'is-wide\', this.naturalWidth > this.naturalHeight)">' +
        '</div>' +
        '<div class="duo__scrim"></div>' +
        '<div class="duo__info">' +
          '<p class="duo__k"><i></i>' + esc(c.code) + '</p>' +
          '<h3 class="duo__latin">' + wordmark(c.latin) + '</h3>' +
          '<p class="duo__meta">' + esc(c.name) + ' · ' + esc(c.cat) + '</p>' +
          '<div class="duo__tags">' + c.tags.map(function (t) {
            return '<span class="tag">' + esc(t) + '</span>';
          }).join('') + '</div>' +
          '<p class="duo__lead">' + esc(c.lead) + '</p>' +
          '<p class="duo__stats">' + galleryStats(items) + '</p>' +
          '<div class="duo__cta">' +
            '<a class="btn" href="character.html?id=' + encodeURIComponent(c.id) + '">' +
              esc(L('buttons.enter', '进入档案')) + ' <span class="arw">&rarr;</span></a>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    function mark(openIdNow) {
      $$('.duo__item', row).forEach(function (b) {
        var on = b.dataset.id === openIdNow;
        b.classList.toggle('is-open', on);
        b.setAttribute('aria-expanded', on ? 'true' : 'false');
        var hint = on ? L('hints.cueEnter', '进入档案') : L('hints.cueOpen', '展开详情');
        b.setAttribute('aria-label', characterById(b.dataset.id).name + '，' + hint);
      });

      detail.inert = !openIdNow;
      if (openIdNow) document.body.dataset.char = openIdNow;
      else delete document.body.dataset.char;
      document.dispatchEvent(new Event('duochange'));
    }

    function open(id) {
      var c = characterById(id);
      if (!c || openId === id) return;
      if (!openId) returnY = null;
      detail.dataset.side = sideOf(id);
      $('.duo__viewport', detail).innerHTML = detailHTML(c);
      detail.classList.add('is-open');
      openId = id;
      mark(id);
      var panelBottom = detail.getBoundingClientRect().top + $('.duo__inner', detail).offsetHeight;
      if (window.matchMedia('(max-width:820px)').matches && panelBottom > window.innerHeight) {
        if (returnY === null) returnY = window.scrollY;
        window.scrollBy({ top: panelBottom - window.innerHeight + 20, behavior: reduceMotion ? 'instant' : 'smooth' });
      }
    }

    function close() {
      if (!openId) return;
      var previous = $('.duo__item.is-open', row);
      detail.classList.remove('is-open');
      openId = null;
      mark(null);
      if (previous) previous.focus({ preventScroll: true });
      /* 仅在索引还可见时撤销自动滚动，避免用户已翻到下方仍被拖回首屏。 */
      if (returnY !== null && row.getBoundingClientRect().bottom > 0 && window.scrollY > returnY) {
        window.scrollTo({ top: returnY, behavior: reduceMotion ? 'instant' : 'smooth' });
      }
      returnY = null;
    }

    function go(id) {
      nav('character.html?id=' + encodeURIComponent(id));
    }

    function init() {
      row = $('#duoRow');
      detail = $('#duoDetail');

      if (!row || !detail) return;
      row.innerHTML = stripHTML();

      row.addEventListener('click', function (e) {
        var btn = e.target.closest ? e.target.closest('.duo__item') : null;
        if (!btn) return;
        var id = btn.dataset.id;
        if (openId === id) go(id); else open(id);
      });

      document.addEventListener('click', function (e) {
        if (departure || !openId || document.body.classList.contains('is-locked')) return;
        if (e.target.closest('#duoRow, #duoDetail, a, button, .lb')) return;
        if (window.getSelection().isCollapsed) close();
      });

      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && openId && !document.body.classList.contains('is-locked')) close();
      });

    }

    return { init: init, close: close };
  })();

  /* 图片到位再淡入（配合 CSS 的 img.js-lazy） */
  document.addEventListener('load', function (e) {
    var t = e.target;
    if (t && t.tagName === 'IMG' && t.classList.contains('js-lazy')) t.classList.add('is-ready');
  }, true);

  /* ---------------------------------------------------------------- 浏览量（猫娘） */
  function initCounter() {
    var cfg = (D.site && D.site.counter) || {};
    var wraps = $$('.js-counter');
    if (!wraps.length) return;

    /* 本地计数（远端拿不到时用它兜底） */
    var local = 0;
    try {
      local = Number(window.localStorage.getItem('asu-visits') || '0') || 0;
      if (!window.__ARCHIVE_PREVIEW__ && !window.sessionStorage.getItem('asu-visit-once')) {
        local += 1;
        window.localStorage.setItem('asu-visits', local);
        window.sessionStorage.setItem('asu-visit-once', '1');
      }
    } catch (e) {}
    var txt = Number(local || 1).toLocaleString('en-US');

    /* 单文件版里两个视图各有一份页脚，所以用 class 逐个填，不能只取第一个 */
    var base = cfg.base || 'https://count.getloli.com/get/@';
    var slug = String(cfg.name || 'asu-archive').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'asu-archive';
    var url = base + encodeURIComponent(slug) +
              '?theme=' + encodeURIComponent(cfg.theme || 'moebooru');

    wraps.forEach(function (wrap) {
      var img = wrap.querySelector('.js-moe');
      var fb = wrap.querySelector('.js-counter-fallback');
      var num = wrap.querySelector('.js-count');
      if (num) num.textContent = txt;
      if (!img) return;

      var settled = false;
      function fallback() {
        if (settled) return;
        settled = true;
        img.hidden = true;
        if (fb) fb.hidden = false;
      }
      img.addEventListener('load', function () {
        if (img.naturalWidth > 0) { if (fb) fb.hidden = true; img.hidden = false; }
        else fallback();
      }, { once: true });
      img.addEventListener('error', fallback, { once: true });

      /* Moe-counter：一张 SVG 计数图，数字本身就是萌系立绘 */
      if (window.__ARCHIVE_PREVIEW__) fallback();
      else img.src = url;
    });
  }

  /* ---------------------------------------------------------------- 后台静默预热 */
  function initWarmUp() {
    function run() {
      var files = D.characters.filter(function (c) { return c.card; }).map(function (c) { return c.card.image; });
      D.characters.forEach(function (c) {
        if (c.head) {
          if (c.head.image) files.push(c.head.image);
          if (c.head.line) files.push(c.head.line);
        }
        c.images.slice(0, 3).forEach(function (i) { files.push(i.file); });
      });
      files.slice(0, 8).forEach(function (f) {
        var im = new Image();
        im.decoding = 'async';
        im.src = img(f);
      });
    }
    if ('requestIdleCallback' in window) window.requestIdleCallback(run, { timeout: 2600 });
    else window.setTimeout(run, 1500);
  }

  /* ---------------------------------------------------------------- 启动 */
  function boot() {
    initTheme();
    var page = document.body.dataset.page;
    if (page === 'index') { renderIndex(); Duo.init(); }
    else if (page === 'character') renderCharacter();

    applyLabels();
    initTopbar();
    initParallax();
    initReveal();
    initCounter();
    initWarmUp();
    initEntrance();
  }

  /* 单文件版需要单独驱动两个视图（目录版用不到） */
  window.ARCHIVE_APP = {
    renderIndex: renderIndex,
    renderChar: renderCharacter,
    initReveal: initReveal,
    duo: Duo,
    chars: D.characters
  };

  /* 仅接管站内普通跨页点击，保留修饰键、新标签页、下载与页内锚点。 */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a) return;
    var h = a.getAttribute('href') || '';
    if (!/^character\.html\?id=/.test(h) && !/^index\.html(?:#index)?$/.test(h)) return;
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return;
    if (a.pathname === location.pathname && a.search === location.search && a.hash !== location.hash) return;
    e.preventDefault();
    e.stopPropagation();
    nav(h);
  }, true);

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
