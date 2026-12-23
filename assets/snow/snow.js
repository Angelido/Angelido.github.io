/* =========================================================
   Seasonal snow (Home only, off until the button is pressed)
   ---------------------------------------------------------
   Self-contained: button, styles, canvas,
   snowman and tree all live here.
   To remove it: delete assets/snow/ and the "Seasonal snow"
   lines at the end of main.js.
========================================================= */
(() => {
  const root = document.documentElement;
  const app = document.getElementById('app');
  const footer = document.querySelector('.site-footer');
  const themeBtn = document.getElementById('themeToggle');
  if (!app || !footer || !themeBtn) return;

  const LABELS = { it: 'Neve', en: 'Snow' };
  const FLAKE_COLOR = { light: '#7f9db7', dark: '#ffffff' };
  const GROUND_COLOR = { light: '#d3e0ea', dark: '#dfe6ec' };
  const AREA_PER_FLAKE = 7500; // px² of viewport for each flake
  const MAX_FLAKES = 220;
  const GROUND_STEP = 4;       // px between two points of the snow layer
  const GROUND_HEIGHT = 14;    // px, height of the layer's canvas

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---------- Styles ---------- */
  const style = document.createElement('style');
  style.textContent = `
    .snow-btn[hidden], .snow-canvas[hidden], .snow-ground[hidden]{ display:none; }
    .snow-btn svg{ display:block; width:20px; height:20px; }
    .snow-btn[aria-pressed="true"]{ color:var(--brand); }

    /* Phones: tighten the topbar so the extra button fits */
    @media (max-width:480px){
      .topbar-inner:has(.snow-btn:not([hidden])){ padding-inline:.8rem; }
      .topbar-inner:has(.snow-btn:not([hidden])) .topbar-left{ gap:.5rem; }
      .topbar-inner:has(.snow-btn:not([hidden])) .brand-link{ font-size:1.1rem; }
      .topbar-inner:has(.snow-btn:not([hidden])) .topbar-right{ gap:.3rem; }
      .topbar-inner:has(.snow-btn:not([hidden])) .lang-switch-inline{ gap:.3rem; margin-right:.2rem; }
    }

    /* Above the page background, below all the content */
    .snow-canvas{
      position:fixed; inset:0; z-index:-1;
      width:100%; height:100%;
      pointer-events:none;
    }

    /* The snow layer lies at the very end of the page, behind the footer text */
    .site-footer{ position:relative; background:transparent; }
    .snow-ground{
      position:absolute; left:0; bottom:0; z-index:-1;
      width:100%; height:${GROUND_HEIGHT}px;
      pointer-events:none;
    }

    /* Snowman and tree stand on the line under a Home section title, right after the text */
    .rs-sec-header:has(> h2 > .snow-figure){ position:relative; }
    .snow-figure{
      position:absolute; bottom:0;
      height:38px; width:auto;
      margin-left:.6rem;
      pointer-events:none;
    }
    .snow-figure--tree{ height:46px; }
  `;
  document.head.appendChild(style);

  /* ---------- Elements ---------- */
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'topbar-btn theme-btn snow-btn';
  btn.setAttribute('aria-pressed', 'false');
  btn.innerHTML = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"
         stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <g id="snowArm"><path d="M12 12V2.5M9.4 4.4 12 7l2.6-2.6"/></g>
      <use href="#snowArm" transform="rotate(60 12 12)"/>
      <use href="#snowArm" transform="rotate(120 12 12)"/>
      <use href="#snowArm" transform="rotate(180 12 12)"/>
      <use href="#snowArm" transform="rotate(240 12 12)"/>
      <use href="#snowArm" transform="rotate(300 12 12)"/>
    </svg>`;
  themeBtn.before(btn);

  const addCanvas = (parent, className) => {
    const el = document.createElement('canvas');
    el.className = className;
    el.setAttribute('aria-hidden', 'true');
    parent.appendChild(el);
    return el;
  };
  const canvas = addCanvas(document.body, 'snow-canvas');       // falling flakes, fixed to the window
  const groundCanvas = addCanvas(footer, 'snow-ground');        // snow layer, scrolls with the page
  const ctx = canvas.getContext('2d');
  const groundCtx = groundCanvas.getContext('2d');

  // Each figure stands next to the title of one Home section
  const FIGURES = {
    '.home-news': `
    <svg class="snow-figure" viewBox="0 0 80 104" aria-hidden="true">
      <g fill="none" stroke="#7a5236" stroke-width="2.4" stroke-linecap="round">
        <path d="M21 62 6 50M11 54l-1-7"/>
        <path d="M59 62 74 50M69 54l1-7"/>
      </g>
      <g fill="#fff" stroke="#a9bccb" stroke-width="1.5">
        <path d="M18 103a25 25 0 1 1 44 0z"/>
        <circle cx="40" cy="60" r="19"/>
        <circle cx="40" cy="34" r="14.5"/>
      </g>
      <path d="M27 45q13 7 26 0l1.5 5q-14 7.5-29 0z" fill="#b85020"/>
      <path d="m46 50 6.5-1.5 3 15-7 1.5z" fill="#a04318"/>
      <g fill="#2b2826">
        <rect x="24" y="19" width="32" height="4" rx="2"/>
        <path d="M30 3h20l-1 17H31z"/>
        <circle cx="35" cy="32" r="1.8"/><circle cx="45" cy="32" r="1.8"/>
        <circle cx="40" cy="60" r="1.8"/><circle cx="40" cy="68" r="1.8"/>
        <circle cx="40" cy="86" r="1.8"/>
      </g>
      <path d="M31 14.5h18l-.3 5H31.3z" fill="#b85020"/>
      <path d="m40 35 12 3-12 2z" fill="#e07b2c"/>
    </svg>`,
    '#home-picks': `
    <svg class="snow-figure snow-figure--tree" viewBox="0 0 80 110" aria-hidden="true">
      <path d="M35 94h10v16H35z" fill="#7a5236"/>
      <g fill="#2f7d5b">
        <path d="M40 48 72 96H8z"/>
        <path d="M40 30 65 70H15z"/>
        <path d="M40 12 57 44H23z"/>
      </g>
      <g fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
        <path d="m27 37 7 4 6-4 7 4 6-4"/>
        <path d="m20 63 8 4 8-4 8 4 8-4 8 4"/>
        <path d="m13 89 9 4 9-4 9 4 9-4 9 4 9-4"/>
      </g>
      <g fill="#e07b2c">
        <circle cx="33" cy="54" r="3"/><circle cx="48" cy="57" r="3"/>
        <circle cx="28" cy="79" r="3"/><circle cx="53" cy="80" r="3"/><circle cx="41" cy="75" r="3"/>
      </g>
      <path d="m40 2 3 6.5 7 .8-5.2 4.7 1.5 7L40 17.5 33.7 21l1.5-7L30 9.3l7-.8z" fill="#f0b429"/>
    </svg>`
  };

  const showFigures = (visible) => {
    app.querySelectorAll('.snow-figure').forEach((el) => el.remove());
    if (!visible) return;
    for (const [section, svg] of Object.entries(FIGURES)) {
      app.querySelector(`${section} .rs-sec-header h2`)?.insertAdjacentHTML('beforeend', svg);
    }
  };

  /* ---------- Snow ---------- */
  let on = false;
  let frame = 0;
  let last = 0;
  let width = 0;
  let height = 0;
  let flakes = [];
  let ground = []; // height of the snow layer, one value every GROUND_STEP px

  const newFlake = () => {
    const depth = Math.random(); // 0 = far (small, slow, faint), 1 = near
    return {
      x: Math.random() * width,
      y: Math.random() * height,
      r: 0.6 + depth * 1.2,
      speed: 22 + depth * 38,           // px/s
      sway: 6 + Math.random() * 14,     // px
      phase: Math.random() * Math.PI * 2,
      alpha: 0.35 + depth * 0.5
    };
  };

  // The layer stops growing at a gently uneven 6-12 px
  const groundLimit = (i) => 9 + 2 * Math.sin(i * 0.045) + Math.sin(i * 0.11 + 1);

  const addToGround = (x) => {
    const center = Math.round(x / GROUND_STEP);
    for (let d = -8; d <= 8; d++) {
      const i = center + d;
      if (i < 0 || i >= ground.length) continue;
      ground[i] += 0.7 * Math.exp(-(d * d) / 18) * (1 - ground[i] / groundLimit(i));
    }
  };

  const fitCanvas = (el, context) => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.round(el.clientWidth * dpr);
    el.height = Math.round(el.clientHeight * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  const resize = () => {
    fitCanvas(canvas, ctx);
    fitCanvas(groundCanvas, groundCtx);
    width = canvas.clientWidth;
    height = canvas.clientHeight;

    const count = Math.min(MAX_FLAKES, Math.round((width * height) / AREA_PER_FLAKE));
    flakes.length = Math.min(flakes.length, count);
    while (flakes.length < count) flakes.push(newFlake());

    const points = Math.ceil(width / GROUND_STEP) + 1;
    const edge = ground.length ? ground[ground.length - 1] : 0;
    ground.length = Math.min(ground.length, points);
    while (ground.length < points) ground.push(edge);
    if (reducedMotion.matches) ground = ground.map((_, i) => groundLimit(i));
  };

  const draw = () => {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = FLAKE_COLOR[root.dataset.theme] || FLAKE_COLOR.light;
    for (const f of flakes) {
      ctx.globalAlpha = f.alpha;
      ctx.beginPath();
      ctx.arc(f.x + Math.sin(f.phase) * f.sway, f.y, f.r, 0, Math.PI * 2);
      ctx.fill();
    }

    groundCtx.clearRect(0, 0, width, GROUND_HEIGHT);
    groundCtx.fillStyle = GROUND_COLOR[root.dataset.theme] || GROUND_COLOR.light;
    groundCtx.beginPath();
    groundCtx.moveTo(0, GROUND_HEIGHT);
    ground.forEach((h, i) => groundCtx.lineTo(i * GROUND_STEP, GROUND_HEIGHT - h));
    groundCtx.lineTo(width, GROUND_HEIGHT);
    groundCtx.fill();
  };

  const tick = (now) => {
    // Cap the step so flakes don't jump after the tab was in the background
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    for (const f of flakes) {
      f.y += f.speed * dt;
      f.phase += dt * 0.8;
      if (f.y > height) {
        addToGround(f.x + Math.sin(f.phase) * f.sway);
        f.y = -f.r;
        f.x = Math.random() * width;
      }
    }
    draw();
    frame = requestAnimationFrame(tick);
  };

  /* ---------- State: button + route + theme + language ---------- */
  const update = () => {
    const isHome = Boolean(app.querySelector('.page-home'));
    const visible = on && isHome;
    const label = LABELS[root.lang] || LABELS.en;

    btn.hidden = !isHome;
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-pressed', String(on));
    canvas.hidden = !visible;
    groundCanvas.hidden = !visible;
    showFigures(visible);

    cancelAnimationFrame(frame);
    if (!visible) return;
    resize();
    draw();
    // With "reduce motion" the flakes stay still
    if (!reducedMotion.matches) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };

  btn.addEventListener('click', () => { on = !on; ground = []; update(); });
  window.addEventListener('resize', () => {
    if (!canvas.hidden) { resize(); draw(); }
  });
  reducedMotion.addEventListener('change', update);
  new MutationObserver(update).observe(app, { childList: true });
  new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ['lang', 'data-theme'] });
  update();
})();
