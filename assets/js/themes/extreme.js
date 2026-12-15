/* 极限 · 斜切分界与折翼飞鸟 */
(function extreme() {
  'use strict';

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let ink, gold, red;
  const inkLife = 380;
  const birdLife = 810;
  const rippleLife = 290;
  const stride = 5;
  // 背景和笔迹中的飞鸟共用三片轮廓。羽尖朝后，鸟喙朝局部坐标的右侧。
  const pinion = 'M-4 -4L-20 -13 -54 -49 -25 -39 6 -6Z';
  const wing = 'M-8 4L8 2 -21 30 -52 40Z';
  const body = 'M-4 -1L14 -6 26 -15 36 -13 42 -9 33 -9 13 0 -10 2 -44 13 -35 5 -58 2 -14 -3Z';
  const wings = [pinion, wing, body].map(d => new Path2D(d));
  let canvas, ctx, raf = 0, width = 1, height = 1;
  let last, gap = 0, traveled = 0;
  const track = [];
  let bird = null, ripple = null;

  // 沿用跨页的底环与进度，游标围绕同一个 400 × 400 视口旋转。
  function buildDial() {
    const meter = document.querySelector('.intro__meter');
    if (!meter || document.body.dataset.theme !== 'extreme') return;
    meter.insertAdjacentHTML('beforeend', `
      <g class="xt-dial">
        <circle cx="200" cy="200" r="174" pathLength="120" stroke="currentColor"
          stroke-width="3" stroke-dasharray=".1 .9" opacity=".44"/>
        <circle cx="200" cy="200" r="171" pathLength="12" stroke="currentColor"
          stroke-width="9" stroke-dasharray=".016 .984"/>
        <path d="M191 9a191 191 0 0 0-155 93M364 298a191 191 0 0 1-155 93"
          stroke="var(--xt-blue)" stroke-width="1.3"/>
        <path d="M39 96l-6 11M361 304l6-11" stroke="var(--xt-gold)" stroke-width="3"/>
        <g class="xt-needle" fill="var(--xt-vermilion)">
          <path d="M195 3h10l-5 10Z M198 16h4l-2 40Z"/>
          <path d="M125.3 31.85A184 184 0 0 1 200 16" stroke="var(--xt-vermilion)" stroke-width="3.2" fill="none"/>
        </g>
      </g>`);
  }

  function buildStage() {
    const host = document.querySelector('.hero__stage, .dh__inner');
    if (!host) return;
    const stage = document.createElement('div');
    stage.className = 'xt-stage';
    stage.setAttribute('aria-hidden', 'true');
    stage.innerHTML = `
      <div class="xt-axis">
        <svg viewBox="0 0 300 600" preserveAspectRatio="none" fill="none">
          <path class="xt-gold" d="M284 0L44 600" stroke="var(--xt-gold)" stroke-width="1.5"/>
          <path class="xt-blue" d="M278 0L38 600" stroke="currentColor" stroke-width="1"/>
          <path class="xt-dash" d="M278 0L38 600" pathLength="1" stroke-width="4" stroke="var(--xt-vermilion)"/>
          <path d="M276 0L220 140m-3 7-4 10m-3 7-4 10" stroke="var(--xt-vermilion)" stroke-width="6"/>
          <path d="M243 60l-6 15m-2 5-2 5m-2 5-2 5" stroke="currentColor" stroke-width="2"/>
          <path d="M14 600l76-190 7 0-76 190Z" fill="currentColor"/>
          <path d="M28 600l44-110m3-7.5 3-7.5" stroke="var(--xt-gold)" stroke-width="3"/>
        </svg>
      </div>
      <svg class="xt-ruling" viewBox="0 0 220 16" fill="none">
        <path d="M0 8H218M4 3v10M215 5v6" stroke="currentColor"/>
        <path d="M18 5h66" stroke="currentColor" stroke-width="5" stroke-dasharray="1 4"/>
        <path d="M98 8h57l5-5h26" stroke="var(--xt-gold)" stroke-width="2"/>
        <path d="M91 4l4 4-4 4-4-4Z" fill="var(--xt-vermilion)"/>
      </svg>
      <svg class="xt-flight" viewBox="0 0 176 112">
        <defs>
          <g id="xt-bird">
            <path d="${pinion}" fill="currentColor"/>
            <path d="${wing}" fill="var(--xt-gold)"/>
            <path d="${body}" fill="currentColor"/>
          </g>
        </defs>
        <use href="#xt-bird" transform="translate(37 84) rotate(-12) scale(.44)"/>
        <use href="#xt-bird" color="var(--xt-vermilion)" transform="translate(114 47) rotate(-7) scale(.92)"/>
      </svg>`;
    host.appendChild(stage);
  }

  function active() {
    return document.body.dataset.theme === 'extreme' && !motion.matches && !document.hidden;
  }

  function clear() {
    cancelAnimationFrame(raf);
    raf = gap = traveled = 0;
    track.length = 0;
    last = bird = ripple = null;
    if (ctx) ctx.clearRect(0, 0, width, height);
  }

  function refresh() {
    clear();
    if (!active()) {
      // 其他主题及静态模式不常驻全屏画布的像素缓存。
      canvas.width = canvas.height = 1;
      return;
    }
    const palette = getComputedStyle(canvas);
    ink = palette.color;
    gold = palette.getPropertyValue('--xt-gold').trim();
    red = palette.getPropertyValue('--xt-vermilion').trim();
    const ratio = Math.min(devicePixelRatio || 1, 2);
    width = innerWidth;
    height = innerHeight;
    canvas.width = Math.ceil(width * ratio);
    canvas.height = Math.ceil(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.lineJoin = ctx.lineCap = 'round';
  }

  function start() {
    if (!raf) raf = requestAnimationFrame(paint);
  }

  function accepts(event) {
    return active() && event.pointerType !== 'touch' && !document.body.classList.contains('is-locked');
  }

  function move(event) {
    if (!accepts(event)) return;
    const x = event.clientX, y = event.clientY, time = performance.now();
    // 按弧长采样。离开窗口、停笔或瞬移时断开，不在两次笔画间拉直线。
    const dx = last ? x - last.x : 0, dy = last ? y - last.y : 0;
    const length = Math.hypot(dx, dy);
    if (!last || !track.length || time - last.time > 130 || length > 380) {
      track.length = gap = traveled = 0;
      track.push({ x, y, time, distance: 0, speed: 0 });
    } else if (length) {
      const dt = time - last.time;
      const speed = Math.min(1, length / Math.max(1, dt) / 1.8);
      const previous = track[track.length - 1];
      for (let d = stride - gap; d <= length; d += stride) {
        const t = d / length;
        const point = {
          x: last.x + dx * t, y: last.y + dy * t, time: last.time + dt * t,
          speed: previous.speed + (speed - previous.speed) * t
        };
        track.push(point);
      }
      // 长划才带起一只小鸟，短距离指向按钮时只留细线。
      if (!bird && traveled < 220 && traveled + length >= 220) {
        const t = (220 - traveled) / length;
        bird = { x: last.x + dx * t, y: last.y + dy * t, time, side: dx < 0 ? -1 : 1 };
      }
      traveled += length;
      gap = (gap + length) % stride;
      if (track.length > 54) track.splice(0, track.length - 54);
    }
    last = { x, y, time };
    start();
  }

  function stamp(event) {
    if (event.button !== 0 || !accepts(event)) return;
    ripple = { x: event.clientX, y: event.clientY, time: performance.now() };
    start();
  }

  function stroke(path, color, weight) {
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke(path);
  }

  // 同一笔画沿运动方向收尖，停下后随时间淡去。
  function drawInk(now) {
    const n = track.length;
    if (n < 2) return;
    const ribbon = new Path2D(), filament = new Path2D();
    const bottom = [];
    const head = track[n - 1];
    for (let i = 0; i < n; i++) {
      const p = track[i], a = track[Math.max(i - 2, 0)], b = track[Math.min(n - 1, i + 2)];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const life = Math.max(0, 1 - (now - p.time) / inkLife);
      const tail = Math.min(1, i / 18, (n - i) / 9) * life;
      const w = (.5 + 1.1 * Math.sqrt(p.speed)) * tail;
      const x = (a.x + p.x * 4 + b.x) / 6, y = (a.y + p.y * 4 + b.y) / 6;
      ribbon.lineTo(x + nx * w, y + ny * w);
      const offset = w + 3.2 * tail;
      filament.lineTo(x + nx * offset, y + ny * offset);
      bottom.push([x - nx * w, y - ny * w]);
    }
    for (let i = n - 1; i >= 0; i--) ribbon.lineTo(...bottom[i]);
    ribbon.closePath();
    ctx.save();
    ctx.globalAlpha = .86 * Math.max(0, 1 - (now - head.time) / inkLife);
    stroke(filament, gold, 1);
    stroke(ribbon, '#fff', 1);
    ctx.fillStyle = ink;
    ctx.fill(ribbon);
    ctx.restore();
  }

  function drawBird(b, now) {
    const t = (now - b.time) / birdLife;
    if (t < 0 || t >= 1) return;
    const glide = 1 - (1 - t) ** 1.7;
    const spread = Math.sin(t * Math.PI * 4);
    const scale = .27 * Math.min(1, t * 6) * (1 - t * .38);
    ctx.save();
    ctx.translate(b.x + b.side * glide * 72, b.y - 38 * glide - 26 * t * t);
    ctx.scale(b.side * scale, scale);
    ctx.rotate(-.29 + .18 * Math.cos(t * 4));
    ctx.globalAlpha = .9 * Math.min(1, t * 8, (1 - t) * 2);
    wings.forEach((part, i) => {
      ctx.save();
      if (i < 2) ctx.scale(1, .66 + (i === 0 ? .75 : .5) * spread);
      stroke(part, '#fff', 3);
      ctx.fillStyle = i === 1 ? gold : ink;
      ctx.fill(part);
      ctx.restore();
    });
    ctx.restore();
  }

  function drawRipple(p, now) {
    const t = (now - p.time) / rippleLife;
    const size = 4 + 14 * (1 - (1 - t) ** 2);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 4);
    ctx.globalAlpha = .92 * (1 - t);
    const mark = new Path2D();
    mark.rect(-size, -size, size * 2, size * 2);
    stroke(mark, red, 2 - t);
    ctx.restore();
  }

  function paint() {
    raf = 0;
    const now = performance.now();
    ctx.clearRect(0, 0, width, height);
    while (track.length && now - track[0].time >= inkLife) track.shift();
    if (bird && now - bird.time >= birdLife) bird = null;
    if (ripple && now - ripple.time >= rippleLife) ripple = null;
    drawInk(now);
    if (ripple) drawRipple(ripple, now);
    if (bird) drawBird(bird, now);
    if (track.length || bird || ripple) start();
  }

  function boot() {
    buildStage();
    buildDial();
    canvas = document.createElement('canvas');
    canvas.className = 'xt-trail';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    if (!ctx) return;
    refresh();
    window.__EXTREME_ATMOSPHERE__ = {
      refresh,
      debug: () => ({
        active: document.body.dataset.theme === 'extreme',
        trailPts: track.length, birds: Number(!!bird), ripples: Number(!!ripple), running: !!raf
      })
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', stamp, { passive: true });
    document.addEventListener('pointerleave', () => { last = null; });
    window.addEventListener('blur', clear);
    window.addEventListener('resize', refresh, { passive: true });
    document.addEventListener('visibilitychange', refresh);
    motion.addEventListener('change', refresh);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
