/* 天境 · 水面、拱廊和沿着笔迹飞起的鸟群 */
(function heaven() {
  'use strict';

  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const blue = '#224cc6';
  const coral = '#ee6049';
  const tau = Math.PI * 2;
  const inkLife = 690;
  const birdLife = 1200;
  const stride = 5;
  // 静态的鸟群和笔迹中飞出的鸟共用三片轮廓。羽尖朝后，鸟喙朝局部坐标的右侧。
  const pinion = 'M-5 2Q-19 -7 -28 -32L-47 -54 -27 -44 -13 -27 -16 -37 -5 -20 7 -3Z';
  const wing = 'M-6 2L-28 14 -47 17 -33 19 -47 26 -24 22 -32 30 -12 23 7 4Z';
  const body = 'M-6 -4Q9 -2 21 -8Q27 -15 33 -10L42 -9 33 -6Q23 5 7 7L-14 5 -43 12 -32 4 -46 1Z';
  const wings = [pinion, wing, body].map(d => new Path2D(d));
  let canvas, ctx, raf = 0, width = 1, height = 1;
  let last, gap = 0, traveled = 0, serial = 0;
  const track = [], birds = [], ripples = [];

  function buildStage() {
    const host = document.querySelector('.hero__stage, .dh');
    if (!host) return;

    // 表盘独立保持正圆，远景只在水平方向延展。所有重复构件都复用同一组路径。
    const stage = document.createElement('div');
    stage.className = 'hv-stage';
    stage.setAttribute('aria-hidden', 'true');
    const ticks = Array.from({ length: 120 }, (_, i) =>
      `<path d="M0 -321v${i % 5 ? 4 : 13}" transform="rotate(${i * 3})"/>`
    ).join('');
    const bays = Array.from({ length: 14 }, (_, i) =>
      `<use href="#hv-bay" x="${72 * i}"/>`
    ).join('');
    const spires = [0, 70, 105, 180, 224, 278, 335, 414, 496, 604, 720, 763, 945, 980, 1040, 1140, 1295, 1340, 1400]
      .map((x, i) => `<use href="#hv-tower" transform="translate(${x} 630) scale(${.31 + .21 * (i % 4)})"/>`).join('');
    const flock = [
      [570, 143, .29, 12], [616, 203, .51, 7], [677, 164, .21, 18],
      [606, 276, .8, -8], [553, 319, .32, -4], [520, 372, .19, 9],
      [711, 238, .28, 22], [1337, 164, .54, -27], [1390, 215, .25, -4]
    ].map(([x, y, s, angle], i) =>
      `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${s})">
        <use href="#hv-bird" style="--delay:-${i * 1.7}s"/>
      </g>`).join('');

    stage.innerHTML = `
      <div class="hv-dial">
        <div class="hv-disc"></div>
        <svg class="hv-orbit" viewBox="-400 -400 800 800" fill="none" stroke="currentColor">
          <circle class="hv-ring" r="362" stroke-opacity=".48"/>
          <circle class="hv-ring" r="326" stroke-opacity=".8"/>
          <circle class="hv-ring" r="289" stroke="white" stroke-width="2"/>
          <path d="M-326 0A326 326 0 0 1 -163 -282.32M282.32 163A326 326 0 0 1 0 326"
            stroke-width="5" stroke-dasharray="314 4 3 4 3 4"/>
          <g class="hv-ticks" stroke-width="1.1" opacity=".78">${ticks}</g>
          <g transform="rotate(-27)">
            <ellipse rx="465" ry="144" stroke-opacity=".58"/>
            <ellipse rx="480" ry="150" stroke-dasharray="1 5" stroke-opacity=".52"/>
            <circle cx="-443" cy="44" r="5" fill="white" stroke-width="2"/>
            <circle cx="-443" cy="44" r="12"/>
            <circle cx="326" cy="-103" r="9" fill="var(--vermilion)" stroke="none"/>
          </g>
          <path d="M0 -398V375M-387 0H388" stroke-opacity=".36" stroke-dasharray="14 5 1 5"/>
          <g fill="currentColor" stroke="none">
            <path d="M0 -381l4 15 10 4-10 4-4 15-4-15-10-4 10-4Z"/>
            <path d="M-372 0l10 -10 10 10-10 10Z M356 -6h12v12h-12Z"/>
          </g>
          <g class="hv-float" fill="var(--vermilion)" stroke="none">
            <circle cx="-256" cy="-256" r="28" opacity=".79"/>
            <circle cx="-225" cy="-231" r="9" opacity=".52"/>
            <circle cx="-293" cy="-270" r="4"/>
          </g>
          <g fill="white" stroke="none">
            <path class="hv-shard" d="M-363 -42l-30 -71 12 54Z"/>
            <path class="hv-shard" d="M-349 -67l-2 -66 11 22Z"/>
            <path class="hv-shard" d="M-361 -79l-46 -88 21 16Z"/>
            <path class="hv-shard" d="M304 168l72 74-47 -35Z"/>
            <path class="hv-shard" d="M306 151l112 49-30 1Z"/>
            <path class="hv-shard" d="M338 149l57 -2-15 9Z"/>
          </g>
        </svg>
      </div>
      <svg class="hv-panorama" viewBox="0 0 1440 730" preserveAspectRatio="none" fill="currentColor">
        <defs>
          <linearGradient id="hv-water" x2="0" y2="1">
            <stop stop-color="#fafdff"/><stop offset=".48" stop-color="#c9e4f3"/>
            <stop offset="1" stop-color="#faffff"/>
          </linearGradient>
          <linearGradient id="hv-mist" x2="0" y2="1">
            <stop stop-color="#fff" stop-opacity="0"/><stop offset=".82" stop-color="#fff"/>
          </linearGradient>
          <g id="hv-bird" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round">
            <path fill="#f8fdff" d="${pinion}"/>
            <path fill="currentColor" fill-opacity=".32" d="${wing}"/>
            <path d="${body}"/>
            <path d="M-30 -37L-11 -6M-34 17L-10 9" fill="none"/>
          </g>
          <g id="hv-bay">
            <path d="M0 112V0h72v112H60V54Q60 34 36 19 12 34 12 54v58Z"/>
            <path d="M0 -5h72M0 5h72M7 110V52Q7 31 36 14 65 31 65 52v58"
              fill="none" stroke="white" stroke-width="1.5" opacity=".9"/>
            <path d="M4 -19h4V0H4Zm2 -16L2 -16h8ZM0 12h12v5H0Z"/>
          </g>
          <g id="hv-arcade">${bays}</g>
          <g id="hv-tower">
            <path d="M-36 0v-40l12 -10v-23l10 8v-37l9 -13L0 -166l5 51 9 13v37l10 -8v23l12 10V0Z"/>
            <path d="M-9 0v-88l9 -18 9 18V0M-29 0v-33l9 -9v42M20 0v-42l9 9v33" fill="white"/>
          </g>
        </defs>
        <g class="hv-architecture">
          <g opacity=".32">${spires}</g>
          <g class="hv-frame" opacity=".57" transform="translate(-70 527) skewY(5) scale(.72 1)">
            <use href="#hv-arcade"/>
          </g>
          <g class="hv-frame" opacity=".66" transform="translate(496 579) skewY(-7)">
            <use href="#hv-arcade"/>
          </g>
          <g transform="translate(612 616)" opacity=".8">
            <use href="#hv-tower" transform="scale(.7 1.3)"/>
            <use href="#hv-tower" transform="translate(-37 0) scale(.35 .89)"/>
            <use href="#hv-tower" transform="translate(37 0) scale(.35 .89)"/>
            <path d="M-73 0V-83Q-73 -142 0 -206Q73 -142 73 -83V0M-65 0V-83Q-65 -140 0 -195Q65 -140 65 -83V0"
              stroke="currentColor" stroke-width="2" fill="none"/>
          </g>
          <path d="M0 418H1440V645H0Z" fill="url(#hv-mist)"/>
          <path d="M0 618H1440V730H0Z" fill="url(#hv-water)"/>
          <path d="M0 618H1440M38 634h178m45 0h15m138 9h285m-568 26h188m-58 4h146m97 21h206m470 -44h270"
            fill="none" stroke="currentColor" stroke-opacity=".44"/>
          <path d="M0 637l407 -12-244 19Zm356 27 443 -7-238 11Zm-194 49 472 -5-241 -10Z" fill="white" opacity=".82"/>
        </g>
        <g class="hv-guides" fill="none" stroke="currentColor" stroke-width="1">
          <path class="hv-dim" d="M38 62H385M38 57v10M202 58v8M362 58v8M384 58v8M479 62H720L818 160"/>
          <path class="hv-dim" d="M42 134V591M37 154h10M37 591h10M1395 74V629M1388 94h14M1388 347h14"/>
          <path d="M505 462H568L671 359H840M505 454v16M518 458v8M526 458v8M534 458v8" opacity=".8"/>
          <circle cx="568" cy="462" r="7"/><circle cx="568" cy="462" r="2"/>
          <path d="M568 449v26m-11 -13h26M598 432a42 42 0 0 1 12 30"/>
          <path d="M449 62L581 188M550 212H780M395 147H734" stroke-dasharray="1 6"/>
          <path d="M38 59h6v6h-6zM381 59h6v6h-6zM668 356h6v6h-6zM1391 343h8v8h-8z" fill="currentColor"/>
        </g>
        <g class="hv-feathers">${flock}</g>
      </svg>`;
    host.appendChild(stage);
  }

  function active() {
    return document.body.dataset.theme === 'heaven' && !motion.matches && !document.hidden;
  }

  function clear() {
    cancelAnimationFrame(raf);
    raf = gap = traveled = 0;
    track.length = birds.length = ripples.length = 0;
    last = null;
    if (ctx) ctx.clearRect(0, 0, width, height);
  }

  function refresh() {
    clear();
    if (!active()) {
      // 其他主题及静态模式不常驻全屏画布的像素缓存。
      canvas.width = canvas.height = 1;
      return;
    }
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

  function fly(x, y, time, dx, dy, size) {
    const side = dx >= 0 ? 1 : -1;
    birds.push({ x, y, time, side, size, drift: Math.max(-.65, Math.min(.65, dy)), phase: serial++ * 2.4 });
    if (birds.length > 8) birds.shift();
  }

  function move(event) {
    if (!active() || event.pointerType === 'touch' || document.body.classList.contains('is-locked')) return;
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
          speed: previous.speed + (speed - previous.speed) * t, distance: traveled + d
        };
        track.push(point);
        // 首只鸟在短划时就能看见，其后沿线疏密相间。
        if ((Math.round(point.distance / stride) - 12) % 39 === 0) {
          fly(point.x, point.y, point.time, dx, dy / length, serial % 3 === 0 ? .52 : .37);
        }
      }
      traveled += length;
      gap = (gap + length) % stride;
      if (track.length > 115) track.splice(0, track.length - 115);
    }
    last = { x, y, time };
    start();
  }

  function stamp(event) {
    if (!active() || event.button !== 0 || event.pointerType === 'touch' || document.body.classList.contains('is-locked')) return;
    const x = event.clientX, y = event.clientY, time = performance.now();
    ripples.push({ x, y, time });
    if (ripples.length > 3) ripples.shift();
    fly(x, y, time, 1, -.4, .46);
    fly(x, y, time + 48, -1, .35, .31);
    start();
  }

  function stroke(path, color, weight) {
    ctx.strokeStyle = color;
    ctx.lineWidth = weight;
    ctx.stroke(path);
  }

  // 沿轨迹法线展开墨带。外侧的两条细弧在拐弯时随笔锋收束。
  function drawInk(now) {
    const n = track.length;
    if (n < 2) return;
    const ribbon = new Path2D(), echo = new Path2D(), rule = new Path2D();
    const bottom = [];
    const head = track[n - 1];
    for (let i = 0; i < n; i++) {
      const p = track[i], a = track[Math.max(i - 2, 0)], b = track[Math.min(n - 1, i + 2)];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const life = Math.max(0, 1 - (now - p.time) / inkLife);
      const tail = Math.min(1, i / 18, (n - i) / 9) * life;
      const w = (1.35 + Math.sqrt(p.speed) * 3.1) * tail;
      const bend = Math.sin((head.distance - p.distance) / 75);
      const lift = tail * (7 + 12 * bend);
      const x = (a.x + p.x * 4 + b.x) / 6, y = (a.y + p.y * 4 + b.y) / 6;
      ribbon.lineTo(x + nx * w, y + ny * w);
      bottom.push([x - nx * w, y - ny * w]);
      echo.lineTo(x + nx * lift, y + ny * lift);
      rule.lineTo(x - nx * 9 * tail, y - ny * 9 * tail);
      if (Math.round(p.distance / stride) % 18 === 0 && tail > .12) {
        ctx.save();
        ctx.translate(x + nx * lift, y + ny * lift);
        ctx.rotate(Math.atan2(dy, dx));
        ctx.scale(tail, tail);
        ctx.fillStyle = blue;
        for (let k = 1; k <= 3; k++) ctx.fillRect(k * 5, 2, 1, 8 - k * 1.5);
        ctx.rotate(Math.PI / 4);
        ctx.fillStyle = '#fff';
        ctx.fillRect(-5, -5, 10, 10);
        ctx.fillStyle = coral;
        ctx.fillRect(-3.5, -3.5, 7, 7);
        ctx.restore();
      }
    }
    for (let i = n - 1; i >= 0; i--) ribbon.lineTo(...bottom[i]);
    ribbon.closePath();
    ctx.save();
    ctx.globalAlpha = .94 * Math.max(0, 1 - (now - head.time) / inkLife);
    stroke(ribbon, '#fff', 2);
    ctx.fillStyle = blue;
    ctx.fill(ribbon);
    stroke(echo, '#fff', 2.5);
    stroke(echo, blue, 1);
    stroke(rule, '#6294db', 1.1);
    ctx.restore();
  }

  function drawBird(b, now) {
    const t = (now - b.time) / birdLife;
    if (t < 0 || t >= 1) return;
    const glide = 1 - (1 - t) ** 2;
    const spread = Math.sin(t * Math.PI * 5 + b.phase);
    const scale = b.size * Math.min(1, .23 + t * 7) * (1 - t * .4);
    ctx.save();
    ctx.translate(b.x + b.side * glide * (58 + 19 * Math.sin(b.phase)),
      b.y - (68 - 32 * b.drift) * glide - 32 * t * t + Math.sin(t * tau) * 6);
    ctx.scale(b.side * scale, scale);
    ctx.rotate(-.27 + .32 * Math.cos(b.phase + t * 4));
    ctx.globalAlpha = Math.min(1, t * 9, (1 - t) * 2.3);
    wings.forEach((part, i) => {
      ctx.save();
      if (i < 2) ctx.scale(1, .66 + (i === 0 ? .75 : .5) * spread);
      stroke(part, '#fff', 4);
      ctx.fillStyle = i === 0 ? '#7aabed' : blue;
      ctx.fill(part);
      ctx.restore();
    });
    ctx.restore();
  }

  function drawRipple(p, now) {
    const t = (now - p.time) / 650;
    const r = 7 + 47 * (1 - (1 - t) ** 3);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(t * .6);
    ctx.globalAlpha = (1 - t) ** 1.5;
    const circle = new Path2D();
    circle.arc(0, 0, r, 0, tau);
    stroke(circle, 'white', 3);
    stroke(circle, blue, 1);
    const arc = new Path2D();
    arc.arc(0, 0, r * .81, -Math.PI, -Math.PI * .25);
    stroke(arc, coral, 2);
    for (let i = 0; i < 24; i++) {
      ctx.rotate(tau / 24);
      ctx.fillStyle = i % 6 ? blue : coral;
      ctx.fillRect(r + 2, -.65, i % 6 ? 2 : 7, 1.3);
    }
    ctx.restore();
  }

  function paint() {
    raf = 0;
    const now = performance.now();
    ctx.clearRect(0, 0, width, height);
    while (track.length && now - track[0].time >= inkLife) track.shift();
    while (birds.length && now - birds[0].time >= birdLife) birds.shift();
    while (ripples.length && now - ripples[0].time >= 650) ripples.shift();
    drawInk(now);
    ripples.forEach(p => drawRipple(p, now));
    birds.forEach(b => drawBird(b, now));
    if (track.length || birds.length || ripples.length) start();
  }

  function boot() {
    buildStage();
    canvas = document.createElement('canvas');
    canvas.className = 'hv-trail';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    if (!ctx) return;
    refresh();
    window.__HV_ATMOSPHERE__ = {
      refresh,
      debug: () => ({
        active: document.body.dataset.theme === 'heaven',
        trailPts: track.length, birds: birds.length, ripples: ripples.length, running: !!raf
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
