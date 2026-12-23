(() => {
  /* =========================================================
     State & DOM helpers
  ========================================================== */
  const state = {
    lang: localStorage.getItem('lang') || 'en',
    theme: localStorage.getItem('theme') || 'light',
    i18n: {},
    data: {
      profile: null,
      home: null,
      about_me: null,
      posts: [],
      education: [],
      experience: [],
      publications: [],
      topics: [],
      social: [],
      cv: null,
      schools: []
    }
  };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  // H42.3 / H43: helpers for respecting prefers-reduced-motion
  const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scrollBehavior = () => prefersReducedMotion() ? 'auto' : 'smooth';

  /* =========================================================
     Small UI utilities
  ========================================================== */
  function setYear() {
    const el = $('#year');
    if (el) el.textContent = new Date().getFullYear();
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  // H46.1: load Shiki on demand — memoized, falls back to plain <pre> on failure
  let _shikiPromise = null;
  const loadShiki = () => _shikiPromise || (_shikiPromise =
    import('https://esm.sh/shiki@1.29.2')
      .then(m => m.codeToHtml)
      .catch(() => null)
  );

  async function highlightCodeWithShiki(code, lang) {
    const shiki = await loadShiki();
    if (!shiki) {
      return `<pre><code>${String(code)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}</code></pre>`;
    }

    const normalizedLang = !lang || ['txt', 'text', 'plaintext'].includes(lang)
      ? 'text'
      : lang;

    const theme = state.theme === 'dark' ? 'github-dark' : 'github-light';

    try {
      return await shiki(String(code), {
        lang: normalizedLang,
        theme
      });
    } catch (err) {
      return await shiki(String(code), {
        lang: 'text',
        theme
      });
    }
  }

  async function replaceAsync(str, regex, asyncFn) {
    const promises = [];
    str.replace(regex, (...args) => {
      promises.push(asyncFn(...args));
      return args[0];
    });

    const data = await Promise.all(promises);
    return str.replace(regex, () => data.shift());
  }

  /* =========================================================
     Theme (data-theme on <html>)
  ========================================================== */
  function setTheme(mode) {
    state.theme = mode;
    localStorage.setItem('theme', mode);
    document.documentElement.setAttribute('data-theme', mode);
  }

  /* =========================================================
     I18N
     - ui.<lang>.json controls labels inside index.html + route views
  ========================================================== */
  async function loadI18n() {
    const res = await fetch(`i18n/ui.${state.lang}.json`);
    state.i18n = await res.json();
    applyI18n();
  }

  function applyI18n() {
    $$('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      const val = key.split('.').reduce((o, k) => o?.[k], state.i18n);
      if (typeof val !== 'string') return;

      const attr = el.getAttribute('data-i18n-attr');
      if (attr) {
        attr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
          .forEach((a) => el.setAttribute(a, val));
      } else {
        el.textContent = val;
      }
    });

    document.documentElement.lang = state.lang;
    document.title = state.i18n?.site?.title || document.title;
  }

  function syncLangUI() {
    // Highlight selected language in the inline switch (EN | IT)
    $$('.lang-inline').forEach((btn) => {
      const isActive = btn.dataset.lang === state.lang;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  /* =========================================================
     Data loading
     - profile/home are language-dependent
     - others are shared
  ========================================================== */
  async function loadData() {
    const base = 'data';

    const [profile, posts, education, experience, publications, topics, talks, projects, schools, social, cv, places] = await Promise.all([
      fetch(`${base}/profile.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/posts.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/education.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/experience.${state.lang}.json`).then((r) => r.json()),

      // Research page content (language-dependent)
      fetch(`${base}/publications.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/topics.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/talks.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/projects.${state.lang}.json`).then((r) => r.json()),
      fetch(`${base}/schools.${state.lang}.json`).then((r) => r.json()),

      fetch(`${base}/social.json`).then((r) => r.json()),
      fetch(`${base}/cv.json`).then((r) => r.json()),
      fetch(`${base}/places.json`).then((r) => r.json()),
    ]);

    // H2: load news + picks + tags with graceful fallback
    const tryJson = (url, def) => fetch(url).then(r => r.json()).catch(e => { console.warn('[loadData] fetch failed:', url); return def; });
    const [news, picks, postTags, skills, certifications] = await Promise.all([
      tryJson(`${base}/news.${state.lang}.json`, []),
      tryJson(`${base}/picks.json`, { albums: [], books: [] }),
      tryJson(`${base}/tags.json`, { types: {} }),
      tryJson(`${base}/skills.${state.lang}.json`, []),
      tryJson(`${base}/certifications.${state.lang}.json`, []),
    ]);

    state.data = { profile, posts, education, experience, publications, topics, talks, projects, schools, social, cv, places, news, picks, postTags, skills, certifications };
  }

  /* =========================================================
     Router (History API)
  ========================================================== */
  const routes = {
    '/home': renderAcademicHome,
    '/about': renderAbout,
    '/posts': renderPosts,
    '/research': renderResearch,
    '/experience': async () => {
      history.replaceState(null, null, '/about');
      updateActiveNavLinks();
      await renderAbout();
    },
    '/cv': renderCV,
    '/map': renderMap,
    '/news': renderNews,
    '/picks': renderPicks,
    '/research/publications': renderPublications,
    '/privacy': renderPrivacy
  };

  function parsePath() {
    let p = location.pathname;
    if (p !== '/') p = p.replace(/\/$/, '');
    return p === '/' || p === '' || p === '/index.html' ? '/home' : p;
  }

  function updateActiveNavLinks() {
    const path = parsePath();
    // /posts/* → /posts; /research/* → /research; /news|/picks → More btn active
    const moreRoutes = new Set(['/news', '/picks']);
    const navPath = path.startsWith('/posts/') ? '/posts'
      : path.startsWith('/research/') ? '/research'
      : moreRoutes.has(path) ? null : path;

    // regular [data-route] links (skip sub-items handled separately)
    $$('.nav-item[data-route]:not(.nav-item--sub)').forEach((link) => {
      link.classList.toggle('active', navPath !== null && navPath === link.dataset.route);
    });

    // sub-items in mobile nav
    $$('.nav-item--sub[data-route]').forEach((link) => {
      link.classList.toggle('active', path === link.dataset.route);
    });

    // More dropdown items
    $$('.nav-more-item[data-route]').forEach((item) => {
      item.classList.toggle('active', path === item.dataset.route);
    });

    // More button active when on a "more" route
    const moreBtn = $('#moreBtn');
    if (moreBtn) {
      moreBtn.classList.toggle('active', moreRoutes.has(path));
    }
  }

  function navigate(href) {
    if (href !== location.pathname) history.pushState({}, '', href);
    onRouteChange();
  }

  // H42.2: track first load so we don't steal focus on initial page render
  let _firstLoad = true;

  async function onRouteChange(noFocus = false) {
    const path = parsePath();

    // Close More dropdown on any navigation
    const _mm = $('#moreMenu');
    if (_mm && !_mm.hidden) { _mm.hidden = true; $('#moreBtn')?.setAttribute('aria-expanded','false'); }

    // Run any page-specific cleanup registered by the previous route
    $('#app')?._resCleanup?.();

    // Dynamic post route: /posts/<id>
    if (path.startsWith('/posts/') && path.split('/').length >= 3) {
      const postId = decodeURIComponent(path.split('/')[2] || '');
      await renderPostDetail(postId);
      updateActiveNavLinks();
      window.scrollTo(0, 0);
      _manageFocus(noFocus);
      return;
    }

    // Dynamic pub detail route: /research/<id>
    if (!routes[path] && path.startsWith('/research/') && path.split('/').length >= 3) {
      const pubId = decodeURIComponent(path.split('/')[2] || '');
      await renderPubDetail(pubId);
      updateActiveNavLinks();
      window.scrollTo(0, 0);
      _manageFocus(noFocus);
      return;
    }

    const view = routes[path] || renderNotFound;

    await view();
    updateActiveNavLinks();
    window.scrollTo(0, 0);
    _manageFocus(noFocus);
  }

  // H42.2: move focus to h1 (or #app) after each navigation, except first load / noFocus
  function _manageFocus(noFocus) {
    if (_firstLoad) { _firstLoad = false; return; }
    if (noFocus) return;
    const h1 = $('#app h1');
    const statusEl = $('#routeStatus');
    if (h1) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    } else {
      const app = $('#app');
      if (app) app.focus({ preventScroll: true });
      // only announce via live region when no h1 was available
      if (statusEl) {
        statusEl.textContent = '';
        setTimeout(() => { statusEl.textContent = document.title; }, 100);
      }
    }
  }

  /* =========================================================
     About text helpers
     - Support blank-line paragraphs + **bold** syntax
  ========================================================== */
  function splitParagraphs(text) {
    return text.trim().split(/\n\s*\n/);
  }

  function renderInlineMD(s) {
    if (!s) return '';

    // 1) Escape minimal to avoid breaking HTML (keeps it simple & safe)
    let html = String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

    // 2) **bold**
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');

    // 3) [text](https://url)  (only http/https)
    html = html.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (m, text, url) => {
      return `<a href="${url}" target="_blank" rel="noopener" class="inline-link">${text}</a>`;
    });

    return html;
  }

  function renderParagraphHTML(p) {
    return renderInlineMD(p);
  }

  async function renderMarkdownFragment(md) {
    const codeBlocks = [];
    const fenced = /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g;

    md = await replaceAsync(md, fenced, async (_, lang, code) => {
      const cleanLang = (lang || 'txt').trim().toLowerCase();
      const shikiHtml = await highlightCodeWithShiki(code, cleanLang);

      const wrapped = `
  <div class="code-block">
    <span class="code-block-lang-badge">${cleanLang || 'txt'}</span>

    <button
      class="code-block-copy"
      type="button"
      aria-label="Copy code"
    >
      <svg class="copy-icon copy-icon--default" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="9" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4"/>
        <path d="M3 10.5H2.5A1.5 1.5 0 0 1 1 9V2.5A1.5 1.5 0 0 1 2.5 1H9A1.5 1.5 0 0 1 10.5 2.5V3" stroke="currentColor" stroke-width="1.4"/>
      </svg>

      <svg class="copy-icon copy-icon--check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <polyline points="2,8 6,12 14,4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>

      <span class="copy-label">Copy</span>
    </button>

    ${shikiHtml}
  </div>`.trim();

      const token = `@@CODEBLOCK_${codeBlocks.length}@@`;
      codeBlocks.push(wrapped);
      return token;
    });

    const mathBlocks = [];
    // \[...\] first — captures any nested \begin{equation} as one unit
    md = md.replace(/\\\[([\s\S]*?)\\\]/g, (_, inner) => {
      const token = `@@MATH_${mathBlocks.length}@@`;
      const trimmed = inner.trim();
      const numberedEq = trimmed.match(/^\\begin\{equation\}([\s\S]*?)\\end\{equation\}$/);
      const starEq     = trimmed.match(/^\\begin\{equation\*\}([\s\S]*?)\\end\{equation\*\}$/);
      if (numberedEq) {
        mathBlocks.push({ math: numberedEq[1].trim(), display: true, numbered: true });
      } else if (starEq) {
        mathBlocks.push({ math: starEq[1].trim(), display: true, numbered: false });
      } else {
        mathBlocks.push({ math: trimmed, display: true, numbered: false });
      }
      return `\n\n${token}\n\n`;
    });
    // Standalone \begin{environment}...\end{environment}
    // Also consume optional surrounding $$ delimiters (prevents orphan <p>$$</p>)
    md = md.replace(/(?:\$\$\s*)?\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|split)\}([\s\S]*?)\\end\{\1\}(?:\s*\$\$)?/g, (match, env, inner) => {
      const token = `@@MATH_${mathBlocks.length}@@`;
      const numbered = env === 'equation';
      const math = /^equation/.test(env) ? inner.trim() : match;
      mathBlocks.push({ math, display: true, numbered });
      return `\n\n${token}\n\n`;
    });
    md = md.replace(/\\\(([\s\S]*?)\\\)/g, (_, inner) => {
      const token = `@@MATH_${mathBlocks.length}@@`;
      mathBlocks.push({ math: inner, display: false });
      return token;
    });
    const rawHtml = window.marked ? marked.parse(md) : md;
    let html = window.DOMPurify ? DOMPurify.sanitize(rawHtml) : rawHtml;
    html = html.replace(/<a\s+/g, '<a class="inline-link" ');

    html = html.replace(
      /<pre><code class="([^"]*)">([\s\S]*?)<\/code><\/pre>/g,
      (match, cls, code) => {
        const langMatch = cls.match(/language-([a-zA-Z0-9_+-]+)/);
        const lang = langMatch ? langMatch[1] : 'txt';

        return `
  <div class="code-block">
    <span class="code-block-lang-badge">${lang}</span>

    <button
      class="code-block-copy"
      type="button"
      aria-label="Copy code"
    >
      <svg class="copy-icon copy-icon--default" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <rect x="4" y="4" width="9" height="11" rx="1.5" stroke="currentColor" stroke-width="1.4"/>
        <path d="M3 10.5H2.5A1.5 1.5 0 0 1 1 9V2.5A1.5 1.5 0 0 1 2.5 1H9A1.5 1.5 0 0 1 10.5 2.5V3" stroke="currentColor" stroke-width="1.4"/>
      </svg>

      <svg class="copy-icon copy-icon--check" viewBox="0 0 16 16" fill="none" aria-hidden="true">
        <polyline points="2,8 6,12 14,4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>

      <span class="copy-label">Copy</span>
    </button>

    <pre><code class="${cls}">${code}</code></pre>
  </div>
        `;
      }
    );

    mathBlocks.forEach(({ math, display, numbered }, i) => {
      let rendered;
      if (window.katex) {
        try {
          rendered = katex.renderToString(math, { displayMode: display, throwOnError: false });
        } catch (e) {
          rendered = math;
        }
      } else {
        rendered = display ? `$$${math}$$` : `$${math}$`;
      }
      if (display) {
        const cls = numbered ? 'math-display math-eq-numbered' : 'math-display';
        const wrapped = `<div class="${cls}">${rendered}</div>`;
        html = html.replace(new RegExp(`<p>\\s*@@MATH_${i}@@\\s*<\\/p>`), wrapped);
      }
      html = html.replace(`@@MATH_${i}@@`, rendered);
    });

    codeBlocks.forEach((block, i) => {
      html = html.replace(`@@CODEBLOCK_${i}@@`, block);
    });

    return html;
  }

  // H46.2: load marked + DOMPurify (always) and KaTeX (only when math present)
  let _mdLibsPromise = null;
  let _mathLibsPromise = null;

  function loadMarkdownLibs(needsMath) {
    if (!_mdLibsPromise) {
      _mdLibsPromise = new Promise((resolve, reject) => {
        let loaded = 0;
        const done = () => { if (++loaded === 2) resolve(); };
        const fail = () => reject(new Error('MD libs failed'));
        ['https://cdn.jsdelivr.net/npm/marked/marked.min.js',
         'https://cdn.jsdelivr.net/npm/dompurify@3.0.11/dist/purify.min.js'].forEach(src => {
          const s = document.createElement('script');
          s.src = src;
          s.onload = done;
          s.onerror = fail;
          document.head.appendChild(s);
        });
      });
    }
    const mdReady = _mdLibsPromise.catch(() => {});

    if (!needsMath) return mdReady;

    if (!_mathLibsPromise) {
      _mathLibsPromise = new Promise((resolve, reject) => {
        // katex CSS first (non-blocking)
        const css = document.createElement('link');
        css.rel = 'stylesheet';
        css.href = 'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.css';
        document.head.appendChild(css);
        // katex.min.js, then auto-render (must be sequential)
        const katexJs = document.createElement('script');
        katexJs.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.js';
        katexJs.onload = () => {
          const ar = document.createElement('script');
          ar.src = 'https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/contrib/auto-render.min.js';
          ar.onload = resolve;
          ar.onerror = reject;
          document.head.appendChild(ar);
        };
        katexJs.onerror = reject;
        document.head.appendChild(katexJs);
      });
    }
    return Promise.all([mdReady, _mathLibsPromise.catch(() => {})]);
  }

  async function renderMarkdown(md) {
    // H46.2: load libs on demand; KaTeX only when math delimiters detected
    await loadMarkdownLibs(/\$|\\[\[(]|\\begin\{/.test(md));

    // ── Extract and parse ## References / ## Riferimenti section ─────────
    const refs = {};
    let refsHtml = '';

    md = md.replace(/^## (?:References|Riferimenti)\b([\s\S]*)/m, (_, content) => {
      const entryRe = /^\[([^\]]+)\]\s+(.+)$/gm;
      const refEntries = [];
      let em;
      while ((em = entryRe.exec(content)) !== null) {
        const key = em[1].trim();
        const entry = em[2].trim();
        const yearMatch = entry.match(/\((\d{4})\)/);
        const year = yearMatch ? yearMatch[1] : '';
        const beforeYear = yearMatch
          ? entry.slice(0, yearMatch.index).trim().replace(/[,.]$/, '')
          : entry;
        const parts = beforeYear.split(/\s*&\s*/);
        const lastNames = parts.map(a => {
          const t = a.trim();
          const ci = t.indexOf(',');
          return ci > 0 ? t.slice(0, ci).trim() : (t.split(/\s+/).pop() || '');
        }).filter(Boolean);
        let inline;
        if (!lastNames.length)           inline = year;
        else if (lastNames.length === 1) inline = `${lastNames[0]}, ${year}`;
        else if (lastNames.length === 2) inline = `${lastNames[0]} & ${lastNames[1]}, ${year}`;
        else                             inline = `${lastNames[0]} et al., ${year}`;
        refs[key] = { inlineCite: inline, entry };
        refEntries.push({ key, entry });
      }
      if (refEntries.length) {
        const label = state.lang === 'it' ? 'Riferimenti' : 'References';
        refsHtml = `
        <div class="post-references">
          <div class="post-references-label">${label}</div>
          <div class="post-references-list">
            ${refEntries.map(({ key, entry }) => {
              const eHtml = window.marked ? marked.parseInline(entry) : entry;
              return `<div class="post-ref-item" id="ref-${key}">${eHtml}</div>`;
            }).join('')}
          </div>
        </div>`;
      }
      return '';
    });
    md = md.trimEnd();

    // ── Figure blocks: :::figure[src] — svg inline / img / iframe, bypasses DOMPurify ─
    const htmlFigs = [];
    md = md.replace(/:::figure\[([^\]]+)\]\s*\n([\s\S]*?)\n:::/g, (_, src, caption) => {
      const token = `@@HTMLFIG_${htmlFigs.length}@@`;
      const trimSrc = src.trim();
      const isSvg = /\.svg$/i.test(trimSrc);
      const isImg = !isSvg && /\.(png|jpe?g|gif|webp)$/i.test(trimSrc);
      htmlFigs.push({ src: trimSrc, caption: caption.trim(), isImg, isSvg });
      return token;
    });

    // ── Process all theorem / definition / example / proof blocks ─────────
    const TYPES = {
      theorem:     { en: 'Theorem',     it: 'Teorema',       style: 'theorem',    noNum: false },
      lemma:       { en: 'Lemma',       it: 'Lemma',         style: 'theorem',    noNum: false },
      proposition: { en: 'Proposition', it: 'Proposizione',  style: 'theorem',    noNum: false },
      corollary:   { en: 'Corollary',   it: 'Corollario',    style: 'theorem',    noNum: false },
      claim:       { en: 'Claim',       it: 'Affermazione',  style: 'theorem',    noNum: false },
      definition:  { en: 'Definition',  it: 'Definizione',   style: 'definition', noNum: false },
      notation:    { en: 'Notation',    it: 'Notazione',     style: 'definition', noNum: false },
      example:     { en: 'Example',     it: 'Esempio',       style: 'example',    noNum: false },
      remark:      { en: 'Remark',      it: 'Osservazione',  style: 'remark',     noNum: false },
      observation: { en: 'Observation', it: 'Osservazione',  style: 'remark',     noNum: false },
      note:        { en: 'Note',        it: 'Nota',          style: 'remark',     noNum: false },
      proof:       { en: 'Proof',       it: 'Dimostrazione', style: 'proof',      noNum: true  },
      principle:   { en: 'Principle',   it: 'Principio',     style: 'principle',  noNum: true, titleOnly: true },
    };
    const counters = {};
    const blocks = [];

    md = await replaceAsync(md, /:::(\w+)(?:\[([^\]]*)\])?\s*\n([\s\S]*?)\n:::/g,
      async (_, type, name, content) => {
        const key = type.toLowerCase();
        const info = TYPES[key];
        if (!info) return _;
        const lang = state.lang === 'it' ? 'it' : 'en';
        let label;
        if (info.titleOnly) {
          label = name || info[lang];
        } else {
          label = info[lang];
          if (!info.noNum) {
            counters[key] = (counters[key] || 0) + 1;
            label += ` ${counters[key]}`;
          }
          if (name) label += ` (${name})`;
        }

        let inner = await renderMarkdownFragment(content.trim());
        const labelHtml = info.style === 'proof'
          ? `<em class="theorem-label">${label}.</em>&ensp;`
          : info.style === 'principle'
            ? `<strong class="theorem-label">${esc(label)}</strong>`
            : `<strong class="theorem-label">${label}.</strong>&ensp;`;

        const pIdx = inner.indexOf('<p>');
        if (pIdx !== -1) {
          inner = inner.slice(0, pIdx + 3) + labelHtml + inner.slice(pIdx + 3);
        } else {
          inner = `<p>${labelHtml}</p>` + inner;
        }
        if (info.style === 'proof') {
          const lastEnd = inner.lastIndexOf('</p>');
          if (lastEnd !== -1)
            inner = inner.slice(0, lastEnd) + '<span class="theorem-qed">□</span>' + inner.slice(lastEnd);
        }

        const token = `@@BLOCK_${blocks.length}@@`;
        blocks.push(`<div class="theorem-block theorem-block--${info.style}">${inner}</div>`);
        return token;
      }
    );

    let html = await renderMarkdownFragment(md);

    blocks.forEach((b, i) => {
      html = html
        .replace(`<p>@@BLOCK_${i}@@</p>`, b)
        .replace(`@@BLOCK_${i}@@`, b);
    });

    for (const [i, { src, caption, isImg, isSvg }] of htmlFigs.entries()) {
      const capHtml = window.marked ? marked.parseInline(caption) : caption;
      const safeTitle = caption.replace(/"/g, '&quot;').replace(/</g, '&lt;');
      let media;
      if (isSvg) {
        try {
          const svgResp = await fetch(src);
          let svgText = await svgResp.text();
          svgText = svgText.replace(/<script[\s\S]*?<\/script>/gi, '');
          // Merge into an existing class attribute: a duplicate class attr is dropped by the browser,
          // which would lose the SVG's own class (and the CSS variables scoped to it).
          svgText = svgText.replace(/<svg\b[^>]*>/, (tag) => /\sclass="/.test(tag)
            ? tag.replace(/\sclass="/, ' class="post-html-figure__svg ')
            : tag.replace('<svg', '<svg class="post-html-figure__svg"'));
          // SVGs that ship their own light/dark palette (keyed on data-theme) must not be inverted in dark mode
          if (/data-theme="dark"/.test(svgText)) {
            svgText = svgText.replace('class="post-html-figure__svg', 'class="post-html-figure__svg post-html-figure__svg--themed');
          }
          svgText = svgText.replace(/(<svg[^>]*>)/, '$1<rect width="100%" height="100%" class="post-html-figure__bg"/>');
          media = svgText;
        } catch {
          media = `<img src="${src}" alt="${safeTitle}" class="post-html-figure__img" loading="lazy" decoding="async">`;
        }
      } else if (isImg) {
        media = `<img src="${src}" alt="${safeTitle}" class="post-html-figure__img" loading="lazy" decoding="async">`;
      } else {
        media = `<iframe src="${src}" class="post-html-figure__frame" title="${safeTitle}" loading="lazy" scrolling="no"></iframe>`;
      }
      const fig = `<figure class="post-html-figure">` +
        media +
        `<figcaption class="post-html-figure__caption">${capHtml}</figcaption>` +
        `</figure>`;
      html = html.replace(`<p>@@HTMLFIG_${i}@@</p>`, fig).replace(`@@HTMLFIG_${i}@@`, fig);
    }

    // Replace [@key] citations in final HTML (after blocks are resolved)
    html = html.replace(/\[@([^\]]+)\]/g, (_, key) => {
      const ref = refs[key.trim()];
      if (ref) return `<a class="cite-inline" href="#ref-${key.trim()}">(${ref.inlineCite})</a>`;
      return `[@${key}]`;
    });

    return { bodyHtml: html, refsHtml };
  }

  function fitKatexDisplays(container) {
    if (!container) return;
    const minScale = window.innerWidth <= 450 ? 0.7 : 0.8;
    container.querySelectorAll('.katex-display').forEach(disp => {
      const katexEl = disp.querySelector(':scope > .katex');
      if (!katexEl) return;
      katexEl.style.fontSize = '';
      if (disp.scrollWidth > disp.clientWidth + 1) {
        const ratio = disp.clientWidth / disp.scrollWidth;
        katexEl.style.fontSize = `${Math.max(ratio, minScale)}em`;
      }
    });
  }

  function renderMath(container) {
    if (window.renderMathInElement) {
    renderMathInElement(container, {
      delimiters: [
        { left: '$$',   right: '$$',   display: true  },
        { left: '\\[',  right: '\\]',  display: true  },
        { left: '$',    right: '$',    display: false },
        { left: '\\(',  right: '\\)',  display: false },
        { left: '\\begin{equation}',  right: '\\end{equation}',  display: true },
        { left: '\\begin{equation*}', right: '\\end{equation*}', display: true },
        { left: '\\begin{align}',     right: '\\end{align}',     display: true },
        { left: '\\begin{align*}',    right: '\\end{align*}',    display: true },
        { left: '\\begin{gather}',    right: '\\end{gather}',    display: true },
        { left: '\\begin{gather*}',   right: '\\end{gather*}',   display: true },
        { left: '\\begin{multline}',  right: '\\end{multline}',  display: true },
        { left: '\\begin{multline*}', right: '\\end{multline*}', display: true }
      ],
      throwOnError: false
    });
    }
    let eqN = 0;
    container.querySelectorAll('.math-display.math-eq-numbered').forEach(div => {
      eqN++;
      const num = document.createElement('span');
      num.className = 'math-eq-number';
      num.textContent = `(${eqN})`;
      div.appendChild(num);
    });
  }

  function formatMonthYearShort(ym) {
  if (!ym) return '';
  const [y, m] = String(ym).split('-').map(Number);
  if (!y || !m) return ym;

  const d = new Date(y, m - 1, 1);
  const loc = state.lang === 'it' ? 'it-IT' : 'en-GB';

  // month: 'short' -> IT: "feb", "giu" | EN: "Feb", "Jun"
  let s = new Intl.DateTimeFormat(loc, { month: 'short', year: 'numeric' }).format(d);

  // Remove trailing dot some locales produce (e.g., "feb." -> "feb")
  s = s.replace('.', '');

  // en-GB returns "Sept" for September; normalise to 3-letter "Sep"
  s = s.replace('Sept', 'Sep');

  // Capitalize first letter -> "Feb 2026", "Giu 2026"
  s = s.charAt(0).toUpperCase() + s.slice(1);

  return s;
}

// Normalize en-GB "Sept" → "Sep" (applied after any Intl month format)
function fixSept(s) { return s.replace('Sept', 'Sep'); }

  function slugifyHeading(text) {
    return String(text || '')
      .toLowerCase()
      .trim()
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-');
  }

  function setupPostTOC(container) {
    if (!container) return;

    const toc = container.querySelector('.post-toc');
    const body = container.querySelector('.post-page-body');
    if (!toc || !body) return;

    const headings = Array.from(body.querySelectorAll('h2, h3'));
    if (!headings.length) {
      toc.remove();
      return;
    }

    // Ensure headings have IDs
    const usedIds = new Set();
    headings.forEach((h, idx) => {
      let base = h.id || slugifyHeading(h.textContent) || `section-${idx + 1}`;
      let id = base;
      let n = 2;
      while (usedIds.has(id) || document.getElementById(id)) {
        id = `${base}-${n++}`;
      }
      h.id = id;
      usedIds.add(id);
    });

    const tocLabel = state.lang === 'it' ? 'Indice' : 'Index';

    toc.innerHTML = `
      <nav class="post-toc-nav" aria-label="${tocLabel}">
        ${headings.map(h => `
          <button
            class="post-toc-link post-toc-link--${h.tagName.toLowerCase()}"
            type="button"
            data-target="${h.id}"
          >
            ${h.textContent}
          </button>
        `).join('')}
      </nav>
    `;

    const links = Array.from(toc.querySelectorAll('.post-toc-link'));

    let tocClickLock = false;

    links.forEach((link) => {
      link.addEventListener('click', () => {
        const id = link.dataset.target;
        const target = document.getElementById(id);
        if (!target) return;

        tocClickLock = true;
        setActive(id);

        target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });

        setTimeout(() => { tocClickLock = false; }, 450);
      });
    });

    const setActive = (id) => {
      links.forEach(link => {
        link.classList.toggle('active', link.dataset.target === id);
      });
    };

    // Smooth-ish active section tracking
    const observer = new IntersectionObserver(
      (entries) => {
        if (tocClickLock) return;

        const visible = entries
          .filter(e => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);

        if (visible.length) {
          setActive(visible[0].target.id);
        }
      },
      {
        root: null,
        rootMargin: '-90px 0px -70% 0px',
        threshold: [0, 0.2, 0.6, 1]
      }
    );

    headings.forEach(h => observer.observe(h));

    // Fallback: mark first heading initially
    setActive(headings[0].id);
  }

  function setupCopyLinks(bodyEl, isIt) {
    if (!bodyEl) return;
    const usedIds = new Set();
    const liveEl  = document.createElement('span');
    liveEl.setAttribute('aria-live', 'polite');
    liveEl.setAttribute('aria-atomic', 'true');
    liveEl.className = 'post-copy-live';
    bodyEl.appendChild(liveEl);
    bodyEl.querySelectorAll('h2, h3').forEach((h, idx) => {
      if (!h.id) {
        let base = slugifyHeading(h.textContent) || `section-${idx + 1}`;
        let id = base; let n = 2;
        while (usedIds.has(id)) { id = `${base}-${n++}`; }
        h.id = id;
      }
      usedIds.add(h.id);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'post-heading-copy';
      btn.setAttribute('aria-label', isIt ? 'Copia link' : 'Copy link');
      btn.innerHTML = `<svg viewBox="0 0 16 16" fill="none" width="13" height="13" aria-hidden="true"><path d="M6.5 10.5H4a2.5 2.5 0 0 1 0-5h2.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M9.5 5.5H12a2.5 2.5 0 0 1 0 5H9.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><line x1="5.5" y1="8" x2="10.5" y2="8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const url = location.origin + location.pathname + '#' + h.id;
        navigator.clipboard.writeText(url).then(() => {
          liveEl.textContent = isIt ? 'Copiato!' : 'Copied!';
          setTimeout(() => { liveEl.textContent = ''; }, 2000);
        }).catch(() => {});
      });
      h.appendChild(btn);
    });
  }

  /* =========================================================
     UI components
  ========================================================== */
  function socialIcon(item, opts = {}) {
    const mono = !!opts.mono;

    // Mono variant: use CSS mask so the icon color becomes "currentColor"
    if (mono) {
      return `
        <a class="icon-btn icon-btn--mono"
          href="${item.href}"
          ${item.newTab ? 'target="_blank" rel="noopener"' : ''}
          aria-label="${item.label}"
          style="--icon-url: url('assets/svg/${item.icon}')"
        ></a>
      `;
    }

    // Default variant (used elsewhere): keep original colored SVG via <img>
    return `
      <a class="icon-btn icon-btn--circle"
        href="${item.href}"
        ${item.newTab ? 'target="_blank" rel="noopener"' : ''}
        aria-label="${item.label}">
        <img src="assets/svg/${item.icon}" alt="${item.label}" width="20" height="20" decoding="async">
      </a>
    `;
  }

  function pageHeaderHTML(title, intro) {
    return `
      <section class="section section-head">
        <h1>${title}</h1>
        ${intro ? `<p class="rs-lede">${intro}</p>` : ``}
      </section>
    `;
  }


  /* =========================================================
     Page meta helpers
  ========================================================== */
  function setPageMeta(title, description) {
    const siteName = 'Angelo Nardone';
    const fullTitle = title ? `${siteName} - ${title}` : siteName;
    document.title = fullTitle;
    const set = (sel, val) => { const el = document.querySelector(sel); if (el) el.setAttribute('content', val); };
    set('meta[name="description"]',        description || '');
    set('meta[property="og:title"]',       fullTitle);
    set('meta[property="og:description"]', description || '');
    const canonUrl = location.origin + location.pathname.replace(/\/?$/, '/');
    set('meta[property="og:url"]', canonUrl);
    const canon = document.querySelector('link[rel="canonical"]');
    if (canon) canon.href = canonUrl;
    set('meta[name="twitter:title"]',      fullTitle);
    set('meta[name="twitter:description"]',description || '');
    const ldArticle = document.getElementById('ld-article');
    if (ldArticle) ldArticle.remove();
  }

  function setArticleJsonLd(p) {
    const script = document.createElement('script');
    script.type = 'application/ld+json';
    script.id = 'ld-article';
    script.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'Article',
      'headline': p.title || '',
      'description': p.abstract || '',
      'datePublished': p.date || '',
      'author': { '@type': 'Person', 'name': 'Angelo Nardone', 'url': 'https://angelido.github.io/' },
      'url': location.href
    });
    document.head.appendChild(script);
  }

  /* =========================================================
     Shared render helpers (H1)
  ========================================================== */
  const esc     = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const escAttr = esc;
  const pickText = (x) => !x ? '' : (typeof x === 'object' ? (x[state.lang] || x.en || '') : String(x));

  function fmtAuthors(str, isIt) {
    if (!str) return '';
    const authors = str.split(', ').map((name) => {
      const tokens = name.trim().split(' ');
      if (tokens.length < 2) return esc(name);
      const last     = tokens[tokens.length - 1];
      const initials = tokens.slice(0, -1).map((t) => t[0] + '.').join(' ');
      const abbr = `${initials} ${last}`;
      return abbr === 'A. Nardone' ? `<strong>${esc(abbr)}</strong>` : esc(abbr);
    });
    if (authors.length === 1) return authors[0];
    if (authors.length === 2) return authors.join(isIt ? ' e ' : ' and ');
    return authors.slice(0, -1).join(', ') + (isIt ? ' e ' : ', and ') + authors[authors.length - 1];
  }

  const _peerStatuses = new Set(['to appear', 'published', 'in pubblicazione', 'pubblicato']);
  function reviewBadge(status) {
    if (!status) return '';
    return _peerStatuses.has(status.toLowerCase())
      ? `<span class="pub-review-badge pub-review-badge--peer">● Peer-reviewed</span>`
      : `<span class="pub-review-badge pub-review-badge--preprint">● Preprint</span>`;
  }

  const _DOC_SET   = new Set(['doi', 'arxiv', 'paper', 'pdf', 'preprint', 'short paper']);
  const _CODE_SET  = new Set(['github', 'code', 'repo']);
  const _EVENT_SET = new Set(['event', 'poster', 'slide', 'slides', 'school page', 'pagina scuola', 'locandina', 'evento']);
  function btnKind(label) {
    const l = (label || '').toLowerCase();
    if (_CODE_SET.has(l))  return ' rs-btn--code';
    if (_EVENT_SET.has(l)) return ' rs-btn--event';
    if (_DOC_SET.has(l))   return ' rs-btn--doc';
    return '';
  }

  function topicChipHtml(key, taxonomy) {
    const t = (taxonomy || []).find(x => x.key === key);
    return `<span class="rs-chip">${t ? esc(t.label) : esc(key)}</span>`;
  }
  function kwChipHtml(kw, kwTitle) {
    return `<span class="rs-chip--kw" title="${escAttr(kwTitle)}" aria-label="${escAttr(kwTitle)}: ${escAttr(kw)}">${esc(kw)}</span>`;
  }
  function sortTopicArr(arr, taxonomy) {
    return [...(arr || [])].sort((a, b) => {
      const ia = (taxonomy || []).findIndex(x => x.key === a);
      const ib = (taxonomy || []).findIndex(x => x.key === b);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
    });
  }
  function sortKwArr(arr) {
    return [...(arr || [])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'}));
  }

  function buildBibtex(p) {
    if (p.bibtex) return p.bibtex;
    const key  = `${(p.authors||'').split(',')[0].split(' ').pop().toLowerCase()}${p.year||''}`;
    const type = _peerStatuses.has((p.status||'').toLowerCase()) ? 'inproceedings' : 'misc';
    const fields = [`  title={${p.title||''}}`, `  author={${p.authors||''}}`, `  year={${p.year||''}}`];
    if (p.venue)  fields.push(`  booktitle={${p.venue}}`);
    if (p.pages)  fields.push(`  pages={${p.pages.replace(/–/g,'--')}}`);
    if (p.doi)    fields.push(`  doi={${p.doi}}`);
    return `@${type}{${key},\n${fields.map((f, i) => f + (i < fields.length - 1 ? ',' : '')).join('\n')}\n}`;
  }
  function buildAPA(p) {
    const authorsAPA = (p.authors||'').split(', ').map(name => {
      const parts = name.trim().split(' ');
      if (parts.length < 2) return name;
      const last  = parts[parts.length - 1];
      const inits = parts.slice(0, -1).map(t => t[0] + '.').join(' ');
      return `${last}, ${inits}`;
    });
    const authStr = authorsAPA.length <= 2
      ? authorsAPA.join(', & ')
      : authorsAPA.slice(0, -1).join(', ') + ', & ' + authorsAPA[authorsAPA.length - 1];
    const arxivLA  = (p.links||[]).find(l => l.url?.includes('arxiv.org/abs/'));
    const arxivIdA = arxivLA ? arxivLA.url.split('/abs/')[1] : null;
    const venue = p.proceedings || p.venueShort || p.venue || (arxivIdA ? `arXiv preprint arXiv:${arxivIdA}` : '');
    const pages = p.pages ? `, pp. ${p.pages}` : '';
    const doi   = p.doi ? ` https://doi.org/${p.doi}` : '';
    const venuePart = [venue + pages, p.publisher || ''].filter(Boolean).join('. ');
    return (`${authStr} (${p.year||''}). ${p.title||''}.` + (venuePart ? ` ${venuePart}.` : '') + doi).replace(/\.{2,}/g, '.').trimEnd();
  }
  function buildPlain(p) {
    const doi = p.doi ? ` DOI: ${p.doi}` : '';
    const arxivLP  = (p.links||[]).find(l => l.url?.includes('arxiv.org/abs/'));
    const arxivIdP = arxivLP ? arxivLP.url.split('/abs/')[1] : null;
    const venue = p.proceedings || p.venueShort || p.venue || (arxivIdP ? `arXiv preprint arXiv:${arxivIdP}` : '');
    const pages = p.pages ? `, pp. ${p.pages}` : '';
    return (`${p.authors||''} (${p.year||''}). ${p.title||''}.` + ((venue + pages) ? ` ${venue + pages}.` : '') + doi).trimEnd();
  }

  function renderPubRow(p, idx, opts) {
    const {
      isIt       = false,
      taxonomy   = [],
      citeBtnLbl = 'Cite',
      citeBib    = 'Copy BibTeX',
      citeApa    = 'Copy APA',
      citePlain  = 'Copy plain text',
      citeDl     = 'Download .bib file',
      abstractLbl = 'Abstract',
    } = opts || {};
    const kwTitle    = isIt ? 'Parola chiave (usata dalla ricerca)' : 'Keyword (used by search)';
    const venueDisplay = p.venueShort || '';
    const arxivLM  = (p.links||[]).find(l => l.url?.includes('arxiv.org/abs/'));
    const arxivIdM = arxivLM ? arxivLM.url.split('/abs/')[1] : null;
    const pubPart  = [p.publisher, p.pages ? `pp. ${p.pages}` : null].filter(Boolean).join(', ');
    const metaVenue = venueDisplay || (['preprint'].includes((p.status||'').toLowerCase()) ? 'Preprint' : '');
    const metaExtra = (!venueDisplay && arxivIdM) ? `arXiv:${arxivIdM}` : (pubPart || null);
    const metaParts = [p.year, metaVenue, metaExtra].filter(Boolean).join(' · ');
    const topicChips = sortTopicArr(p.topics||[], taxonomy).map(k => topicChipHtml(k, taxonomy)).join('');
    const kwChips    = sortKwArr(p.keywords||[]).map(k => kwChipHtml(k, kwTitle)).join('');
    const links      = (p.links||[]).filter(l => l.url);
    const linkBtns   = links.map(l => `<a class="rs-btn${btnKind(l.label)}" href="${escAttr(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');
    const citeMenu   = `<div class="res-cite-wrap" data-idx="${idx}">
      <button class="rs-btn rs-btn--act rs-btn--cite" aria-expanded="false" aria-haspopup="menu" type="button">
        ${esc(citeBtnLbl)}<svg class="res-cite-caret" viewBox="0 0 10 6" fill="none" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="res-cite-menu" role="menu" hidden>
        <button class="res-cite-item" role="menuitem" data-action="copy-bibtex">${esc(citeBib)}</button>
        <button class="res-cite-item" role="menuitem" data-action="copy-apa">${esc(citeApa)}</button>
        <button class="res-cite-item" role="menuitem" data-action="copy-plain">${esc(citePlain)}</button>
        <button class="res-cite-item" role="menuitem" data-action="download-bib">${esc(citeDl)}</button>
      </div>
    </div>`;
    const absBtn = p.abstract
      ? `<button class="rs-btn rs-btn--act rs-btn--abstract" aria-expanded="false" type="button">${esc(abstractLbl)}</button>` : '';
    return `<li class="res-pub rs-row-item--pub" data-pub-idx="${idx}" data-res-id="pub-${idx}" data-topics='${JSON.stringify(p.topics||[])}'>
      ${p.id ? `<a class="rs-row-link" href="/research/${escAttr(p.id)}" aria-label="${escAttr(p.title || '')}" tabindex="0"></a>` : ''}
      ${metaParts ? `<div class="pub-meta res-pub-meta-line">${esc(metaParts)}</div>` : ''}
      ${reviewBadge(p.status)}
      <h3 class="res-pub-title" lang="en" data-orig-title="${escAttr(p.title)}">${esc(p.title)}</h3>
      <div class="res-pub-authors pub-meta">${fmtAuthors(p.authors, isIt)}</div>
      ${(topicChips||kwChips) ? `<div class="res-pub-tags">${topicChips}${(topicChips && kwChips) ? '<span class="rs-sep" aria-hidden="true"></span>' : ''}${kwChips}</div>` : ''}
      <div class="res-pub-buttons">${linkBtns}${citeMenu}${absBtn}</div>
      ${p.abstract ? `<div class="res-pub-abstract" hidden lang="en"><p>${esc(p.abstract)}</p></div>` : ''}
      <div class="res-cite-feedback" aria-live="polite" aria-atomic="true"></div>
    </li>`;
  }

  /* shared: strip accents + lowercase for substring search */
  const nrm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  /* shared search bar HTML (H13.3) */
  function starsHtml(rating, isIt) {
    if (rating == null) return '';
    const pct    = (Math.floor(Math.min(10, Math.max(0, Number(rating)))) / 10 * 100).toFixed(2);
    const numStr = Number(rating).toLocaleString(isIt ? 'it-IT' : 'en-GB', { maximumFractionDigits: 1 });
    const lbl    = isIt ? `Voto ${numStr} su 10` : `Rating ${numStr} out of 10`;
    return `<span class="rs-pick-stars" role="img" aria-label="${escAttr(lbl)}"><span class="rs-pick-stars-wrap" aria-hidden="true"><span class="rs-pick-stars-bg">★★★★★</span><span class="rs-pick-stars-fg" style="width:${pct}%">★★★★★</span></span><span class="rs-pick-stars-num" aria-hidden="true">${numStr}/10</span></span>`;
  }

  function renderSearchBar({ inputId, placeholder, clearLabel }) {
    const svgLens = `<svg class="res-search-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5.5" stroke="currentColor" stroke-width="1.5"/><line x1="12" y1="12" x2="16" y2="16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
    const svgX    = `<svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><line x1="1" y1="1" x2="13" y2="13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="13" y1="1" x2="1" y2="13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`;
    return `<div class="res-search-bar" role="search">
      <div class="res-search-wrap">
        ${svgLens}
        <input type="search" id="${escAttr(inputId)}" class="res-search-input"
               placeholder="${escAttr(placeholder)}" autocomplete="off" spellcheck="false">
        <button class="res-search-clear" id="${escAttr(inputId + '-clear')}" type="button"
                aria-label="${esc(clearLabel)}" hidden>${svgX}</button>
      </div>
    </div>`;
  }

  function renderNewsRow(item, opts) {
    const { isIt = false, kindLabels = {} } = opts || {};
    const dateStr = (() => {
      if (!item.date) return '';
      const parts = item.date.split('-');
      const mo = fixSept(new Date(+parts[0], +parts[1] - 1, 1)
        .toLocaleString(isIt ? 'it-IT' : 'en-GB', { month: 'short' }));
      const day = parts[2] ? parts[2].padStart(2, '0') + ' ' : '';
      return `${day}${isIt ? mo.toLowerCase() : mo} ${parts[0]}`;
    })();
    const dateShortStr = (() => {
      if (!item.date) return '';
      const parts = item.date.split('-');
      const yr = +parts[0];
      const d = new Date(yr, +parts[1] - 1, +(parts[2] || 1));
      const loc = isIt ? 'it-IT' : 'en-GB';
      return fixSept(yr === new Date().getFullYear()
        ? d.toLocaleDateString(loc, { day: '2-digit', month: 'short' })
        : d.toLocaleDateString(loc, { month: 'short', year: 'numeric' }));
    })();
    const isExternal = item.link && (item.link.startsWith('http') || item.link.startsWith('//'));
    // No ↗ arrow on news titles, even for external links
    const extArrow = '';
    // H8.4: kind in col3 (right column); supports both item.kind (new) and item.tag (old)
    const kind = item.kind || item.tag || '';
    // H9.2: tag badge (border+color, no dot)
    const kindHtml = kind
      ? `<span class="rs-news-kind rs-news-kind--${escAttr(kind)}">${esc(kindLabels[kind] || kind)}</span>`
      : '';
    const title = item.title || item.text || '';
    const inner = `<div class="rs-row rs-row--news">
      <div class="rs-row-date"><span class="rs-date-long">${esc(dateStr)}</span><span class="rs-date-short">${esc(dateShortStr)}</span></div>
      <div class="rs-row-main">
        <span class="rs-row-name">${esc(title)}${extArrow}</span>
        ${item.description ? `<div class="rs-row-abstract rs-news-desc">${esc(item.description)}</div>` : ''}
      </div>
      ${kindHtml}
    </div>`;
    if (item.link) {
      const target = isExternal ? ' target="_blank" rel="noopener"' : '';
      return `<a href="${escAttr(item.link)}" class="rs-row-item rs-row-item--link"${target}>${inner}</a>`;
    }
    return `<div class="rs-row-item">${inner}</div>`;
  }

  function renderPostRow(post, opts) {
    const { lang = 'en', tagTypes = {} } = opts || {};
    const isIt = lang === 'it';
    const dateStr = (() => {
      if (!post.date) return '';
      const d = new Date(post.date + 'T00:00:00');
      return isNaN(d.getTime()) ? post.date
        : fixSept(d.toLocaleDateString(isIt ? 'it-IT' : 'en-GB', { year: 'numeric', month: 'short', day: '2-digit' }));
    })();
    const title = esc(isIt && post.title_it ? post.title_it : post.title || '');
    const abstract = post.abstract || '';
    const tagHtml = renderPostTags(post, tagTypes);
    // H8.10: use pre-computed readMins from JSON — never calculate from post.content (it's a file path)
    const readMins = post.readMins || null;
    const minReadLbl = isIt ? 'min di lettura' : 'min read';
    // thumbnail (3rd column, hidden <600px via CSS)
    const thumbHtml = post.thumb
      ? `<img class="rs-row-thumb" src="${escAttr(post.thumb)}" alt="" width="96" height="64" loading="lazy" decoding="async">`
      : `<div></div>`;
    return `<a href="/posts/${escAttr(post.id)}" class="rs-row-item rs-row-item--link">
      <div class="rs-row rs-row--post">
        <div class="rs-row-date">${esc(dateStr)}</div>
        <div class="rs-row-main">
          <span class="rs-row-name">${title}</span>
          ${abstract ? `<div class="rs-row-abstract">${esc(abstract)}</div>` : ''}
          <div class="rs-row-meta--secondary">
            ${tagHtml}
            ${readMins ? `<span>${readMins}&thinsp;${esc(minReadLbl)}</span>` : ''}
          </div>
        </div>
        ${thumbHtml}
      </div>
    </a>`;
  }

  /* H9.3: render post type tags with color coding from tags.json */
  function renderPostTags(post, tagTypes) {
    const tags = Array.isArray(post.tags) ? post.tags : [];
    if (!tags.length) return '';
    const typesMap  = tagTypes || {};
    const typeTags  = tags.filter(t => typesMap[t]);
    const topicTags = tags.filter(t => !typesMap[t]);
    const typeHtml  = typeTags.map(t => `<span class="rs-post-tag rs-post-tag--${escAttr(typesMap[t])}">${esc(t)}</span>`).join('');
    const topicHtml = topicTags.map(t => `<span class="rs-chip">${esc(t)}</span>`).join('');
    const sep = (typeTags.length && topicTags.length) ? '<span class="rs-sep" aria-hidden="true"></span>' : '';
    return topicHtml + sep + typeHtml;
  }

  /* H8.7: compact pub row for home — year | title + authors + status/venue + link btns */
  function renderPubRowCompact(p, opts) {
    const { isIt = false } = opts || {};
    const year = p.year || (p.date ? p.date.slice(0, 4) : '');
    const arxivL  = (p.links || []).find(l => l.url?.includes('arxiv.org/abs/'));
    const arxivId = arxivL ? arxivL.url.split('/abs/')[1] : null;
    const venueDisplay = p.venueShort || '';
    const metaVenue = venueDisplay || (arxivId ? `arXiv:${arxivId}` : '');
    const badge = reviewBadge(p.status);
    const docLinks = (p.links || []).filter(l => l.url && _DOC_SET.has((l.label || '').toLowerCase()));
    const linkBtns = docLinks.map(l => `<a class="rs-btn rs-btn--sm${btnKind(l.label)}" href="${escAttr(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');
    return `<div class="rs-row-item rs-row-item--pub">
      ${p.id ? `<a class="rs-row-link" href="/research/${escAttr(p.id)}" aria-label="${escAttr(p.title || '')}" tabindex="0"></a>` : ''}
      <div class="rs-row rs-row--pub-compact">
        <div class="rs-row-date">${esc(String(year))}</div>
        <div class="rs-row-main">
          <span class="rs-row-name">${esc(p.title || '')}</span>
          <div class="rs-pub-compact-authors pub-meta">${fmtAuthors(p.authors, isIt)}</div>
          <div class="rs-row-meta--secondary">
            ${badge}
            ${metaVenue ? `<span>${esc(metaVenue)}</span>` : ''}
            ${linkBtns}
          </div>
        </div>
      </div>
    </div>`;
  }

  /* =========================================================
     H9.4: Publication detail page  /research/<id>
  ========================================================== */
  function renderPubDetail(pubId) {
    const app = $('#app');
    const pubs = state.data.publications || [];
    const p = pubs.find(x => x.id === pubId);
    if (!p) { renderNotFound(); return; }

    const isIt = state.lang === 'it';
    const taxonomy = state.data.topics || [];

    const firstSentence = (p.abstract || '').split(/(?<=[.!?])\s+/)[0] || '';
    setPageMeta(p.title, firstSentence || p.abstract || '');

    const backLbl     = '← Research';
    const abstractLbl = 'Abstract';
    const detailsLbl  = isIt ? 'Dettagli pubblicazione' : 'Publication details';
    const citeLbl     = isIt ? 'Citazione' : 'Cite';
    const apaLbl      = 'APA';
    const bibtexLbl   = 'BibTeX';
    const copyLbl     = isIt ? 'Copia' : 'Copy';
    const copiedLbl   = isIt ? 'Copiato!' : 'Copied!';
    const dlBibLbl    = isIt ? 'Scarica .bib' : 'Download .bib';

    const links    = (p.links || []).filter(l => l.url);
    const linkBtns = links.map(l =>
      `<a class="rs-btn${btnKind(l.label)}" href="${escAttr(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`
    ).join('');

    const kwTitle   = isIt ? 'Parola chiave' : 'Keyword';
    const topicChips = sortTopicArr(p.topics || [], taxonomy).map(k => topicChipHtml(k, taxonomy)).join('');
    const kwChips    = sortKwArr(p.keywords || []).map(k => kwChipHtml(k, kwTitle)).join('');
    const tagsHtml   = (topicChips || kwChips)
      ? `<div class="res-pub-tags rs-pub-detail-tags">${topicChips}${topicChips && kwChips ? '<span class="rs-sep" aria-hidden="true"></span>' : ''}${kwChips}</div>`
      : '';

    const dlItems = [];
    if (p.type)       dlItems.push([isIt ? 'Tipo' : 'Type', esc(p.type)]);
    if (p.venue)      dlItems.push([isIt ? 'Venue' : 'Venue', p.venueLink
      ? `<a class="rs-pub-venue-link" href="${escAttr(p.venueLink)}" target="_blank" rel="noopener">${esc(p.venue)}</a>`
      : esc(p.venue)]);
    if (p.publisher)   dlItems.push([isIt ? 'Editore' : 'Publisher', esc(p.publisher)]);
    if (p.proceedings) dlItems.push(['Proceedings', esc(p.proceedings)]);
    if (p.pages)       dlItems.push([isIt ? 'Pagine' : 'Pages', esc(p.pages)]);
    if (p.doi)         dlItems.push(['DOI', `<a class="rs-pub-venue-link" href="https://doi.org/${escAttr(p.doi)}" target="_blank" rel="noopener">${esc(p.doi)}</a>`]);
    if (p.date)        dlItems.push([isIt ? 'Data' : 'Date', esc(p.date)]);
    if (p.city && p.country) dlItems.push([isIt ? 'Luogo' : 'Location', esc(`${p.city}, ${p.country}`)]);
    else if (p.year && !p.date) dlItems.push([isIt ? 'Anno' : 'Year', esc(String(p.year))]);

    const dlHtml = dlItems.length
      ? `<dl class="rs-pub-detail-dl">${dlItems.map(([dt, dd]) => `<dt>${dt}</dt><dd>${dd}</dd>`).join('')}</dl>`
      : '';

    const apa     = buildAPA(p);
    const bibtex  = buildBibtex(p);
    const bibUri  = 'data:text/plain;charset=utf-8,' + encodeURIComponent(bibtex);
    const bibName = (p.id || 'citation') + '.bib';

    app.innerHTML = `
      <div class="rs-head">
        <div class="rs-head-text">
          <a class="rs-back-link" href="/research">${backLbl}</a>
        </div>
      </div>
      <div class="rs-pub-detail-wrap">
        <div class="rs-pub-detail-status">
          ${reviewBadge(p.status)}
          ${p.type ? `<span class="rs-pub-detail-type">${esc(p.type)}</span>` : ''}
        </div>
        <h1 class="rs-pub-detail-title">${esc(p.title || '')}</h1>
        <div class="rs-pub-detail-authors pub-meta">${fmtAuthors(p.authors, isIt)}</div>
        ${linkBtns ? `<div class="rs-head-btns rs-pub-detail-btns">${linkBtns}</div>` : ''}

        ${tagsHtml}

        ${p.abstract ? `
        <section class="rs-sec">
          <div class="rs-sec-header"><h2>${abstractLbl}</h2></div>
          <p class="rs-pub-detail-abstract" lang="en">${esc(p.abstract)}</p>
        </section>` : ''}

        ${dlHtml ? `
        <section class="rs-sec">
          <div class="rs-sec-header"><h2>${detailsLbl}</h2></div>
          ${dlHtml}
        </section>` : ''}

        <section class="rs-sec">
          <div class="rs-sec-header"><h2>${citeLbl}</h2></div>
          <div class="rs-pub-detail-cite">
            <div class="rs-pub-cite-block">
              <div class="rs-pub-cite-header">
                <div class="rs-pub-cite-label">${apaLbl}</div>
                <button class="rs-btn rs-btn--sm rs-btn--act rs-pub-cite-copy" data-copy-id="pd-apa" type="button">${copyLbl}</button>
              </div>
              <div class="rs-pub-cite-text" id="pd-apa">${esc(apa)}</div>
            </div>
            <div class="rs-pub-cite-block">
              <div class="rs-pub-cite-header">
                <div class="rs-pub-cite-label">${bibtexLbl}</div>
                <button class="rs-btn rs-btn--sm rs-btn--act rs-pub-cite-copy" data-copy-id="pd-bibtex" type="button">${copyLbl}</button>
                <a class="rs-btn rs-btn--sm rs-btn--act" href="${bibUri}" download="${escAttr(bibName)}">${dlBibLbl}</a>
              </div>
              <pre class="rs-pub-cite-pre" id="pd-bibtex">${esc(bibtex)}</pre>
            </div>
          </div>
        </section>
      </div>
    `;

    const ac = new AbortController();
    app.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-copy-id]');
      if (!btn) return;
      const el = document.getElementById(btn.dataset.copyId);
      if (!el) return;
      const text = el.textContent;
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = Object.assign(document.createElement('textarea'), { value: text });
          Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        }
        const orig = btn.textContent;
        btn.textContent = copiedLbl;
        setTimeout(() => { btn.textContent = orig; }, 1800);
      } catch (_) {}
    }, { signal: ac.signal });
    app._resCleanup = () => ac.abort();
  }

  /* =========================================================
     Views
  ========================================================== */
  function renderAcademicHome() {
    const app = $('#app');
    const isIt = state.lang === 'it';
    const { profile, news, publications, posts, topics, social, picks } = state.data;

    setPageMeta(null, isIt
      ? 'Dottorando in Informatica all\'Università di Pisa. Compressione lossless, algoritmi su stringhe e Large Language Models.'
      : 'PhD Student in Computer Science at the University of Pisa. Lossless compression, string algorithms and Large Language Models.');

    // — data prep —
    const sortedNews   = (news || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const latestNews   = sortedNews.slice(0, 3);
    // H8.7: first 2 publications in original JSON order (same as Research)
    const recentPubs   = (publications || []).slice(0, 2);
    const sortedPosts  = (posts || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const latestPosts  = sortedPosts.slice(0, 2); // 2 posts
    const latestAlbum  = (picks?.albums || []).slice().sort((a, b) => (b.week||'').localeCompare(a.week||''))[0] || null;
    const latestBook   = (picks?.books  || []).slice().sort((a, b) => (b.week||'').localeCompare(a.week||''))[0] || null;

    // — social buttons —
    const SOCIAL_ORDER = ['cv', 'scholar', 'semanticscholar', 'arxiv', 'orcid', 'linkedin', 'github', 'email'];
    // CV in the logo's navy; profiles in their own site's colour (rs-btn--p-*); GitHub/Email unchanged
    const SOCIAL_CLASS = { cv:' rs-btn--p-cv', scholar:' rs-btn--p-scholar', semanticscholar:' rs-btn--p-semanticscholar',
                           arxiv:' rs-btn--p-arxiv', orcid:' rs-btn--p-orcid', linkedin:' rs-btn--p-linkedin',
                           github:' rs-btn--code', email:' rs-btn--act' };
    const socialMap = {};
    (social || []).forEach(s => { socialMap[s.id] = s; });
    const socialBtns = SOCIAL_ORDER.map(id => {
      if (id === 'cv') return `<a class="rs-btn rs-btn--p-cv" href="/cv">CV</a>`;
      const s = socialMap[id];
      if (!s) return '';
      const target = s.newTab ? ' target="_blank" rel="noopener"' : '';
      return `<a class="rs-btn${SOCIAL_CLASS[id] || ''}" href="${escAttr(s.href)}"${target}>${esc(s.label)}</a>`;
    }).join('');

    // — news kind labels (H7.3: code + update added) —
    const kindLabels = {
      paper:    isIt ? 'Articolo' : 'Paper',
      talk:     isIt ? 'Talk'     : 'Talk',
      workshop: isIt ? 'Workshop' : 'Workshop',
      school:   isIt ? 'Scuola'   : 'School',
      award:    isIt ? 'Premio'   : 'Award',
      code:     isIt ? 'Codice'   : 'Code',
      update:   isIt ? 'Novità'   : 'Update',
      travel:   isIt ? 'Viaggio'  : 'Travel',
      teaching: isIt ? 'Didattica': 'Teaching',
    };

    // — cite opts (same as Research) —
    const r = state.i18n?.research || {};
    const citeBtnLbl  = r.cite?.button      || (isIt ? 'Cita' : 'Cite');
    const citeBib     = r.cite?.copyBibtex  || 'Copy BibTeX';
    const citeApa     = r.cite?.copyApa     || 'Copy APA';
    const citePlain   = r.cite?.copyPlain   || 'Copy plain text';
    const citeDl      = r.cite?.downloadBib || 'Download .bib file';
    const abstractLbl = r.abstract          || 'Abstract';
    const copiedLbl   = r.cite?.copied      || (isIt ? 'Copiato!' : 'Copied!');

    // — render rows —
    const newsHtml  = latestNews.map(item => renderNewsRow(item, { isIt, kindLabels })).join('');
    // H8.7: compact rows in home (no chips/cite/abstract)
    const pubsHtml  = recentPubs.map(p => renderPubRowCompact(p, { isIt })).join('');
    const postsHtml = latestPosts.map(post => renderPostRow(post, { lang: state.lang, tagTypes: (state.data.postTags || {}).types || {} })).join('');

    // — pick tiles —
    const pickTile = (item, kind) => {
      if (!item) return '';
      const isAlbum   = kind === 'album';
      const kindLbl   = isAlbum ? (isIt ? 'Album' : 'Album') : (isIt ? 'Libro' : 'Book');
      const [cW, cH]  = isAlbum ? [96, 96] : [64, 96];
      const titleText = pickText(item.title);
      const noteText  = pickText(item.note);
      const personName = pickText(item.artist) || pickText(item.author);
      const personUrl  = item.artistUrl || item.authorUrl;
      const personHtml = personName
        ? (personUrl
            ? `<a class="inline-link" href="${escAttr(personUrl)}" target="_blank" rel="noopener">${esc(personName)}</a>`
            : esc(personName))
        : '';
      const metaLine = [personHtml, item.year ? esc(String(item.year)) : ''].filter(Boolean).join(' · ');
      const coverHtml = item.cover
        ? `<img class="rs-pick-cover" src="${escAttr(item.cover)}" alt="${escAttr('Cover of ' + titleText)}" width="${cW}" height="${cH}" loading="lazy" decoding="async">`
        : `<div class="rs-pick-cover rs-pick-cover--placeholder" style="width:${cW}px;height:${cH}px">${esc((titleText || '?')[0])}</div>`;
      const titleHtml = item.url
        ? `<a class="rs-pick-title" href="${escAttr(item.url)}" target="_blank" rel="noopener">${esc(titleText)} <span aria-hidden="true">↗</span></a>`
        : `<span class="rs-pick-title">${esc(titleText)}</span>`;
      // H8.8: no border/padding on tile; plain-text label (not chip)
      return `<div class="rs-pick-tile">
        ${coverHtml}
        <div class="rs-pick-info">
          <span class="rs-pick-label">${esc(kindLbl)}</span>
          ${titleHtml}
          ${metaLine ? `<div class="rs-pick-meta pub-meta">${metaLine}</div>` : ''}
          ${starsHtml(item.rating, isIt)}
          ${noteText ? `<div class="rs-pick-note pub-meta">${esc(noteText)}</div>` : ''}
        </div>
      </div>`;
    };
    const pickTiles = [pickTile(latestAlbum, 'album'), pickTile(latestBook, 'book')].filter(Boolean).join('');

    // — dept link (markdown) —
    const deptHtml = renderInlineMD(profile?.department || '');

    // — build page (H8.3: statement + btns outside rs-head; H11.1: home-top grid) —
    app.innerHTML = `
      <div class="home-top page-home">
        <div class="home-id">
          <div class="rs-head">
            <img class="rs-head-photo" src="assets/img/avatar.webp"
                 alt="Angelo Nardone"
                 width="320" height="320" decoding="async">
            <div class="rs-head-text">
              <h1>${esc(profile?.name || 'Angelo Nardone')}
                <small>${esc(isIt
                  ? `Dottorando in Informatica presso ${profile?.university || 'Università di Pisa'}`
                  : `PhD Student in Computer Science at ${profile?.university || 'University of Pisa'}`)}</small>
                ${profile?.room ? `<small>${isIt ? `Stanza ${esc(profile.room)}, ` : `Room ${esc(profile.room)}, `}${deptHtml}</small>` : `<small>${deptHtml}</small>`}
              </h1>
            </div>
          </div>
          ${profile?.statement ? `<p class="rs-lede">${esc(profile.statement)}</p>` : ''}
          <div class="rs-head-btns">${socialBtns}</div>
        </div>
        ${latestNews.length ? `
        <div class="home-news">
          <div class="rs-sec-header">
            <h2>News</h2>
            <a class="rs-sec-more" href="/news">${isIt ? 'Tutte le news →' : 'All news →'}</a>
          </div>
          <div class="rs-list">${newsHtml}</div>
        </div>` : ''}
      </div>

      ${latestPosts.length ? `
      <section class="rs-sec" id="home-posts">
        <div class="rs-sec-header">
          <h2>${isIt ? 'Ultimi post' : 'Latest posts'}</h2>
          <a class="rs-sec-more" href="/posts">${isIt ? 'Tutti i post →' : 'All posts →'}</a>
        </div>
        <div class="rs-list">${postsHtml}</div>
      </section>` : ''}

      ${recentPubs.length ? `
      <section class="rs-sec" id="home-pubs">
        <div class="rs-sec-header">
          <h2>${isIt ? 'Pubblicazioni recenti' : 'Recent publications'}</h2>
          <a class="rs-sec-more" href="/research">${isIt ? 'Tutta la ricerca →' : 'All research →'}</a>
        </div>
        <div class="rs-list">${pubsHtml}</div>
      </section>` : ''}

      ${pickTiles ? `
      <section class="rs-sec" id="home-picks">
        <div class="rs-sec-header">
          <h2>${isIt ? 'Questa settimana' : 'This week'}</h2>
          <a class="rs-sec-more" href="/picks">${isIt ? 'Tutti i consigli →' : 'All picks →'}</a>
        </div>
        <div class="rs-picks-grid">${pickTiles}</div>
      </section>` : ''}
    `;

    // — event wiring —
    const ac     = new AbortController();
    const signal = ac.signal;
    const copyText = async (text, fbEl) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = Object.assign(document.createElement('textarea'), { value: text });
          Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        }
        if (fbEl) { fbEl.textContent = copiedLbl; setTimeout(() => { fbEl.textContent = ''; }, 2200); }
      } catch (_) { /* silent */ }
    };

    // abstract toggles
    app.addEventListener('click', (e) => {
      const btn = e.target.closest('.rs-btn--abstract');
      if (!btn) return;
      const li  = btn.closest('.res-pub');
      const abs = li?.querySelector('.res-pub-abstract');
      if (!abs) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      abs.hidden = open;
    }, { signal });

    // cite dropdowns
    app.addEventListener('click', (e) => {
      const citeBtnEl = e.target.closest('.rs-btn--cite');
      if (citeBtnEl) {
        const wrap = citeBtnEl.closest('.res-cite-wrap');
        const menu = wrap?.querySelector('.res-cite-menu');
        if (!menu) return;
        const isOpen = citeBtnEl.getAttribute('aria-expanded') === 'true';
        $$('.rs-btn--cite', app).forEach(b => b.setAttribute('aria-expanded', 'false'));
        $$('.res-cite-menu', app).forEach(m => { m.hidden = true; });
        if (!isOpen) { citeBtnEl.setAttribute('aria-expanded', 'true'); menu.hidden = false; menu.querySelector('.res-cite-item')?.focus(); }
        return;
      }
      const item = e.target.closest('.res-cite-item');
      if (item) {
        const wrap   = item.closest('.res-cite-wrap');
        const p      = recentPubs[Number(wrap?.dataset.idx)];
        if (!p) return;
        const fb     = wrap.closest('.res-pub')?.querySelector('.res-cite-feedback');
        const action = item.dataset.action;
        if (action === 'copy-bibtex')  copyText(buildBibtex(p), fb);
        if (action === 'copy-apa')     copyText(buildAPA(p), fb);
        if (action === 'copy-plain')   copyText(buildPlain(p), fb);
        if (action === 'download-bib') {
          const blob = new Blob([buildBibtex(p)], { type: 'text/plain' });
          const url  = URL.createObjectURL(blob);
          const a = Object.assign(document.createElement('a'), {
            href: url, download: `${(p.title||'ref').toLowerCase().replace(/[^a-z0-9]+/g,'-')}.bib`
          });
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
        wrap.querySelector('.rs-btn--cite')?.setAttribute('aria-expanded', 'false');
        wrap.querySelector('.res-cite-menu').hidden = true;
        return;
      }
    }, { signal });

    document.addEventListener('click', (e) => {
      if (!e.target.closest('.res-cite-wrap')) {
        $$('.rs-btn--cite', app).forEach(b => b.setAttribute('aria-expanded', 'false'));
        $$('.res-cite-menu', app).forEach(m => { m.hidden = true; });
      }
    }, { signal });

    app.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openWrap = app.querySelector('.rs-btn--cite[aria-expanded="true"]')?.closest('.res-cite-wrap');
        if (openWrap) {
          openWrap.querySelector('.rs-btn--cite').setAttribute('aria-expanded', 'false');
          openWrap.querySelector('.res-cite-menu').hidden = true;
          openWrap.querySelector('.rs-btn--cite')?.focus();
        }
      }
    }, { signal });

    app._resCleanup = () => { ac.abort(); app._resCleanup = null; };
  }

  function renderNews() {
    const app  = $('#app');
    const isIt = state.lang === 'it';
    setPageMeta(
      isIt ? 'News' : 'News',
      isIt ? 'Novità su articoli, talk, viaggi, didattica e tutto il resto che merita una riga.'
           : 'Updates on papers, talks, travel, teaching and everything else worth a line.'
    );

    const kindLabels = {
      paper:    isIt ? 'Articolo' : 'Paper',
      talk:     isIt ? 'Talk'     : 'Talk',
      workshop: isIt ? 'Workshop' : 'Workshop',
      school:   isIt ? 'Scuola'   : 'School',
      award:    isIt ? 'Premio'   : 'Award',
      code:     isIt ? 'Codice'   : 'Code',
      update:   isIt ? 'Novità'   : 'Update',
      travel:   isIt ? 'Viaggio'  : 'Travel',
      teaching: isIt ? 'Didattica': 'Teaching',
    };

    const allNews = (state.data.news || []).slice().sort((a, b) => (b.date||'').localeCompare(a.date||''));

    const availTags = [...new Set(allNews.map(i => i.kind || i.tag).filter(Boolean))];

    let activeTag = null;
    let query     = '';

    const matchNews = (item, q) => {
      if (!q) return true;
      const words = nrm(q).split(/\s+/).filter(Boolean);
      if (!words.length) return true;
      const d = item.date ? new Date(item.date + 'T00:00:00') : null;
      const monthName = d && !isNaN(d) ? d.toLocaleString('en-GB', { month: 'long' }) : '';
      const hay = nrm([
        item.title, item.description,
        kindLabels[item.kind || item.tag] || item.kind || item.tag || '',
        item.date?.slice(0, 4) || '', monthName,
      ].join(' '));
      return words.every(w => hay.includes(w));
    };

    const getYears = (items) => [...new Set(items.map(i => i.date?.slice(0,4)).filter(Boolean))].sort((a,b)=>b-a);

    const buildContent = () => {
      const byQ     = allNews.filter(i => matchNews(i, query));
      const filtered = activeTag ? byQ.filter(i => (i.kind || i.tag) === activeTag) : byQ;
      const years   = getYears(filtered);
      if (!years.length) {
        const clearLbl = isIt ? 'Cancella' : 'Clear';
        const msg = query
          ? `${isIt ? 'Nessun risultato per' : 'No results for'} "<em>${esc(query)}</em>". <button class="rs-link-btn" data-news-clear type="button">${esc(clearLbl)}</button>`
          : (isIt ? 'Nessun risultato.' : 'No news found.');
        return `<p class="rs-no-results">${msg}</p>`;
      }
      return years.map(yr => {
        const items = filtered.filter(i => i.date?.startsWith(yr));
        return `<div class="res-year-group" data-year="${yr}">
          <div class="rs-sec-header" style="margin-bottom:.4rem">
            <h2>${yr}</h2><span class="rs-sec-count">${items.length}</span>
          </div>
          <div class="rs-list">${items.map(item => renderNewsRow(item, { isIt, kindLabels })).join('')}</div>
        </div>`;
      }).join('');
    };

    const updateChips = () => {
      const byQ = allNews.filter(i => matchNews(i, query));
      const cntMap = {};
      byQ.forEach(i => { const k = i.kind || i.tag; if (k) cntMap[k] = (cntMap[k]||0)+1; });
      $$('[data-tag]', app).forEach(btn => {
        const t = btn.dataset.tag;
        const cnt = t ? (cntMap[t]||0) : byQ.length;
        const cntEl = btn.querySelector('.rs-tag-cnt');
        if (cntEl) cntEl.textContent = cnt;
        const active = t ? activeTag === t : !activeTag;
        btn.classList.toggle('res-tag--active', active);
        btn.setAttribute('aria-pressed', active);
      });
    };

    const applyView = () => {
      updateChips();
      const content = $('#news-content', app);
      if (content) content.innerHTML = buildContent();
    };

    const allLbl = isIt ? 'Tutti' : 'All';
    const chipHtml = availTags.length ? (() => {
      const chips = [`<button class="res-tag res-tag--active" data-tag="" aria-pressed="true">${esc(allLbl)} <span class="rs-tag-cnt">${allNews.length}</span></button>`];
      availTags.forEach(t => {
        const cnt = allNews.filter(i => (i.kind||i.tag) === t).length;
        chips.push(`<button class="res-tag" data-tag="${escAttr(t)}" aria-pressed="false">${esc(kindLabels[t]||t)} <span class="rs-tag-cnt">${cnt}</span></button>`);
      });
      return `<div class="res-filter-bar" role="group" aria-label="${isIt ? 'Filtra per tipo' : 'Filter by type'}">${chips.join('')}</div>`;
    })() : '';

    const searchPH = isIt ? 'Cerca nelle news…' : 'Search news…';

    app.innerHTML = `
      <div class="rs-head">
        <div class="rs-head-text">
          <a class="rs-back-link" href="/home">← Home</a>
          <h1>News</h1>
          <p class="rs-lede">${isIt
            ? 'Novità su articoli, talk, viaggi, didattica e tutto il resto che merita una riga.'
            : 'Updates on papers, talks, travel, teaching and everything else worth a line.'}</p>
        </div>
      </div>
      ${renderSearchBar({ inputId: 'newsQ', placeholder: searchPH, clearLabel: isIt ? 'Cancella ricerca' : 'Clear search' })}
      ${chipHtml}
      <div id="news-content">${buildContent()}</div>
    `;

    const ac     = new AbortController();
    const signal = ac.signal;

    // tag chip clicks
    app.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tag]');
      if (btn?.classList.contains('res-tag')) {
        activeTag = btn.dataset.tag || null;
        applyView();
        return;
      }
      if (e.target.closest('[data-news-clear]')) {
        query = '';
        const inp = $('#newsQ', app);
        if (inp) inp.value = '';
        const clr = $('#newsQ-clear', app);
        if (clr) clr.hidden = true;
        applyView();
      }
    }, { signal });

    // search input
    const inp = $('#newsQ', app);
    const clr = $('#newsQ-clear', app);
    if (inp) {
      inp.addEventListener('input', () => {
        query = inp.value.trim();
        if (clr) clr.hidden = !query;
        applyView();
      }, { signal });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { query = ''; inp.value = ''; if (clr) clr.hidden = true; applyView(); }
      }, { signal });
    }
    if (clr) {
      clr.addEventListener('click', () => {
        query = ''; if (inp) { inp.value = ''; inp.focus(); } clr.hidden = true; applyView();
      }, { signal });
    }

    app._resCleanup = () => { ac.abort(); app._resCleanup = null; };
  }

  function renderPicks() {
    const app  = $('#app');
    const isIt = state.lang === 'it';
    setPageMeta(
      'Weekly picks',
      isIt ? 'Ogni settimana consiglio un album e un libro, scelti secondo i miei gusti: cose che per me hanno significato qualcosa o che credo valga la pena condividere.'
           : 'Each week I recommend an album and a book, chosen to my taste: things that meant something to me, or that I think are worth sharing.'
    );

    const { picks } = state.data;
    const albums = (picks?.albums || []).slice().sort((a,b)=>(b.week||'').localeCompare(a.week||''));
    const books  = (picks?.books  || []).slice().sort((a,b)=>(b.week||'').localeCompare(a.week||''));

    const fmtWeek = (w) => {
      if (!w) return '';
      const d = new Date(w + 'T00:00:00');
      return isNaN(d.getTime()) ? w
        : fixSept(d.toLocaleDateString(isIt ? 'it-IT' : 'en-GB', { day: '2-digit', month: 'short', year: 'numeric' }));
    };

    // H8.9: proper 3-col grid: date | cover | text
    const pickRowHtml = (item, kind) => {
      const isAlbum   = kind === 'album';
      const [cW, cH]  = isAlbum ? [56, 56] : [56, 84];
      const titleText = pickText(item.title);
      const noteText  = pickText(item.note);
      const personName = pickText(item.artist) || pickText(item.author);
      const personUrl  = item.artistUrl || item.authorUrl;
      const personHtml = personName
        ? (personUrl
            ? `<a class="inline-link" href="${escAttr(personUrl)}" target="_blank" rel="noopener">${esc(personName)}</a>`
            : esc(personName))
        : '';
      const metaLine = [personHtml, item.year ? esc(String(item.year)) : ''].filter(Boolean).join(' · ');
      const coverHtml = item.cover
        ? `<img class="rs-pick-cover--sm" src="${escAttr(item.cover)}" alt="${escAttr('Cover of ' + titleText)}" width="${cW}" height="${cH}" loading="lazy" decoding="async">`
        : `<div class="rs-pick-cover--sm rs-pick-cover--placeholder" style="height:${cH}px">${esc((titleText || '?')[0])}</div>`;
      const titleHtml = item.url
        ? `<a class="rs-row-name" href="${escAttr(item.url)}" target="_blank" rel="noopener">${esc(titleText)} <span aria-hidden="true">↗</span></a>`
        : `<span class="rs-row-name">${esc(titleText)}</span>`;
      return `<div class="rs-row-item">
        <div class="rs-row rs-row--pick">
          <div class="rs-row-date">${esc(fmtWeek(item.week))}</div>
          ${coverHtml}
          <div class="rs-pick-row-text">
            ${titleHtml}
            ${metaLine ? `<div class="pub-meta">${metaLine}</div>` : ''}
            ${starsHtml(item.rating, isIt)}
            ${noteText ? `<div class="pub-meta rs-row-abstract">${esc(noteText)}</div>` : ''}
          </div>
        </div>
      </div>`;
    };

    let activeKind = null; // null=all, 'album', 'book'
    let query      = '';

    const matchPick = (item, kind, q) => {
      if (!q) return true;
      const words = nrm(q).split(/\s+/).filter(Boolean);
      if (!words.length) return true;
      const hay = nrm([
        pickText(item.title), pickText(item.artist) || pickText(item.author),
        pickText(item.note), item.year,
        kind === 'album' ? 'album' : 'book libro',
      ].join(' '));
      return words.every(w => hay.includes(w));
    };

    const legalNote = `<p class="rs-pick-legal pub-meta">${esc(isIt
      ? 'Le copertine sono mostrate a bassa risoluzione a scopo illustrativo; tutti i diritti appartengono ai rispettivi proprietari.'
      : 'Cover images are shown at low resolution for reference; all rights belong to their owners.')}</p>`;

    const noResHtml = (q) => {
      const clearLbl = isIt ? 'Cancella' : 'Clear';
      const msg = q
        ? `${isIt ? 'Nessun risultato per' : 'No results for'} "<em>${esc(q)}</em>". <button class="rs-link-btn" data-picks-clear type="button">${esc(clearLbl)}</button>`
        : (isIt ? 'Nessun risultato.' : 'No results.');
      return `<p class="rs-no-results">${msg}</p>`;
    };

    const buildPicksContent = () => {
      const fA = albums.filter(a => matchPick(a, 'album', query));
      const fB = books.filter(b => matchPick(b, 'book', query));

      const showA = activeKind !== 'book';
      const showB = activeKind !== 'album';
      const visA  = showA ? fA : [];
      const visB  = showB ? fB : [];

      // Update chip counts in-place
      $$('[data-kind]', app).forEach(btn => {
        const k   = btn.dataset.kind;
        const cnt = k === 'album' ? fA.length : k === 'book' ? fB.length : fA.length + fB.length;
        const cntEl = btn.querySelector('.rs-tag-cnt');
        if (cntEl) cntEl.textContent = cnt;
        const active = k ? activeKind === k : !activeKind;
        btn.classList.toggle('res-tag--active', active);
        btn.setAttribute('aria-pressed', active);
      });

      const albumsSec = $('#picks-albums', app);
      const booksSec  = $('#picks-books',  app);

      if (albumsSec) {
        albumsSec.hidden = !showA;
        const list = albumsSec.querySelector('.rs-list');
        if (list) list.innerHTML = visA.length ? visA.map(a => pickRowHtml(a,'album')).join('') : noResHtml(query);
        const cnt = albumsSec.querySelector('.rs-sec-count');
        if (cnt) cnt.textContent = visA.length;
      }
      if (booksSec) {
        booksSec.hidden = !showB;
        const list = booksSec.querySelector('.rs-list');
        if (list) list.innerHTML = visB.length ? visB.map(b => pickRowHtml(b,'book')).join('') : noResHtml(query);
        const cnt = booksSec.querySelector('.rs-sec-count');
        if (cnt) cnt.textContent = visB.length;
      }
    };

    const aCount = albums.length;
    const bCount = books.length;

    const albumLbl = isIt ? 'Album'  : 'Albums';
    const bookLbl  = isIt ? 'Libri'  : 'Books';
    const allLbl   = isIt ? 'Tutti'  : 'All';

    const picksChips = `<div class="res-filter-bar" role="group" aria-label="${isIt ? 'Filtra' : 'Filter'}">
      <button class="res-tag res-tag--active" data-kind="" aria-pressed="true">${esc(allLbl)} <span class="rs-tag-cnt">${aCount + bCount}</span></button>
      <button class="res-tag" data-kind="album" aria-pressed="false">${esc(albumLbl)} <span class="rs-tag-cnt">${aCount}</span></button>
      <button class="res-tag" data-kind="book"  aria-pressed="false">${esc(bookLbl)} <span class="rs-tag-cnt">${bCount}</span></button>
    </div>`;

    const searchPH = isIt ? 'Cerca album e libri…' : 'Search albums and books…';

    app.innerHTML = `
      <div class="rs-head">
        <div class="rs-head-text">
          <a class="rs-back-link" href="/home">← Home</a>
          <h1>Weekly picks</h1>
          <p class="rs-lede">${isIt
            ? 'Ogni settimana consiglio un album e un libro, scelti secondo i miei gusti: cose che per me hanno significato qualcosa o che credo valga la pena condividere.'
            : 'Each week I recommend an album and a book, chosen to my taste: things that meant something to me, or that I think are worth sharing.'}</p>
        </div>
      </div>
      ${renderSearchBar({ inputId: 'picksQ', placeholder: searchPH, clearLabel: isIt ? 'Cancella ricerca' : 'Clear search' })}
      ${picksChips}
      <section id="picks-albums" class="rs-sec">
        <div class="rs-sec-header">
          <h2>${esc(albumLbl)}</h2><span class="rs-sec-count">${aCount}</span>
        </div>
        <div class="rs-list">${aCount ? albums.map(a => pickRowHtml(a,'album')).join('') : noResHtml('')}</div>
      </section>
      <section id="picks-books" class="rs-sec">
        <div class="rs-sec-header">
          <h2>${esc(bookLbl)}</h2><span class="rs-sec-count">${bCount}</span>
        </div>
        <div class="rs-list">${bCount ? books.map(b => pickRowHtml(b,'book')).join('') : noResHtml('')}</div>
      </section>
      ${legalNote}
    `;

    const ac     = new AbortController();
    const signal = ac.signal;

    // kind chip clicks
    app.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-kind]');
      if (btn?.classList.contains('res-tag')) {
        activeKind = btn.dataset.kind || null;
        buildPicksContent();
        return;
      }
      if (e.target.closest('[data-picks-clear]')) {
        query = '';
        const inp = $('#picksQ', app);
        if (inp) inp.value = '';
        const clr = $('#picksQ-clear', app);
        if (clr) clr.hidden = true;
        buildPicksContent();
      }
    }, { signal });

    // search input
    const inp = $('#picksQ', app);
    const clr = $('#picksQ-clear', app);
    if (inp) {
      inp.addEventListener('input', () => {
        query = inp.value.trim();
        if (clr) clr.hidden = !query;
        buildPicksContent();
      }, { signal });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { query = ''; inp.value = ''; if (clr) clr.hidden = true; buildPicksContent(); }
      }, { signal });
    }
    if (clr) {
      clr.addEventListener('click', () => {
        query = ''; if (inp) { inp.value = ''; inp.focus(); } clr.hidden = true; buildPicksContent();
      }, { signal });
    }

    app._resCleanup = () => { ac.abort(); app._resCleanup = null; };
  }

  async function renderAbout() {
    const app = $('#app');
    const isIt = state.lang === 'it';

    setPageMeta(
      isIt ? 'Chi sono' : 'About me',
      isIt ? 'Informazioni su Angelo Nardone: formazione, interessi di ricerca e contatti.'
           : 'About Angelo Nardone: background, research interests and contact information.'
    );

    const pageTitle = isIt ? 'Chi sono' : 'About me';

    // markdown body
    let bodyHtml = '';
    try {
      const md = await fetch(`data/about_me.${state.lang}.md`).then(r => r.text());
      bodyHtml = (await renderMarkdown(md)).bodyHtml;
    } catch (e) {
      bodyHtml = `<p>${isIt ? 'Impossibile caricare il testo.' : 'Unable to load text.'}</p>`;
    }

    const esc     = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const escAttr = (s) => String(s || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');

    const profile = state.data.profile || {};
    const social  = state.data.social  || [];
    const edu     = (state.data.education || []).slice(0, 3);
    const topics  = state.data.topics  || [];

    // email
    const emailEntry = social.find(s => s.id === 'email');
    const email = emailEntry ? (emailEntry.href || '').replace('mailto:', '') : '';

    // department markdown link → HTML
    const deptHtml = renderInlineMD(profile.department || '');

    // profile buttons: 5 specific entries in fixed order
    const PROFILE_ORDER     = ['orcid', 'scholar', 'semanticscholar', 'dblp', 'arxiv', 'github', 'linkedin'];
    const PROFILE_BTN_CLASS = {
      orcid: 'rs-btn--p-orcid', scholar: 'rs-btn--p-scholar', semanticscholar: 'rs-btn--p-semanticscholar',
      dblp: 'rs-btn--p-dblp', arxiv: 'rs-btn--p-arxiv', github: 'rs-btn--code', linkedin: 'rs-btn--p-linkedin',
    };
    const profileBtns = PROFILE_ORDER.map(id => {
      const item = social.find(s => s.id === id);
      if (!item || !item.href) return '';
      return `<a class="rs-btn rs-btn--sm ${PROFILE_BTN_CLASS[id]}" href="${escAttr(item.href)}" target="_blank" rel="noopener">${esc(item.label)}</a>`;
    }).filter(Boolean).join('');

    // research interest chips (display only, no link)
    const TOPIC_KEYS = ['Lossless compression', 'Algorithms', 'Data structures', 'Information retrieval'];
    const topicChips = TOPIC_KEYS.map(key => {
      const t = topics.find(x => x.key === key);
      return `<span class="rs-chip">${esc(t ? t.label : key)}</span>`;
    }).join('');

    // education rows for "In breve / At a glance"
    const extractEduAbbr = (type) => { const m = type.match(/\(([^)]+)\)/); return m ? m[1] : type; };
    const buildEduTitle  = (type, title) => {
      const m = type.match(/^Laurea\s+(\S+)/i);
      if (m) return `Laurea ${m[1].toLowerCase()} in ${title}`;
      return title;
    };
    const eduTagClass = (abbr) => {
      if (abbr === 'Ph.D.') return 'rs-cv-type-phd';
      if (/^LM/i.test(abbr)) return 'rs-cv-type-msc';
      if (/^L-/i.test(abbr)) return 'rs-cv-type-bsc';
      return '';
    };
    const fmtEduPeriod = (from, to) => {
      const toStr = (!to || to === 'Present') ? (isIt ? 'oggi' : 'present') : to;
      return `${from} – ${toStr}`;
    };
    // H38.4: short titles (never from data to avoid "– Curriculum Artificial Intelligence")
    const shortEduTitle = (abbr, type, title) => {
      if (isIt) {
        if (abbr === 'Ph.D.') return 'Dottorato in Informatica';
        if (/^LM/i.test(abbr)) return 'Laurea magistrale in Informatica';
        if (/^L-/i.test(abbr)) return 'Laurea triennale in Matematica';
      } else {
        if (abbr === 'Ph.D.') return 'Ph.D. in Computer Science';
        if (/^LM/i.test(abbr)) return "Master's Degree in Computer Science";
        if (/^L-/i.test(abbr)) return "Bachelor's Degree in Mathematics";
      }
      return buildEduTitle(type || '', title || '');
    };
    const eduRowsHtml = edu.map(e => {
      const abbr      = extractEduAbbr(e.type || '');
      const tagCls    = eduTagClass(abbr);
      const tagHtml   = tagCls ? `<span class="rs-news-kind ${tagCls}">${esc(abbr)}</span>` : '';
      const dispTitle = shortEduTitle(abbr, e.type, e.title);
      return `
        <div class="rs-row-item">
          <div class="rs-row rs-row--cv rs-row--no-hover">
            <div class="rs-row-date">${esc(fmtEduPeriod(e.from, e.to))}</div>
            <div class="rs-row-main">
              <div class="rs-row-title">
                <span class="rs-row-name">${esc(dispTitle)}</span>
                ${tagHtml}
              </div>
            </div>
            <div></div>
          </div>
        </div>`;
    }).join('');

    // labels
    const lblPresentation = isIt ? 'Presentazione'        : 'Introduction';
    const lblResearch     = isIt ? 'Interessi di ricerca' : 'Research interests';
    const lblGlance       = isIt ? 'In breve'             : 'At a glance';
    const lblResearchLink = isIt
      ? 'Pubblicazioni, talk e software nella pagina Ricerca →'
      : 'Publications, talks and software on the Research page →';
    const lblCvLink   = isIt ? 'Percorso completo nel CV →' : 'Full path in the CV →';
    const lblOffice   = isIt ? 'Ufficio'   : 'Office';
    const lblEmail    = isIt ? 'Email'     : 'Email';
    const lblProfiles = isIt ? 'Profili'   : 'Profiles';
    const lblCopy     = isIt ? 'Copia'     : 'Copy';
    const lblWrite    = isIt ? 'Scrivi'    : 'Write';
    const lblRole     = isIt ? 'Dottorando in Informatica' : 'PhD student in Computer Science';
    const roomLabel   = isIt ? 'Stanza' : 'Room';

    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, state.i18n?.aboutPage?.intro || '')}
      <div class="about-layout">
        <aside class="about-card">
          <img src="assets/img/personal.webp" alt="${escAttr(profile.name || 'Angelo Nardone')}" class="about-card-photo" width="460" height="688" decoding="async">
          <div class="about-card-name">
            <div class="about-card-fullname">${esc(profile.name || '')}</div>
            <div class="about-card-role">${esc(lblRole)}<br>${esc(profile.university || '')}</div>
          </div>
          <div class="about-card-blocks">
            <div class="about-block">
              <div class="about-block-label">${esc(lblOffice)}</div>
              <div class="about-block-dept">${deptHtml}</div>
              <div class="about-block-room">${esc(roomLabel)} ${esc(profile.room || '')}</div>
            </div>
            <div class="about-block">
              <div class="about-block-label">${esc(lblEmail)}</div>
              <div class="about-email-addr">${esc(email)}</div>
              <div class="about-email-btns">
                <button class="rs-btn rs-btn--act rs-btn--sm about-copy-btn" data-email="${escAttr(email)}" aria-live="polite">${esc(lblCopy)}</button>
                <a class="rs-btn rs-btn--act rs-btn--sm" href="mailto:${escAttr(email)}">${esc(lblWrite)}</a>
              </div>
            </div>
            <div class="about-block">
              <div class="about-block-label">${esc(lblProfiles)}</div>
              <div class="about-profiles">${profileBtns}</div>
            </div>
          </div>
        </aside>
        <div class="about-main">
          <section class="rs-sec">
            <div class="rs-sec-header"><h2>${esc(lblPresentation)}</h2></div>
            <div class="about-prose">${bodyHtml}</div>
          </section>
          <section class="rs-sec">
            <div class="rs-sec-header"><h2>${esc(lblResearch)}</h2></div>
            <div class="about-topics">${topicChips}</div>
            <p class="about-link-line"><a href="/research" class="about-link-red">${esc(lblResearchLink)}</a></p>
          </section>
          <section class="rs-sec">
            <div class="rs-sec-header"><h2>${esc(lblGlance)}</h2></div>
            <div class="rs-list about-glance">${eduRowsHtml}</div>
            <p class="about-link-line"><a href="/cv" class="about-link-red">${esc(lblCvLink)}</a></p>
          </section>
        </div>
      </div>`;

    // copy email to clipboard
    const copyBtn = app.querySelector('.about-copy-btn');
    if (copyBtn) {
      const copiedLabel   = isIt ? 'Copiato' : 'Copied';
      const originalLabel = copyBtn.textContent;
      copyBtn.addEventListener('click', () => {
        const emailAddr = copyBtn.dataset.email;
        const done = () => {
          copyBtn.textContent = copiedLabel;
          setTimeout(() => { copyBtn.textContent = originalLabel; }, 1500);
        };
        if (navigator.clipboard?.writeText) {
          navigator.clipboard.writeText(emailAddr).then(done).catch(() => {
            const inp = document.createElement('input');
            inp.value = emailAddr; document.body.appendChild(inp); inp.select();
            document.execCommand('copy'); document.body.removeChild(inp); done();
          });
        } else {
          const inp = document.createElement('input');
          inp.value = emailAddr; document.body.appendChild(inp); inp.select();
          document.execCommand('copy'); document.body.removeChild(inp); done();
        }
      });
    }

    // SPA routing for internal links in prose (e.g., /picks)
    const prose = app.querySelector('.about-prose');
    if (prose) {
      prose.addEventListener('click', (e) => {
        const a = e.target.closest('a[href]');
        if (!a) return;
        const href = a.getAttribute('href');
        if (href && href.startsWith('/') && !href.startsWith('//')) {
          e.preventDefault();
          navigate(href);
        }
      });
    }
  }

  function formatPostDate(iso) {
    // ISO YYYY-MM-DD -> locale
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d.getTime()) ? iso : fixSept(d.toLocaleDateString(state.lang === 'it' ? 'it-IT' : 'en-GB', {
      year: 'numeric', month: 'short', day: '2-digit'
    }));
  }

  function collectAllTags(posts) {
    const set = new Set();
    (posts || []).forEach(p => (p.tags || []).forEach(t => set.add(String(t))));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function renderPosts() {
    const app  = $('#app');
    const isIt = state.lang === 'it';
    setPageMeta(
      isIt ? 'Post' : 'Posts',
      isIt
        ? 'Note tecniche, resoconti di conferenze e articoli di divulgazione sulla compressione dati e gli algoritmi.'
        : 'Technical notes, conference reports and explainers on data compression and algorithms.'
    );

    const pageTitle  = state.i18n?.postsPage?.title || (isIt ? 'Post' : 'Posts');
    const intro      = state.i18n?.postsPage?.intro || '';
    const allLbl     = state.i18n?.postsPage?.allTags || (isIt ? 'Tutti' : 'All');
    const emptyLabel = state.i18n?.postsPage?.noItems || (isIt ? 'Nessun post trovato.' : 'No posts found.');
    const searchPH   = isIt ? 'Cerca nei post…' : 'Search posts…';
    const clearLbl   = isIt ? 'Cancella ricerca' : 'Clear search';

    const posts    = (state.data.posts || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const tagTypes = (state.data.postTags || {}).types || {};
    const allTags  = collectAllTags(posts);

    const tagCnt    = (t) => posts.filter(p => (p.tags || []).includes(t)).length;
    const tagCounts  = Object.fromEntries(allTags.map(t => [t, tagCnt(t)]));
    const sortedTags = [...allTags].sort((a, b) => (tagCounts[b] || 0) - (tagCounts[a] || 0));
    const shownTags  = sortedTags.slice(0, 5);
    const hiddenTags = sortedTags.slice(5);
    const moreTagsLbl  = (n) => isIt ? `Altri tag (${n})` : `More tags (${n})`;
    const fewerTagsLbl = () => isIt ? 'Meno tag' : 'Fewer tags';

    const chipHtml = `<div class="res-filter-bar" role="group" aria-label="${isIt ? 'Filtra per tag' : 'Filter by tag'}">
      <div class="res-tags-row" id="postsFilterRow">
        <button class="res-tag res-tag--active" data-tag="" aria-pressed="true">${esc(allLbl)} <span class="rs-tag-cnt">${posts.length}</span></button>
        ${shownTags.map(t => `<button class="res-tag" data-tag="${escAttr(t)}" aria-pressed="false">${esc(t)} <span class="rs-tag-cnt">${tagCounts[t]}</span></button>`).join('')}
        ${hiddenTags.length ? `<button class="res-tag" id="postsMoreTags" aria-expanded="false" data-tag-more="1">${esc(moreTagsLbl(hiddenTags.length))}</button>` : ''}
        ${hiddenTags.map(t => `<button class="res-tag" data-tag="${escAttr(t)}" aria-pressed="false" hidden>${esc(t)} <span class="rs-tag-cnt">${tagCounts[t]}</span></button>`).join('')}
      </div>
    </div>`;

    let activeTag = null;
    let query     = '';

    const matchPost = (p, q) => {
      if (!q) return true;
      const words = nrm(q).split(/\s+/).filter(Boolean);
      if (!words.length) return true;
      const hay = nrm([p.title, p.abstract, ...(p.tags || [])].join(' '));
      return words.every(w => hay.includes(w));
    };

    const getYears = (items) => [...new Set(items.map(i => i.date?.slice(0,4)).filter(Boolean))].sort((a,b) => b-a);

    const buildContent = () => {
      const byQ      = posts.filter(p => matchPost(p, query));
      const filtered = activeTag ? byQ.filter(p => (p.tags||[]).includes(activeTag)) : byQ;
      if (!filtered.length) {
        const hasFilter = activeTag || query;
        const clearBtn  = hasFilter ? ` <button class="rs-link-btn" data-posts-clear type="button">${isIt ? 'Cancella' : 'Clear'}</button>` : '';
        return `<p class="rs-no-results">${esc(emptyLabel)}${clearBtn}</p>`;
      }
      const years = getYears(filtered);
      return years.map(yr => {
        const items = filtered.filter(p => p.date?.startsWith(yr));
        return `<div class="res-year-group" data-year="${yr}">
          <div class="rs-sec-header" style="margin-bottom:.4rem">
            <h2>${yr}</h2><span class="rs-sec-count">${items.length}</span>
          </div>
          <div class="rs-list">${items.map(p => renderPostRow(p, { lang: state.lang, tagTypes })).join('')}</div>
        </div>`;
      }).join('');
    };

    const updateChips = () => {
      const byQ = posts.filter(p => matchPost(p, query));
      const cntMap = {};
      allTags.forEach(t => { cntMap[t] = byQ.filter(p => (p.tags||[]).includes(t)).length; });
      $$('[data-tag]', app).forEach(btn => {
        const t   = btn.dataset.tag;
        const cnt = t ? (cntMap[t] || 0) : byQ.length;
        const cntEl = btn.querySelector('.rs-tag-cnt');
        if (cntEl) cntEl.textContent = cnt;
        const active = t ? activeTag === t : !activeTag;
        btn.classList.toggle('res-tag--active', active);
        btn.setAttribute('aria-pressed', active);
      });
    };

    const applyView = () => {
      updateChips();
      const content = $('#posts-content', app);
      if (content) content.innerHTML = buildContent();
    };

    app.innerHTML = `
      <div class="rs-head">
        <div class="rs-head-text">
          <h1>${esc(pageTitle)}</h1>
          ${intro ? `<p class="rs-lede">${esc(intro)}</p>` : ''}
        </div>
      </div>
      ${renderSearchBar({ inputId: 'postsQ', placeholder: searchPH, clearLabel: clearLbl })}
      ${chipHtml}
      <div id="posts-content">${buildContent()}</div>
    `;

    const ac     = new AbortController();
    const signal = ac.signal;

    app.addEventListener('click', e => {
      const moreBtn = e.target.closest('[data-tag-more]');
      if (moreBtn) {
        const expanded = moreBtn.getAttribute('aria-expanded') === 'true';
        moreBtn.setAttribute('aria-expanded', String(!expanded));
        moreBtn.textContent = expanded ? moreTagsLbl(hiddenTags.length) : fewerTagsLbl();
        $$('[data-tag]:not([data-tag=""])', app).forEach(b => {
          if (hiddenTags.includes(b.dataset.tag)) b.hidden = expanded;
        });
        return;
      }
      const btn = e.target.closest('[data-tag]');
      if (btn?.classList.contains('res-tag')) {
        activeTag = btn.dataset.tag || null;
        applyView();
        return;
      }
      if (e.target.closest('[data-posts-clear]')) {
        query = ''; activeTag = null;
        const inp = $('#postsQ', app);
        if (inp) inp.value = '';
        const clr = $('#postsQ-clear', app);
        if (clr) clr.hidden = true;
        applyView();
      }
    }, { signal });

    const inp = $('#postsQ', app);
    const clr = $('#postsQ-clear', app);
    if (inp) {
      inp.addEventListener('input', () => {
        query = inp.value.trim();
        if (clr) clr.hidden = !query;
        applyView();
      }, { signal });
      inp.addEventListener('keydown', e => {
        if (e.key === 'Escape') { query = ''; inp.value = ''; if (clr) clr.hidden = true; applyView(); }
      }, { signal });
    }
    if (clr) {
      clr.addEventListener('click', () => {
        query = ''; if (inp) { inp.value = ''; inp.focus(); } clr.hidden = true; applyView();
      }, { signal });
    }

    app._resCleanup = () => { ac.abort(); app._resCleanup = null; };
  }

  async function renderPostDetail(postId) {
    const app  = $('#app');
    const isIt = state.lang === 'it';

    const posts = state.data.posts || [];
    const p = posts.find(x => String(x.id) === String(postId));

    if (!p) { renderNotFound(); return; }

    setPageMeta(p.title, p.abstract || '');
    setArticleJsonLd(p);

    const dateStr = formatPostDate(p.date);
    const tags = Array.isArray(p.tags) ? p.tags : [];

    let bodyHtml = '';
    let mdText = '';
    let refsHtml = '';

    const mdPath = p.contentPath || p.content;

    if (mdPath && /\.md$/i.test(mdPath)) {
      mdText = await fetch(mdPath).then(r => r.text());
      ({ bodyHtml, refsHtml } = await renderMarkdown(mdText));

    } else {
      const paragraphs = splitParagraphs(String(p.content || ''));
      bodyHtml = paragraphs.map((pp) => `<p>${renderParagraphHTML(pp)}</p>`).join('');
    }

    const isMarkdown = !!(mdPath && /\.md$/i.test(mdPath));
    const showTOC = !!p.showToc;
    const isPrintable = !!p.printable;

    // Minuti di lettura (stessa logica della lista, nessun fetch aggiuntivo)
    const words = mdText.trim().split(/\s+/).filter(Boolean).length;
    const readMins = mdText ? Math.max(1, Math.round(words / 200)) + 1 : 1;
    const minReadLabel = isIt ? 'min di lettura' : 'min read';

    const authorName = (state.data.profile || {}).name || '';
    const printLabel = isIt ? 'Stampa / PDF' : 'Print / PDF';
    const keywordsLabel = isIt ? 'Parole chiave' : 'Keywords';

    // Related posts
    const relatedIds = Array.isArray(p.related) ? p.related : [];
    const relatedPosts = relatedIds.map(id => posts.find(x => String(x.id) === String(id))).filter(Boolean);
    const seeAlsoLabel = isIt ? 'Vedi anche' : 'See also';
    const relatedHTML = relatedPosts.length ? `
      <div class="post-related">
        <div class="post-related-label">${seeAlsoLabel}</div>
        <div class="post-related-list">
          ${relatedPosts.map(rp => {
            const rDate = formatPostDate(rp.date);
            return `
              <a class="post-related-item" href="/posts/${encodeURIComponent(rp.id)}">
                <div class="post-related-content">
                  <div class="post-related-title">${rp.title || ''}</div>
                  ${rp.abstract ? `<div class="post-related-abstract">${rp.abstract}</div>` : ''}
                  ${rDate ? `<div class="post-related-meta">${rDate}</div>` : ''}
                </div>
              </a>
            `;
          }).join('<div class="post-related-sep"></div>')}
        </div>
      </div>
    ` : '';

    // Share + cite (19/12/2026): "Copy link" button and optional "Cite this post" box.
    // p.cite = { publication: "<id in publications>" }  or
    // p.cite = { repo: { title, authors, year, url, version? } }
    const shareLbl  = isIt ? 'Copia link' : 'Copy link';
    const copiedLbl = isIt ? 'Copiato!' : 'Copied!';
    const copyLbl   = isIt ? 'Copia' : 'Copy';
    let citeHTML = '';
    if (p.cite) {
      let intro = '', apa = '', bib = '';
      if (p.cite.publication) {
        const pub = (state.data.publications || []).find(x => x.id === p.cite.publication);
        if (pub) {
          const link = `<a class="inline-link" href="/research/${encodeURIComponent(pub.id)}">${esc(pub.title || '')}</a>`;
          intro = isIt
            ? `Questo post riprende una sezione dell'articolo ${link}. Per citarlo, cita l'articolo:`
            : `This post is based on a section of the paper ${link}. To cite it, please cite the paper:`;
          apa = buildAPA(pub);
          bib = buildBibtex(pub);
        }
      } else if (p.cite.repo && p.cite.repo.url) {
        const r = p.cite.repo;
        const link = `<a class="inline-link" href="${escAttr(r.url)}" target="_blank" rel="noopener">${esc(r.title || r.url)}</a>`;
        intro = isIt
          ? `Questo post presenta il software ${link}. Per citarlo, cita il software:`
          : `This post presents the software ${link}. To cite it, please cite the software:`;
        const key = `${String(r.authors || 'software').split(',')[0].trim().split(' ').pop().toLowerCase()}${r.year || ''}`;
        apa = `${r.authors || ''} (${r.year || ''}). ${r.title || ''}${r.version ? ` (Version ${r.version})` : ''} [Computer software]. ${r.url}`.trim();
        const fields = [`  title={${r.title || ''}}`, `  author={${r.authors || ''}}`, `  year={${r.year || ''}}`, `  url={${r.url}}`];
        if (r.version) fields.push(`  version={${r.version}}`);
        bib = r.bibtex || `@software{${key},\n${fields.join(',\n')}\n}`;
      }
      if (apa) {
        citeHTML = `
        <section class="rs-sec post-cite">
          <div class="rs-sec-header"><h2>${isIt ? 'Cita' : 'Cite'}</h2></div>
          <p class="post-cite-intro">${intro}</p>
          <div class="rs-pub-detail-cite">
            <div class="rs-pub-cite-block">
              <div class="rs-pub-cite-header">
                <div class="rs-pub-cite-label">APA</div>
                <button class="rs-btn rs-btn--sm rs-btn--act rs-pub-cite-copy" data-copy-id="pc-apa" type="button">${copyLbl}</button>
              </div>
              <div class="rs-pub-cite-text" id="pc-apa">${esc(apa)}</div>
            </div>
            <div class="rs-pub-cite-block">
              <div class="rs-pub-cite-header">
                <div class="rs-pub-cite-label">BibTeX</div>
                <button class="rs-btn rs-btn--sm rs-btn--act rs-pub-cite-copy" data-copy-id="pc-bibtex" type="button">${copyLbl}</button>
              </div>
              <pre class="rs-pub-cite-pre" id="pc-bibtex">${esc(bib)}</pre>
            </div>
          </div>
        </section>`;
      }
    }

    const backLbl = isIt ? '← Post' : '← Posts';

    app.innerHTML = `
    <section class="section post-shell">
      ${showTOC ? `<aside class="post-toc" aria-hidden="false"></aside>` : ``}

      <div class="post-page">
        <a class="rs-back-link" href="/posts">${backLbl}</a>

        <div class="post-page-header">
          ${p.title ? `<h1 class="post-page-title">${p.title}</h1>` : ''}
          ${p.abstract ? `<p class="rs-lede post-page-abstract">${esc(p.abstract)}</p>` : ''}

          <div class="post-page-meta">
            ${dateStr ? `
              <span class="post-page-meta-item">
                <svg class="post-page-meta-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="1" y="3" width="14" height="12" rx="2" stroke="currentColor" stroke-width="1.4"/>
                  <line x1="1" y1="7" x2="15" y2="7" stroke="currentColor" stroke-width="1.4"/>
                  <line x1="5" y1="1" x2="5" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                  <line x1="11" y1="1" x2="11" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                </svg>
                ${dateStr}
              </span>
            ` : ''}
            <span class="post-page-meta-item">
              <svg class="post-page-meta-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4"/>
                <line x1="8" y1="5" x2="8" y2="8.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                <line x1="8" y1="8.5" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
              </svg>
              ${readMins} ${minReadLabel}
            </span>
          </div>

          ${tags.length ? `
            <div class="post-page-tags">
              ${renderPostTags(p, (state.data.postTags || {}).types)}
            </div>
          ` : ''}
        </div>

        <hr class="post-page-divider" />

        ${(!isMarkdown && p.image) ? `
          <figure class="post-page-figure">
            <img class="post-page-img" src="${p.image}" alt="${p.title || ''}"${(p.imageWidth && p.imageHeight) ? ` width="${p.imageWidth}" height="${p.imageHeight}"` : ''} decoding="async">
          </figure>
        ` : ''}

        <div class="post-page-body markdown-body">
          ${bodyHtml}
        </div>

        ${refsHtml}

        ${citeHTML}

        ${relatedHTML}

        <div class="post-page-footer">
          <a href="/posts" class="rs-back-link">${backLbl}</a>
          <div class="post-page-actions">
          <button class="post-print-btn" id="postShareBtn" type="button">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" width="15" height="15">
              <path d="M6.5 9.5l3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
              <path d="M7.5 4.5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1M8.5 11.5l-1 1A2.5 2.5 0 0 1 4 9l1-1" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
            </svg>
            <span class="post-share-label">${shareLbl}</span>
          </button>
          ${isPrintable ? `
          <button class="post-print-btn" id="postPrintBtn" aria-label="${printLabel}">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" width="15" height="15">
              <rect x="3" y="1" width="10" height="6" rx="1" stroke="currentColor" stroke-width="1.4"/>
              <rect x="3" y="9" width="10" height="6" rx="1" stroke="currentColor" stroke-width="1.4"/>
              <path d="M3 7h10M1 5h14v6a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V5z" stroke="currentColor" stroke-width="1.4"/>
              <circle cx="12" cy="8" r=".8" fill="currentColor"/>
            </svg>
            ${printLabel}
          </button>
          ` : ''}
          </div>
        </div>
      </div>
    </section>
    `;
    renderMath($('.post-page-body', app));
    const bodyEl = $('.post-page-body', app);
    requestAnimationFrame(() => fitKatexDisplays(bodyEl));
    let _fitTimer = null;
    const _onResize = () => { clearTimeout(_fitTimer); _fitTimer = setTimeout(() => fitKatexDisplays(bodyEl), 120); };
    window.addEventListener('resize', _onResize);
    app._resCleanup = () => { window.removeEventListener('resize', _onResize); clearTimeout(_fitTimer); app._resCleanup = null; };
    if (showTOC) {
      setupPostTOC(app);
    }
    setupCopyLinks(bodyEl, isIt);
    const _copy = async (text) => {
      try {
        if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return; }
      } catch (_) { /* fall back below */ }
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
      document.body.appendChild(ta); ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      if (!ok) throw new Error('copy failed');
    };
    const _flash = (el, txt) => { const orig = el.textContent; el.textContent = txt; setTimeout(() => { el.textContent = orig; }, 1800); };
    const _shareBtn = app.querySelector('#postShareBtn');
    _shareBtn?.addEventListener('click', async () => {
      const url = location.origin + '/posts/' + encodeURIComponent(p.id) + '/';
      try { await _copy(url); _flash(_shareBtn.querySelector('.post-share-label'), copiedLbl); } catch (_) {}
    });
    app.querySelectorAll('.post-cite [data-copy-id]').forEach(btn => btn.addEventListener('click', async () => {
      const el = document.getElementById(btn.dataset.copyId);
      if (!el) return;
      try { await _copy(el.textContent); _flash(btn, copiedLbl); } catch (_) {}
    }));
    if (isPrintable) {
      const printBtn = app.querySelector('#postPrintBtn');
      if (printBtn) {
        printBtn.addEventListener('click', () => {
          openPrintWindow({ p, dateStr, readMins, minReadLabel, authorName, keywordsLabel, tags, app });
        });
      }
    }
  }

  function openPrintWindow({ p, dateStr, readMins, minReadLabel, authorName, keywordsLabel, tags, app }) {
    const bodyEl = app.querySelector('.post-page-body');
    const refsEl = app.querySelector('.post-references');
    if (!bodyEl) return;

    const bodyHtml = bodyEl.innerHTML;
    const refsHtml = refsEl ? refsEl.outerHTML : '';

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) { alert('Popup bloccato. Abilita i popup per questa pagina e riprova.'); return; }

    const noticeText = document.documentElement.lang === 'it'
      ? '⚠️ Nel dialogo di stampa, vai su <b>Altre impostazioni</b> e disattiva <b>Intestazioni e piè di pagina</b>. Il numero di pagina è già incluso nel foglio.'
      : '⚠️ In the print dialog, open <b>More settings</b> and uncheck <b>Headers and footers</b>. Page numbers are already included in the sheet.';
    const printNowText = document.documentElement.lang === 'it' ? 'Stampa' : 'Print';

    win.document.write(`<!DOCTYPE html>
<html lang="${document.documentElement.lang || 'en'}">
<head>
<meta charset="utf-8">
<title>${p.title || ''}</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=STIX+Two+Text:ital,wght@0,400;0,600;0,700;1,400;1,600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.10/dist/katex.min.css">
<style>
*, *::before, *::after { box-sizing: border-box; }

@page {
  margin: 2cm 2.5cm;
  size: A4;
  @top-left    { content: ''; }
  @top-center  { content: ''; }
  @top-right   { content: ''; }
  @bottom-left { content: ''; }
  @bottom-right{ content: ''; }
  @bottom-center {
    content: counter(page);
    font-family: 'STIX Two Text', Georgia, serif;
    font-size: 9pt;
    color: #666;
  }
}

html, body {
  font-family: 'STIX Two Text', Georgia, serif;
  font-size: 10pt;
  line-height: 1.35;
  color: #000;
  background: #fff;
  margin: 0;
  padding: 0;
  text-rendering: optimizeLegibility;
  font-feature-settings: 'liga' 1, 'kern' 1;
}

/* ── Screen-only notice ── */
@media screen {
  .notice {
    font-family: system-ui, sans-serif;
    font-size: 13px;
    background: #fff8e1;
    border: 1px solid #f0c040;
    border-radius: 6px;
    padding: .7rem 1rem;
    margin: 1.2rem 2rem .5rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
  }
  .notice-print-btn {
    font-family: system-ui, sans-serif;
    font-size: 13px;
    padding: .35rem .9rem;
    border: 1px solid #aaa;
    border-radius: 5px;
    background: #fff;
    cursor: pointer;
    white-space: nowrap;
  }
  .notice-print-btn:hover { background: #f5f5f5; }
  .content { padding: 1.5rem 2rem 2rem; }
}
@media print {
  .notice { display: none; }
  .content { padding: 0; }
}

/* ── Paper header ── */
.ph { text-align: center; margin-bottom: 2rem; }
.ph-title { font-size: 17pt; font-weight: 700; line-height: 1.25; margin: 0 0 .4rem; }
.ph-author { font-size: 11pt; margin: 0 0 .15rem; }
.ph-meta { font-size: 9.5pt; color: #444; margin: 0 0 .15rem; }
.ph-keywords { font-size: 9pt; color: #444; margin: 0 0 .6rem; font-style: italic; }
.ph-rule { border: none; border-top: 1px solid #bbb; width: 50%; margin: 0 auto; display: block; }

/* ── Body ── */
.body { font-size: 10pt; line-height: 1.35; text-align: justify; }

p { margin: 0 0 .6em; orphans: 3; widows: 3; }

h2 { font-size: 13pt; font-weight: 700; margin: 1.6em 0 .35em; page-break-after: avoid; }
h3 { font-size: 11pt; font-weight: 700; margin: 1.2em 0 .3em; page-break-after: avoid; }
h4 { font-size: 10pt; font-weight: 700; margin: 1em 0 .25em; page-break-after: avoid; }

/* ── Horizontal rules: hidden ── */
hr { display: none; }
.ph-rule { display: block; }

/* ── Links ── */
a { color: #000; text-decoration: none; }
a[href]::after { content: ' (' attr(href) ')'; font-size: 7.5pt; color: #555; word-break: break-all; }
.cite-inline::after,
.inline-link.cite-inline::after { content: none !important; }
.inline-link { text-decoration: underline; }

/* ── Theorem blocks ── */
.theorem-block { margin: .9em 0; }
.theorem-label { font-style: normal; font-weight: 700; font-size: 10pt; }
.theorem-block--theorem .theorem-label { color: #7a1a10; }
.theorem-block--definition .theorem-label { color: #0d3a5e; }
.theorem-block--example .theorem-label { color: #5a3a10; }
.theorem-block--remark .theorem-label { color: #3a1a6e; }
.theorem-block--theorem p, .theorem-block--theorem li,
.theorem-block--definition p, .theorem-block--definition li { font-style: italic; }
.theorem-block--theorem code, .theorem-block--theorem .katex,
.theorem-block--definition code, .theorem-block--definition .katex { font-style: normal; }
.theorem-qed { float: right; }

/* ── Blockquote ── */
blockquote { border-left: 2px solid #999; margin: .9em 1.5em; padding: 0 0 0 .9em; color: #222; font-style: italic; }
blockquote p { margin: 0; }
blockquote p + p { font-style: normal; font-size: 9pt; text-align: right; margin-top: .3em; }

/* ── Code blocks ── */
.code-block {
  background: #f5f5f5 !important;
  border: 1px solid #ccc;
  border-radius: 3px;
  padding: .45em .7em;
  margin: .7em 0;
  page-break-inside: avoid;
  overflow: hidden;
}
.code-block-copy, .code-block-lang-badge { display: none !important; }
.code-block pre { margin: 0; white-space: pre-wrap; word-break: break-word; }
.code-block pre, .code-block code, .code-block span {
  font-family: 'Courier New', monospace !important;
  font-size: 8pt !important;
  background: transparent !important;
  color: #000 !important;
}

/* ── Tables ── */
table { border-collapse: collapse; width: 100%; margin: .8em 0; font-size: 9.5pt; page-break-inside: avoid; }
th, td { border: 1px solid #bbb; padding: .3em .6em; text-align: left; }
th { font-weight: 700; background: #f0f0f0; }
tr:nth-child(even) td { background: #fafafa; }

/* ── Math ── */
.math-display { text-align: center; margin: .9em 0; }
.katex-display { margin: 0 !important; }
.katex, .katex * { color: #000 !important; }

/* ── Lists ── */
ul, ol { margin: 0 0 .6em; padding-left: 1.6em; }
li { margin-bottom: .15em; }

/* ── References ── */
.post-references { margin-top: 1.8em; border-top: 1px solid #bbb; padding-top: .9em; }
.post-references-label { font-size: 12pt; font-weight: 700; margin-bottom: .4em; display: block; }
.post-ref-item { font-size: 9pt; margin-bottom: .3em; }

/* ── Figures ── */
.post-html-figure { margin: 1em 0; text-align: center; page-break-inside: avoid; }
.post-html-figure__img { max-width: 100%; height: auto; display: block; margin: 0 auto; }
.post-html-figure__svg { width: 100%; height: auto; display: block; filter: none; }
.post-html-figure__bg { fill: transparent; }
.post-html-figure__frame { display: none !important; }
.post-html-figure:has(.post-html-figure__frame)::before {
  content: '[Figura interattiva — disponibile nella versione online]';
  display: block;
  font-style: italic;
  font-size: 9pt;
  color: #666;
  border: 1px dashed #ccc;
  padding: .35em .6em;
  border-radius: 3px;
  margin-bottom: .3em;
}
.post-html-figure__caption { font-size: 9pt; color: #444; margin-top: .4em; line-height: 1.4; }
</style>
</head>
<body>
<div class="notice">
  <span>${noticeText}</span>
  <button class="notice-print-btn" onclick="window.print()">${printNowText}</button>
</div>
<div class="content">
  <div class="ph">
    <p class="ph-title">${p.title || ''}</p>
    ${authorName ? `<p class="ph-author">${authorName}</p>` : ''}
    <p class="ph-meta">${[dateStr, readMins + ' ' + minReadLabel].filter(Boolean).join(' &middot; ')}</p>
    ${tags.length ? `<p class="ph-keywords">${keywordsLabel}: ${tags.join(', ')}</p>` : ''}
    <hr class="ph-rule">
  </div>
  <div class="body">${bodyHtml}</div>
  ${refsHtml}
</div>
</body>
</html>`);
    win.document.close();
  }

  // --- BM25 search engine for research page ---
  function buildResearchIndex(docs) {
    const STOP = new Set('a an the is it in on at to of for and or not with as by be was are were has have had this that these those from its their they which who what how can use using based via into than more over under il la lo i gli le un uno una di da su per tra fra e o ma non che con al del della degli delle dei nel nella nei nelle agli alle allo alla si'.split(' '));
    // Single-token synonyms: each key maps to ONE canonical token (no phrase splitting = no noise)
    const SYN = {
      llm: 'llms', gpt: 'llms', transformer: 'llms',
      diffuse: 'diffusion',
      compressione: 'compression', compr: 'compression',
      stringa: 'string', stringhe: 'string',
      algoritmo: 'algorithm', algoritmi: 'algorithm',
      scuola: 'school', estiva: 'summer',
      codice: 'code', sorgente: 'code',
      medicine: 'health', clinical: 'health', cardiovascular: 'health', heart: 'health', cardiac: 'health',
    };
    const tok = (s) => {
      if (!s) return [];
      return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1 && !STOP.has(t));
    };
    const W = { title: 3, topics: 2, talkTopics: 2, keywords: 2, talkKeywords: 2, _effectiveTopicLabels: 1, abstract: 1, description: 1, eventDescription: 1, authors: 1, venue: 1, event: 1, name: 1, talkTitle: 2, subtitle: 1, organizers: 1, tools: 1 };
    const idx = docs.map((d) => {
      const tf = new Map();
      Object.entries(W).forEach(([field, w]) => {
        const val = Array.isArray(d[field]) ? d[field].join(' ') : (d[field] || '');
        tok(val).forEach(t => tf.set(t, (tf.get(t) || 0) + w));
      });
      return { doc: d, tf, len: [...tf.values()].reduce((a, b) => a + b, 0) };
    });
    const df = new Map();
    idx.forEach(({ tf }) => tf.forEach((_, t) => df.set(t, (df.get(t) || 0) + 1)));
    const N = idx.length;
    const avgLen = idx.reduce((s, { len }) => s + len, 0) / Math.max(N, 1);
    const k1 = 1.2, b = 0.75;
    return (q) => {
      const rawToks = tok(q);
      const qToks = new Set(rawToks.flatMap(t => {
        const exp = [t];
        if (SYN[t]) exp.push(SYN[t]); // single canonical token, no phrase split
        if (t.length >= 3) df.forEach((_, term) => { if (term.startsWith(t) && term !== t) exp.push(term); });
        return exp;
      }));
      const sc = new Map();
      qToks.forEach(term => {
        const docFreq = df.get(term) || 0;
        if (!docFreq) return;
        const idf = Math.log((N - docFreq + 0.5) / (docFreq + 0.5) + 1);
        idx.forEach(({ tf, len }, i) => {
          const freq = tf.get(term) || 0;
          if (!freq) return;
          const score = idf * freq * (k1 + 1) / (freq + k1 * (1 - b + b * len / avgLen));
          sc.set(i, (sc.get(i) || 0) + score);
        });
      });
      const sorted = [...sc.entries()].sort((a, bb) => bb[1] - a[1]);
      if (!sorted.length) return { docs: [], rawToks };
      const threshold = sorted[0][1] * 0.25; // discard anything < 25% of best score
      return { docs: sorted.filter(([, s]) => s >= threshold).map(([i]) => idx[i].doc), rawToks };
    };
  }

  function renderResearch() {
    const app = $('#app');
    const isIt = state.lang === 'it';

    setPageMeta(
      isIt ? 'Ricerca' : 'Research',
      isIt ? 'Pubblicazioni, talk, scuole estive e progetti di ricerca di Angelo Nardone.'
           : 'Publications, talks, summer schools and research projects by Angelo Nardone.'
    );

    const pubs     = (state.data.publications || []).slice().sort((a, b) => (b.year || 0) - (a.year || 0));
    const talks    = state.data.talks    || [];
    const schools  = state.data.schools  || [];
    // Pinned projects ("pinned": true) always come first, then file order
    const projects = (state.data.projects || []).slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    // taxonomy is now [{key, label, short}] objects
    const taxonomy = state.data.topics   || [];

    const r            = state.i18n?.research || {};
    const sec          = r.sections || {};
    const pageTitle    = r.title        || (isIt ? 'Ricerca' : 'Research');
    const pageIntro    = r.intro        || '';
    const pubsLabel    = sec.publications    || (isIt ? 'Pubblicazioni' : 'Publications');
    const eventsLabel  = sec.events  || (isIt ? 'Interventi ed eventi' : 'Talks & events');
    const softLabel    = sec.software || 'Software';
    const slidesLbl       = r.slides        || 'Slides';
    const instLbl         = r.institution   || (isIt ? 'Istituzione' : 'Institution');
    const locationLbl2    = r.locationLabel || (isIt ? 'Luogo' : 'Location');
    const dateLbl2        = r.dateLabel     || (isIt ? 'Data' : 'Date');
    const aboutEventLbl   = r.aboutEvent    || (isIt ? "L'evento" : 'About the event');
    const myTalkLbl       = r.myTalk        || (isIt ? 'Il mio intervento' : 'My talk');
    const orgLbl          = isIt ? 'Organizzatori' : 'Organizers';
    const showAllLbl = (n) => isIt ? `Mostra tutti (${n})` : `Show all ${n}`;
    const showFewLbl  = isIt ? 'Mostra meno' : 'Show fewer';
    const filterAll    = r.filterAll     || (isIt ? 'Tutti' : 'All');
    const searchPH     = r.searchPlaceholder || (isIt ? 'Cerca…' : 'Search…');
    const noResults    = r.noResults     || (isIt ? 'Nessun risultato.' : 'No results.');
    const citeBtnLbl   = r.cite?.button  || (isIt ? 'Cita' : 'Cite');
    const citeBib      = r.cite?.copyBibtex  || 'Copy BibTeX';
    const citeApa      = r.cite?.copyApa     || 'Copy APA';
    const citePlain    = r.cite?.copyPlain   || 'Copy plain text';
    const citeDl       = r.cite?.downloadBib || 'Download .bib file';
    const copiedLbl    = r.cite?.copied  || (isIt ? 'Copiato!' : 'Copied!');
    const abstractLbl  = r.abstract      || 'Abstract';
    const schoolPgLbl  = r.schoolPage    || (isIt ? 'Pagina scuola' : 'School page');
    const eventLbl     = r.event         || (isIt ? 'Evento' : 'Event');
    const posterLbl    = r.poster        || (isIt ? 'Locandina' : 'Poster');
    const typeLabels   = r.typeLabels    || { pub: 'Paper', talk: 'Talk', school: isIt ? 'Scuola' : 'School', project: 'Software' };
    const slabels      = isIt
      ? { directors: 'Direttori', speakers: 'Docenti', guests: 'Ospiti' }
      : { directors: 'Directors', speakers: 'Instructors', guests: 'Guests' };

    // helpers
    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const escAttr = esc;

    // text highlight for search results (<mark>)
    const highlight = (text, toks) => {
      if (!text || !toks.length) return esc(text);
      let result = esc(text);
      toks.forEach(t => {
        if (t.length < 3) return;
        const escaped = t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        result = result.replace(new RegExp(`(${escaped})`, 'gi'), '<mark>$1</mark>');
      });
      return result;
    };

    const formatAuthors = (str) => {
      if (!str) return '';
      const authors = str.split(', ').map((name) => {
        const tokens = name.trim().split(' ');
        if (tokens.length < 2) return esc(name);
        const last = tokens[tokens.length - 1];
        const initials = tokens.slice(0, -1).map((t) => t[0] + '.').join(' ');
        const abbr = `${initials} ${last}`;
        return abbr === 'A. Nardone' ? `<strong>${esc(abbr)}</strong>` : esc(abbr);
      });
      if (authors.length === 1) return authors[0];
      if (authors.length === 2) return authors.join(isIt ? ' e ' : ' and ');
      return authors.slice(0, -1).join(', ') + (isIt ? ' e ' : ', and ') + authors[authors.length - 1];
    };

    const peerReviewedStatuses = new Set(['to appear', 'published', 'in pubblicazione', 'pubblicato']);
    const reviewBadge = (status) => {
      if (!status) return '';
      return peerReviewedStatuses.has(status.toLowerCase())
        ? `<span class="pub-review-badge pub-review-badge--peer">● Peer-reviewed</span>`
        : `<span class="pub-review-badge pub-review-badge--preprint">● Preprint</span>`;
    };

    const personLink = (p) => p.url
      ? `<a href="${escAttr(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a>`
      : esc(p.name);
    const peopleRow = (label, arr) => arr?.length
      ? `<div class="pub-meta"><strong>${esc(label)}:</strong> ${arr.map(personLink).join(' · ')}</div>` : '';

    // button kind classification (C5)
    const DOC_SET   = new Set(['doi', 'arxiv', 'paper', 'pdf', 'preprint', 'short paper']);
    const CODE_SET  = new Set(['github', 'code', 'repo']);
    const EVENT_SET = new Set(['event', 'poster', 'slide', 'slides', 'school page', 'pagina scuola', 'locandina', 'evento']);
    const btnKind = (label) => {
      const l = (label || '').toLowerCase();
      if (CODE_SET.has(l))  return ' rs-btn--code';
      if (EVENT_SET.has(l)) return ' rs-btn--event';
      if (DOC_SET.has(l))   return ' rs-btn--doc';
      return '';
    };

    // keep raw items for BM25 indexing and topic counting
    const talkItems   = talks.map((t, i) => ({ ...t, _kind: 'talk',   _resId: `talk-${i}` }));
    const schoolItems = schools.map((s, i) => ({ ...s, _kind: 'school', _resId: `school-${i}` }));

    // C21: normalize to unified event format and merge; C36: copy all 4 topic/keyword fields
    const toEvent = (item) => {
      if (item._kind === 'talk') {
        return {
          _srcKind: 'talk', _resId: item._resId, sortDate: item.sortDate,
          name: item.event, type: item.type, role: item.role,
          institution: item.institution,
          location: [item.city, item.country].filter(Boolean).join(', '),
          date: item.date, dates: null,
          talk: item.talkTitle ? { title: item.talkTitle, subtitle: item.subtitle,
            description: item.description, poster: item.poster, slides: item.slides } : null,
          about: item.eventDescription || null,
          organizers: Array.isArray(item.organizers) && item.organizers.length ? item.organizers : null,
          directors: null, speakers: null, guests: null,
          url: item.link,
          topics: item.topics || [], keywords: item.keywords || [],
          talkTopics: item.talkTopics || [], talkKeywords: item.talkKeywords || [],
        };
      }
      return {
        _srcKind: 'school', _resId: item._resId, sortDate: item.sortDate,
        name: item.name, type: item.type, role: item.role,
        institution: null, location: item.location,
        date: null, dates: item.dates,
        talk: null, about: item.description || null, organizers: null,
        directors: item.directors || null, speakers: item.speakers || null, guests: item.guests || null,
        url: item.url,
        topics: item.topics || [], keywords: item.keywords || [],
        talkTopics: item.talkTopics || [], talkKeywords: item.talkKeywords || [],
      };
    };
    const eventItems = [...talkItems, ...schoolItems]
      .map(toEvent)
      .sort((a, b) => (b.sortDate || '').localeCompare(a.sortDate || ''));

    // C36: flat topics with implies (no parent/hierarchy)
    // implies: topics logically implied for filtering/counting only (never shown as chips)
    const impliesMap = new Map(taxonomy.map(t => [t.key, t.implies || []]));
    const effectiveTopics = (item) => {
      const explicit = [...(item.topics || []), ...(item.talkTopics || [])];
      const all = new Set(explicit);
      explicit.forEach(k => { impliesMap.get(k)?.forEach(a => all.add(a)); });
      return all;
    };
    const allBaseItems = [...pubs, ...talks, ...schools, ...projects];
    const countTopic = (key) => allBaseItems.filter(x => effectiveTopics(x).has(key)).length;

    // filter bar: topics with count ≥ 2, max 6, sorted by count desc (tie: file order)
    const topicsWithCount = taxonomy
      .map((t, i) => ({ ...t, count: countTopic(t.key), _fileIdx: i }))
      .sort((a, b) => b.count - a.count || a._fileIdx - b._fileIdx);
    const shownTopics  = topicsWithCount.filter(t => t.count >= 2).slice(0, 6);
    const hiddenTopics = topicsWithCount.filter(t => !shownTopics.includes(t));

    // BM25 index — C36: add effective topic labels + talkTopics + keywords + talkKeywords
    const allIndexItems = [
      ...pubs.map((p, i) => ({ ...p, _kind: 'pub', _resId: `pub-${i}` })),
      ...talkItems,
      ...schoolItems,
      ...projects.map((p, i) => ({ ...p, _kind: 'project', _resId: `proj-${i}` })),
    ].map(item => {
      const effLabels = [...effectiveTopics(item)]
        .map(k => { const t = taxonomy.find(x => x.key === k); return t ? t.label : k; })
        .join(' ');
      return { ...item, _effectiveTopicLabels: effLabels };
    });
    const searchFn = buildResearchIndex(allIndexItems);

    // pub year groups
    const years = [...new Set(pubs.map(p => p.year).filter(Boolean))].sort((a, b) => b - a);

    // cite generation (C7: fixed comma, dedup meta, clean trailing period)
    const buildBibtex = (p) => {
      if (p.bibtex) return p.bibtex;
      const key  = `${(p.authors||'').split(',')[0].split(' ').pop().toLowerCase()}${p.year||''}`;
      const type = peerReviewedStatuses.has((p.status||'').toLowerCase()) ? 'inproceedings' : 'misc';
      const fields = [`  title={${p.title||''}}`, `  author={${p.authors||''}}`, `  year={${p.year||''}}`];
      if (p.venue)  fields.push(`  booktitle={${p.venue}}`);
      if (p.pages)  fields.push(`  pages={${p.pages.replace(/–/g,'--')}}`);
      if (p.doi)    fields.push(`  doi={${p.doi}}`);
      return `@${type}{${key},\n${fields.map((f, i) => f + (i < fields.length - 1 ? ',' : '')).join('\n')}\n}`;
    };

    const buildAPA = (p) => {
      const authorsAPA = (p.authors||'').split(', ').map(name => {
        const parts = name.trim().split(' ');
        if (parts.length < 2) return name;
        const last = parts[parts.length - 1];
        const inits = parts.slice(0, -1).map(t => t[0] + '.').join(' ');
        return `${last}, ${inits}`;
      });
      const authStr = authorsAPA.length <= 2
        ? authorsAPA.join(', & ')
        : authorsAPA.slice(0, -1).join(', ') + ', & ' + authorsAPA[authorsAPA.length - 1];
      const arxivLA  = (p.links||[]).find(l => l.url?.includes('arxiv.org/abs/'));
      const arxivIdA = arxivLA ? arxivLA.url.split('/abs/')[1] : null;
      const venue = p.proceedings || p.venueShort || p.venue
        || (arxivIdA ? `arXiv preprint arXiv:${arxivIdA}` : '');
      const pages = p.pages ? `, pp. ${p.pages}` : '';
      const pub   = p.publisher || '';
      const doi   = p.doi ? ` https://doi.org/${p.doi}` : '';
      const venuePart = [venue + pages, pub].filter(Boolean).join('. ');
      return (`${authStr} (${p.year||''}). ${p.title||''}.` + (venuePart ? ` ${venuePart}.` : '') + doi).replace(/\.{2,}/g, '.').trimEnd();
    };

    const buildPlain = (p) => {
      const doi = p.doi ? ` DOI: ${p.doi}` : '';
      const arxivLP  = (p.links||[]).find(l => l.url?.includes('arxiv.org/abs/'));
      const arxivIdP = arxivLP ? arxivLP.url.split('/abs/')[1] : null;
      const venue = p.proceedings || p.venueShort || p.venue
        || (arxivIdP ? `arXiv preprint arXiv:${arxivIdP}` : '');
      const pages = p.pages ? `, pp. ${p.pages}` : '';
      const venuePart = venue + pages;
      return (`${p.authors||''} (${p.year||''}). ${p.title||''}.` + (venuePart ? ` ${venuePart}.` : '') + doi).trimEnd();
    };

    // async copy with feedback
    const copyText = async (text, fbEl) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
        } else {
          const ta = Object.assign(document.createElement('textarea'), { value: text });
          Object.assign(ta.style, { position: 'fixed', top: '-1000px', opacity: '0' });
          document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta);
        }
        if (fbEl) { fbEl.textContent = copiedLbl; setTimeout(() => { fbEl.textContent = ''; }, 2200); }
      } catch (e) { /* silent */ }
    };

    // C36: flat topic chip — always full label, always grey .rs-chip; must be before pubHtml/eventHtml/projHtml
    const topicChipHtml = (key) => {
      const t = taxonomy.find(x => x.key === key);
      const lbl = t ? esc(t.label) : esc(key);
      return `<span class="rs-chip">${lbl}</span>`;
    };
    // C36: keyword chip (yellow) — same as today
    const kwChipHtml = (kw, kwTitle) =>
      `<span class="rs-chip--kw" title="${escAttr(kwTitle)}" aria-label="${escAttr(kwTitle)}: ${escAttr(kw)}">${esc(kw)}</span>`;

    // pub HTML — delegates to shared renderPubRow (H1)
    const pubHtml = (p, globalIdx) => renderPubRow(p, globalIdx, {
      isIt, taxonomy, citeBtnLbl, citeBib, citeApa, citePlain, citeDl, abstractLbl,
    });

    const pubYearGroups = years.map(year => {
      const yPubs = pubs.filter(p => p.year === year);
      return `<div class="res-year-group" data-year="${year}">
        <div class="res-year-sep"><span>${year}</span></div>
        <ul class="res-pub-list">${yPubs.map(p => pubHtml(p, pubs.indexOf(p))).join('')}</ul>
      </div>`;
    }).join('');

    // short date from sortDate field (C3)
    const shortDate = (item) => {
      const sd = item.sortDate || '';
      if (sd.length >= 7 && sd[4] === '-') {
        const d = new Date(`${sd.slice(0,7)}-01`);
        if (!isNaN(d)) return fixSept(d.toLocaleDateString(isIt ? 'it-IT' : 'en-GB', { month: 'short', year: 'numeric' }));
      }
      return item.date || item.dates || sd;
    };

    // C21: unified event item HTML (talks + schools merged)
    const eventHtml = (ev, idx) => {
      const dateStr  = shortDate(ev);
      // C36: event topics+keywords in "About"; talkTopics+talkKeywords in "My talk"; no chips in closed row
      const kwTitle = isIt ? 'Parola chiave (usata dalla ricerca)' : 'Keyword (used by search)';
      const sortTopicArr = (arr) => [...(arr||[])].sort((a, b) => {
        const ia = taxonomy.findIndex(x => x.key === a), ib = taxonomy.findIndex(x => x.key === b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
      const sortKwArr = (arr) => [...(arr||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'}));
      const evChips  = sortTopicArr(ev.topics).map(k => topicChipHtml(k)).join('');
      const evKwChips = sortKwArr(ev.keywords).map(k => kwChipHtml(k, kwTitle)).join('');
      const tkChips  = sortTopicArr(ev.talkTopics).map(k => topicChipHtml(k)).join('');
      const tkKwChips = sortKwArr(ev.talkKeywords).map(k => kwChipHtml(k, kwTitle)).join('');
      // C26: data-kind / data-role attributes drive CSS colors
      const kindKey = ev._srcKind === 'school' ? 'school' : (ev.type || '').toLowerCase().includes('workshop') ? 'workshop' : '';
      const typeTag  = ev.type ? `<span class="rs-tag"${kindKey ? ` data-kind="${kindKey}"` : ''}>${esc(ev.type)}</span>` : '';
      const roleKey  = (ev.role || '').toLowerCase().includes('speaker') || (ev.role || '').toLowerCase().includes('relatore') ? 'speaker'
                     : (ev.role || '').toLowerCase().includes('student') || (ev.role || '').toLowerCase().includes('studente') ? 'student' : '';
      const roleTag  = ev.role ? `<span class="rs-tag--role"${roleKey ? ` data-role="${roleKey}"` : ''}>${esc(ev.role)}</span>` : '';
      const talkSubRow = ev.talk
        ? `<div class="res-ts-talk-row"><span class="res-ts-talk-label">Talk:</span><span class="res-ts-talk-title" lang="en">${esc(ev.talk.title)}</span></div>` : '';

      // "About the event" block — C36: topics + separator + keywords
      const evTagsRow = (evChips || evKwChips)
        ? `<div class="res-proj-tags" style="margin-top:.4rem">${evChips}${(evChips && evKwChips) ? '<span class="rs-sep" aria-hidden="true"></span>' : ''}${evKwChips}</div>` : '';
      const aboutBlock = `
        <div class="res-ev-block-hd">${esc(aboutEventLbl)}</div>
        ${ev.about ? `<p class="pub-meta">${esc(ev.about)}</p>` : ''}
        ${ev.institution ? `<div class="pub-meta"><strong>${esc(instLbl)}:</strong> ${esc(ev.institution)}</div>` : ''}
        ${ev.location ? `<div class="pub-meta"><strong>${esc(locationLbl2)}:</strong> ${esc(ev.location)}</div>` : ''}
        ${(ev.date||ev.dates) ? `<div class="pub-meta"><strong>${esc(dateLbl2)}:</strong> ${esc(ev.date||ev.dates)}</div>` : ''}
        ${ev.organizers ? `<div class="pub-meta"><strong>${esc(orgLbl)}:</strong> ${ev.organizers.map(o => esc(o)).join(' · ')}</div>` : ''}
        ${peopleRow(slabels.directors, ev.directors)}
        ${peopleRow(slabels.speakers,  ev.speakers)}
        ${peopleRow(slabels.guests,    ev.guests)}
        ${evTagsRow}
        ${ev.url ? `<div class="rs-row-actions"><a class="rs-btn rs-btn--event" href="${escAttr(ev.url)}" target="_blank" rel="noopener">${esc(ev._srcKind === 'school' ? schoolPgLbl : eventLbl)}</a></div>` : ''}`;

      // "My talk" block (only if talk exists); C36: talkTopics + separator + talkKeywords
      const tkTagsRow = (tkChips || tkKwChips)
        ? `<div class="res-proj-tags" style="margin-top:.4rem">${tkChips}${(tkChips && tkKwChips) ? '<span class="rs-sep" aria-hidden="true"></span>' : ''}${tkKwChips}</div>` : '';
      const myTalkBlock = ev.talk ? `
        <div class="res-ev-block-hd">${esc(myTalkLbl)}</div>
        <div class="res-ts-talktitle" lang="en">${esc(ev.talk.title)}</div>
        ${ev.talk.subtitle ? `<p class="pub-meta"><em>${esc(ev.talk.subtitle)}</em></p>` : ''}
        ${ev.talk.description ? `<p class="pub-meta">${esc(ev.talk.description)}</p>` : ''}
        ${tkTagsRow}
        ${(ev.talk.poster||ev.talk.slides) ? `<div class="rs-row-actions">
          ${ev.talk.poster ? `<a class="rs-btn rs-btn--event" href="${escAttr(ev.talk.poster)}" target="_blank" rel="noopener">${esc(posterLbl)}</a>` : ''}
          ${ev.talk.slides ? `<a class="rs-btn rs-btn--doc"   href="${escAttr(ev.talk.slides)}" target="_blank" rel="noopener">${esc(slidesLbl)}</a>` : ''}
        </div>` : ''}` : '';

      const expandedHtml = `${aboutBlock}${myTalkBlock}`;

      // C30: data-topics contains all explicit topics for filtering via effectiveTopics
      const allEvTopics = [...(ev.topics||[]), ...(ev.talkTopics||[])];
      return `<li class="rs-row-item" data-event-idx="${idx}" data-res-id="${escAttr(ev._resId||`event-${idx}`)}" data-topics='${JSON.stringify(allEvTopics)}'>
        <div class="rs-row">
          <span class="rs-row-date">${esc(dateStr)}</span>
          <div class="rs-row-main">
            <div class="rs-row-title">
              <span class="rs-row-name" data-orig-title="${escAttr(ev.name)}">${esc(ev.name)}</span>
              ${typeTag}${roleTag}
            </div>
            ${talkSubRow}
            ${ev.location ? `<span class="rs-row-loc">${esc(ev.location)}</span>` : ''}
          </div>
          <button class="rs-expand-btn" aria-expanded="false" aria-controls="event-${idx}" type="button">
            <svg viewBox="0 0 10 6" fill="none" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
        <div id="event-${idx}" class="rs-row-body" hidden>${expandedHtml}</div>
      </li>`;
    };

    // software (C2/C15/C19: no date column; C27: tools separate from languages)
    const langKeyMap = { 'c++':'cpp', 'c':'c', 'cmake':'cmake', 'python':'python', 'latex':'latex', 'rust':'rust', 'java':'java', 'shell':'shell' };
    const projHtml = (p, idx) => {
      // C36: topics in file order; keywords/languages/tools alphabetical
      const kwTitle = isIt ? 'Parola chiave (usata dalla ricerca)' : 'Keyword (used by search)';
      const sortedPTopics = [...(p.topics||[])].sort((a, b) => {
        const ia = taxonomy.findIndex(x => x.key === a), ib = taxonomy.findIndex(x => x.key === b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
      const tChips   = sortedPTopics.map(k => topicChipHtml(k)).join('');
      const pKwChips = [...(p.keywords||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'}))
        .map(k => kwChipHtml(k, kwTitle)).join('');
      const sepProj  = (tChips && pKwChips) ? '<span class="rs-sep" aria-hidden="true"></span>' : '';
      const lChips   = [...(p.languages||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'})).map(l => {
        const dk = langKeyMap[l.toLowerCase()] || '';
        if (!dk) console.warn('[Research] unknown language color:', l);
        return `<span class="rs-chip--lang"${dk ? ` data-lang="${dk}"` : ''}>${esc(l)}</span>`;
      }).join('');
      const toolChips = [...(p.tools||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'}))
        .map(t => `<span class="rs-chip--tool">${esc(t)}</span>`).join('');
      // C39: expanded shows only topics+sep+keywords; languages+tools stay in closed row always visible
      const row1 = (tChips || pKwChips)
        ? `<div class="res-proj-row">${tChips}${sepProj}${pKwChips}</div>` : '';
      const expandedHtml = `
        ${p.description ? `<p class="pub-meta">${esc(p.description)}</p>` : ''}
        ${row1}
        ${(p.repo || (p.links||[]).length) ? `<div class="rs-row-actions">${p.repo ? `<a class="rs-btn rs-btn--code" href="${escAttr(p.repo)}" target="_blank" rel="noopener">GitHub</a>` : ''}${(p.links||[]).filter(l => l.url).map(l => `<a class="rs-btn${btnKind(l.label)}" href="${escAttr(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('')}</div>` : ''}`;
      // C39: languages+tools always visible in closed row (no hide on expand)
      const closedChips = (lChips || toolChips)
        ? `<div class="res-proj-langs">${lChips}${toolChips}</div>` : '';
      return `<li class="rs-row-item res-proj-item" data-proj-idx="${idx}" data-res-id="proj-${idx}" data-topics='${JSON.stringify(p.topics||[])}'${idx >= 3 ? ' hidden' : ''}>
        <div class="rs-row">
          <div class="rs-row-main">
            <div class="rs-row-title">
              <span class="rs-row-name" data-orig-title="${escAttr(p.title)}">${esc(p.title)}</span>
            </div>
            ${closedChips}
          </div>
          <button class="rs-expand-btn" aria-expanded="false" aria-controls="proj-${idx}" type="button">
            <svg viewBox="0 0 10 6" fill="none" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
        <div id="proj-${idx}" class="rs-row-body" hidden>${expandedHtml}</div>
      </li>`;
    };

    // C36: flat filter bar — one row, topics with count≥2 max 6, "More topics (N)"/"Fewer topics" toggle
    const moreTopicsLbl  = (n) => isIt ? `Altri topic (${n})` : `More topics (${n})`;
    const fewerTopicsLbl = () => isIt ? 'Meno topic' : 'Fewer topics';
    const filterBarHtml = shownTopics.length ? `
      <div class="res-filter-bar">
        <div class="res-tags-row" id="resFilterRow">
          <button class="res-tag res-tag--active" data-topic="" aria-pressed="true">${esc(filterAll)}</button>
          ${shownTopics.map(t => `<button class="res-tag" data-topic="${escAttr(t.key)}" aria-pressed="false">
            ${esc(t.label)}<span class="res-tag-count">${t.count}</span>
          </button>`).join('')}
          ${hiddenTopics.length ? `<button class="res-tag" id="resMoreTopics" aria-expanded="false" data-topic-more="1">
            ${esc(moreTopicsLbl(hiddenTopics.length))}
          </button>` : ''}
          ${hiddenTopics.map(t => `<button class="res-tag" data-topic="${escAttr(t.key)}" aria-pressed="false" hidden>
            ${esc(t.label)}<span class="res-tag-count">${t.count}</span>
          </button>`).join('')}
        </div>
        <div aria-live="polite" class="visually-hidden" id="resFilterStatus"></div>
      </div>` : '';

    // sub-nav (C21: 3 sections; C17: counts updated by scroll-spy)
    const subNavHtml = `
      <nav class="res-subnav" aria-label="${esc(isIt ? 'Sezioni ricerca' : 'Research sections')}">
        <a class="res-subnav-link res-subnav-link--active" data-section="res-pubs" href="#res-pubs">${esc(pubsLabel)}<span class="res-subnav-count"> (${pubs.length})</span></a>
        <a class="res-subnav-link" data-section="res-events" href="#res-events">${esc(eventsLabel)}<span class="res-subnav-count"> (${eventItems.length})</span></a>
        <a class="res-subnav-link" data-section="res-software" href="#res-software">${esc(softLabel)}<span class="res-subnav-count"> (${projects.length})</span></a>
      </nav>`;

    // main HTML
    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, pageIntro)}
      <section class="section research-page">

        <div class="res-search-bar" role="search">
          <div class="res-search-wrap">
            <svg class="res-search-icon" viewBox="0 0 18 18" fill="none" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5.5" stroke="currentColor" stroke-width="1.5"/><line x1="12" y1="12" x2="16" y2="16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
            <input type="search" id="resQ" class="res-search-input" placeholder="${escAttr(searchPH)}" aria-label="${esc(isIt ? 'Cerca nella ricerca' : 'Search research')}" autocomplete="off" spellcheck="false">
            <button class="res-search-clear" id="resQClear" type="button" aria-label="${esc(isIt ? 'Cancella ricerca' : 'Clear search')}" hidden>
              <svg viewBox="0 0 14 14" fill="none" aria-hidden="true"><line x1="1" y1="1" x2="13" y2="13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><line x1="13" y1="1" x2="1" y2="13" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
            </button>
          </div>
        </div>

        ${filterBarHtml}
        ${subNavHtml}

        <section id="res-pubs" class="res-section">
          <h2>${esc(pubsLabel)}</h2>
          <div id="resPubContent">${pubYearGroups}</div>
          <p class="rs-no-results" id="resPubNoRes" hidden>${esc(noResults)}</p>
        </section>

        <section id="res-events" class="res-section">
          <h2>${esc(eventsLabel)}</h2>
          <ul class="rs-list" id="resEventsList">
            ${eventItems.map((ev, i) => eventHtml(ev, i)).join('')}
          </ul>
          <p class="rs-no-results" id="resEventsNoRes" hidden>${esc(noResults)}</p>
        </section>

        <section id="res-software" class="res-section">
          <h2>${esc(softLabel)}</h2>
          <ul class="rs-list" id="resSoftList">
            ${projects.map((p, i) => projHtml(p, i)).join('')}
          </ul>
          ${projects.length > 3 ? `<button class="res-soft-toggle" id="resSoftToggle" type="button" aria-expanded="false">${showAllLbl(projects.length)}</button>` : ''}
          <p class="rs-no-results" id="resSoftNoRes" hidden>${esc(noResults)}</p>
        </section>

        <p class="rs-no-results" id="resGlobalNoRes" hidden>${esc(noResults)}</p>

        <div aria-live="polite" class="visually-hidden" id="resStatus"></div>
      </section>
    `;

    // ---- event wiring ----

    let searchQuery    = '';
    let activeTopicKey = null; // null = all

    // C40: check if item passes active topic filter (C36: flat effectiveTopics with implies)
    const itemPassesTopic = (el) => {
      if (!activeTopicKey) return true;
      const explicit = JSON.parse(el.dataset.topics || '[]');
      const eff = new Set(explicit);
      explicit.forEach(k => { impliesMap.get(k)?.forEach(a => eff.add(a)); });
      return eff.has(activeTopicKey);
    };

    // C40: check if item passes BM25 search (always true when query < 2 chars)
    let searchMatchSet = null; // Set of _id or index string; null = all pass
    const itemPassesSearch = (el) => {
      if (!searchMatchSet) return true;
      return searchMatchSet.has(el.dataset.resId || '');
    };

    // C40: single applyView() — combines topic filter and search, updates subnav, sections, software limit
    const applyView = () => {
      const isFiltered = !!activeTopicKey;
      const isSearch   = searchQuery.length >= 2;
      const isActive   = isFiltered || isSearch;
      const st = $('#resSoftToggle', app);

      // build search match set (single call; rawToks reused for highlighting)
      let searchRawToks = [];
      if (isSearch) {
        const { docs: results, rawToks } = searchFn(searchQuery);
        searchMatchSet = new Set(results.map(d => d._resId || ''));
        searchRawToks = rawToks;
      } else {
        searchMatchSet = null;
      }

      // publications
      $$('.res-pub', app).forEach(el => {
        el.style.display = (itemPassesTopic(el) && itemPassesSearch(el)) ? '' : 'none';
      });
      $$('.res-year-group', app).forEach(g => {
        g.hidden = !g.querySelector('.res-pub:not([style*="display: none"])');
      });
      const visP = $$('.res-pub', app).filter(el => el.style.display !== 'none').length;

      // events
      const visEv = $$('#resEventsList .rs-row-item', app).filter(el => {
        const show = itemPassesTopic(el) && itemPassesSearch(el);
        el.style.display = show ? '' : 'none';
        return show;
      }).length;

      // software (C40: if filtered/searching show all matching; else first-3 with toggle)
      let visSoft = 0;
      let matchSoft = 0;
      const isExpanded = st ? st.getAttribute('aria-expanded') === 'true' : false;
      $$('.res-proj-item', app).forEach((el, i) => {
        if (isActive) {
          const match = itemPassesTopic(el) && itemPassesSearch(el);
          el.removeAttribute('hidden');
          el.style.display = match ? '' : 'none';
          if (match) { visSoft++; matchSoft++; }
        } else {
          el.style.display = '';
          el.hidden = i >= 3 && !isExpanded;
          matchSoft++;
          if (!el.hidden) visSoft++;
        }
      });
      // H19.2: when active filter/search always hide toggle; unfiltered: use projects.length
      if (st) {
        if (isActive) {
          st.hidden = true;
        } else {
          st.hidden = projects.length <= 3;
          if (!st.hidden) {
            st.textContent = isExpanded ? showFewLbl : showAllLbl(projects.length);
          }
        }
      }

      // show/hide whole sections
      const pubSec  = $('#res-pubs', app);
      const evSec   = $('#res-events', app);
      const softSec = $('#res-software', app);
      if (pubSec)  pubSec.hidden  = visP   === 0;
      if (evSec)   evSec.hidden   = visEv  === 0;
      if (softSec) softSec.hidden = visSoft === 0;

      // per-section no-results (keep for accessibility, though section is hidden when 0)
      const noResP  = $('#resPubNoRes', app);    if (noResP)  noResP.hidden  = visP   > 0;
      const noResEv = $('#resEventsNoRes', app); if (noResEv) noResEv.hidden = visEv  > 0;
      const noResS  = $('#resSoftNoRes', app);   if (noResS)  noResS.hidden  = visSoft > 0;

      // global no-results message
      const globalNoRes = $('#resGlobalNoRes', app);
      if (globalNoRes) globalNoRes.hidden = (visP + visEv + visSoft) > 0;

      // update sub-nav counts; dim 0-count links
      // H40.1: use matchSoft (total matching items) not visSoft (visible items) so the
      // counter stays at 5 when the list is collapsed to 3 and no filter is active
      const counts = { 'res-pubs': visP, 'res-events': visEv, 'res-software': matchSoft };
      $$('.res-subnav-link', app).forEach(l => {
        const sc = l.querySelector('.res-subnav-count');
        if (sc) sc.textContent = ` (${counts[l.dataset.section] ?? ''})`;
        const dim = counts[l.dataset.section] === 0;
        l.style.opacity = dim ? '.45' : '';
        l.style.pointerEvents = dim ? 'none' : '';
        l.setAttribute('aria-disabled', dim ? 'true' : 'false');
        l.tabIndex = dim ? -1 : 0;
      });

      // title highlighting
      if (isSearch) {
        $$('[data-orig-title]', app).forEach(el => {
          el.innerHTML = highlight(el.dataset.origTitle || '', searchRawToks);
        });
      } else {
        $$('[data-orig-title]', app).forEach(el => {
          el.textContent = el.dataset.origTitle || '';
        });
      }

      updateSpyActive();
    };

    // search input (debounced)
    const searchInput = $('#resQ', app);
    const clearBtn    = $('#resQClear', app);
    searchInput.addEventListener('input', debounce(() => {
      searchQuery = searchInput.value.trim();
      clearBtn.hidden = !searchQuery;
      applyView();
    }, 150));
    clearBtn.addEventListener('click', () => {
      searchInput.value = ''; searchQuery = ''; clearBtn.hidden = true;
      searchInput.focus();
      applyView();
    });
    // "/" shortcut; Esc empties search (C6)
    const keyHandler = (e) => {
      if (e.key === '/' && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) {
        e.preventDefault(); searchInput?.focus();
      }
    };
    document.addEventListener('keydown', keyHandler);

    // AbortController for all delegated listeners
    const ac = new AbortController();
    const { signal } = ac;

    // Esc in search input → clear (C6)
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && searchQuery) {
        searchInput.value = ''; searchQuery = ''; clearBtn.hidden = true;
        applyView();
      }
    });

    // topic filter buttons (C1; C36: "More topics"/"Fewer topics" toggle, flat topics)
    app.addEventListener('click', (e) => {
      // "More topics" / "Fewer topics" toggle
      const moreBtn = e.target.closest('[data-topic-more]');
      if (moreBtn) {
        const expanded = moreBtn.getAttribute('aria-expanded') === 'true';
        moreBtn.setAttribute('aria-expanded', expanded ? 'false' : 'true');
        moreBtn.textContent = expanded ? esc(moreTopicsLbl(hiddenTopics.length)) : esc(fewerTopicsLbl());
        $$('[data-topic]:not([data-topic=""])', app).forEach(b => {
          if (b.dataset.topicMore) return;
          const isHidden = hiddenTopics.some(t => t.key === b.dataset.topic);
          if (isHidden) b.hidden = expanded;
        });
        return;
      }
      const btn = e.target.closest('[data-topic]');
      if (!btn || !btn.classList.contains('res-tag')) return;
      activeTopicKey = btn.dataset.topic || null;
      $$('[data-topic]', app).forEach(b => {
        const active = b.dataset.topic === (activeTopicKey || '');
        b.classList.toggle('res-tag--active', active);
        if (b.hasAttribute('aria-pressed')) b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      applyView();
    }, { signal });

    // C17: scroll-spy via rAF (replaces IntersectionObserver; C21: 3 sections)
    const spySections = ['res-pubs','res-events','res-software'].map(id => document.getElementById(id)).filter(Boolean);
    const updateSpyActive = () => {
      // C41: only consider visible sections (hidden ones have top=0 and mislead the spy)
      const vis = spySections.filter(s => !s.hidden && s.getClientRects().length > 0);
      if (!vis.length) {
        $$('.res-subnav-link', app).forEach(l => l.classList.remove('res-subnav-link--active'));
        return;
      }
      const topbarEl  = document.querySelector('.topbar');
      const subnavEl  = app.querySelector('.res-subnav');
      const tbH = topbarEl ? topbarEl.getBoundingClientRect().height : 72;
      const snH = subnavEl ? subnavEl.getBoundingClientRect().height : 48;
      const offset = tbH + snH + 24;
      // C41: if page doesn't scroll, first visible section is active (don't apply atBottom)
      const canScroll = document.documentElement.scrollHeight > window.innerHeight + 2;
      const atBottom  = canScroll && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2;
      let activeSec = vis[0];
      if (atBottom) {
        activeSec = vis[vis.length - 1];
      } else {
        for (const s of vis) {
          if (s.getBoundingClientRect().top <= offset) activeSec = s;
        }
      }
      // C41: if selected section's subnav link is aria-disabled, fall back to first visible
      const link = $$('.res-subnav-link', app).find(l => l.dataset.section === activeSec?.id);
      if (link?.getAttribute('aria-disabled') === 'true') activeSec = vis[0];
      $$('.res-subnav-link', app).forEach(l => l.classList.toggle('res-subnav-link--active', l.dataset.section === activeSec?.id));
    };
    let spyRaf = null;
    const spyScrollHandler = () => {
      if (spyRaf) return;
      spyRaf = requestAnimationFrame(() => { spyRaf = null; updateSpyActive(); });
    };
    window.addEventListener('scroll', spyScrollHandler, { signal, passive: true });
    updateSpyActive();

    // C22: set subnav top to actual topbar height
    requestAnimationFrame(() => {
      const topbarEl2 = document.querySelector('.topbar');
      const subnavEl2 = app.querySelector('.res-subnav');
      if (topbarEl2 && subnavEl2) {
        const h = topbarEl2.getBoundingClientRect().height;
        subnavEl2.style.top = `${h}px`;
      }
    });

    // C21: redirect legacy anchors #res-talks / #res-schools → #res-events
    if (window.location.hash === '#res-talks' || window.location.hash === '#res-schools') {
      requestAnimationFrame(() => document.getElementById('res-events')?.scrollIntoView({ behavior: scrollBehavior(), block: 'start' }));
    }

    // sub-nav links (C1: fix <base href="/">; C17: update spy after scroll)
    app.addEventListener('click', (e) => {
      const link = e.target.closest('.res-subnav-link');
      if (!link) return;
      e.preventDefault();
      const target = document.getElementById(link.dataset.section);
      if (!target) return;
      target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      setTimeout(updateSpyActive, 500);
    }, { signal });

    // make entire .rs-row clickable (C14)
    app.addEventListener('click', (e) => {
      const row = e.target.closest('.rs-row');
      if (!row) return;
      if (e.target.closest('a') || e.target.closest('button')) return;
      const btn = row.querySelector('.rs-expand-btn');
      if (!btn) return;
      const ctrlId  = btn.getAttribute('aria-controls');
      const content = document.getElementById(ctrlId);
      if (!content) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      btn.classList.toggle('rs-expand-btn--open', !open);
      content.hidden = open;
    }, { signal });

    // software show/hide toggle (C15)
    const softToggle = $('#resSoftToggle', app);
    if (softToggle) {
      softToggle.addEventListener('click', () => {
        const isExp = softToggle.getAttribute('aria-expanded') === 'true';
        softToggle.setAttribute('aria-expanded', isExp ? 'false' : 'true');
        softToggle.textContent = isExp ? showAllLbl(projects.length) : showFewLbl;
        $$('.res-proj-item', app).forEach((el, i) => {
          if (i >= 3) el.hidden = isExp;
        });
        applyView();
      });
    }

    // abstract toggles
    app.addEventListener('click', (e) => {
      const btn = e.target.closest('.rs-btn--abstract');
      if (!btn) return;
      const li  = btn.closest('.res-pub');
      const abs = li?.querySelector('.res-pub-abstract');
      if (!abs) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      abs.hidden = open;
    }, { signal });

    // expand/collapse for talks+schools+projects
    app.addEventListener('click', (e) => {
      const btn = e.target.closest('.rs-expand-btn');
      if (!btn) return;
      const ctrlId  = btn.getAttribute('aria-controls');
      const content = document.getElementById(ctrlId);
      if (!content) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      btn.classList.toggle('rs-expand-btn--open', !open);
      content.hidden = open;
    }, { signal });

    // cite dropdowns (C7: click-outside on document)
    app.addEventListener('click', (e) => {
      const citeBtnEl = e.target.closest('.rs-btn--cite');
      if (citeBtnEl) {
        const wrap = citeBtnEl.closest('.res-cite-wrap');
        const menu = wrap?.querySelector('.res-cite-menu');
        if (!menu) return;
        const isOpen = citeBtnEl.getAttribute('aria-expanded') === 'true';
        $$('.rs-btn--cite', app).forEach(b => b.setAttribute('aria-expanded','false'));
        $$('.res-cite-menu', app).forEach(m => { m.hidden = true; });
        if (!isOpen) {
          citeBtnEl.setAttribute('aria-expanded', 'true');
          menu.hidden = false;
          menu.querySelector('.res-cite-item')?.focus();
        }
        return;
      }

      const item = e.target.closest('.res-cite-item');
      if (item) {
        const wrap   = item.closest('.res-cite-wrap');
        const pubIdx = Number(wrap?.dataset.idx);
        const p      = pubs[pubIdx];
        if (!p) return;
        const fb     = wrap.closest('.res-pub')?.querySelector('.res-cite-feedback');
        const action = item.dataset.action;
        if (action === 'copy-bibtex')  copyText(buildBibtex(p), fb);
        if (action === 'copy-apa')     copyText(buildAPA(p), fb);
        if (action === 'copy-plain')   copyText(buildPlain(p), fb);
        if (action === 'download-bib') {
          const blob = new Blob([buildBibtex(p)], { type: 'text/plain' });
          const url  = URL.createObjectURL(blob);
          const a = Object.assign(document.createElement('a'), {
            href: url,
            download: `${(p.title||'ref').toLowerCase().replace(/[^a-z0-9]+/g,'-')}.bib`
          });
          document.body.appendChild(a); a.click(); document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }
        wrap.querySelector('.rs-btn--cite')?.setAttribute('aria-expanded','false');
        wrap.querySelector('.res-cite-menu').hidden = true;
        return;
      }
    }, { signal });

    // click-outside → close cite menus (C7: on document, not app)
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.res-cite-wrap')) {
        $$('.rs-btn--cite', app).forEach(b => b.setAttribute('aria-expanded','false'));
        $$('.res-cite-menu', app).forEach(m => { m.hidden = true; });
      }
    }, { signal });

    // keyboard nav inside cite menus
    app.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openWrap = app.querySelector('.rs-btn--cite[aria-expanded="true"]')?.closest('.res-cite-wrap');
        if (openWrap) {
          openWrap.querySelector('.rs-btn--cite').setAttribute('aria-expanded','false');
          openWrap.querySelector('.res-cite-menu').hidden = true;
          openWrap.querySelector('.rs-btn--cite')?.focus();
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const menu = e.target.closest('.res-cite-menu');
        if (!menu) return;
        e.preventDefault();
        const items = [...menu.querySelectorAll('.res-cite-item')];
        const idx2  = items.indexOf(document.activeElement);
        const next  = e.key === 'ArrowDown' ? (idx2 + 1) % items.length : (idx2 - 1 + items.length) % items.length;
        items[next]?.focus();
      }
    }, { signal });

    // register cleanup (C17: removed spyObs.disconnect — no longer using IntersectionObserver)
    app._resCleanup = () => {
      document.removeEventListener('keydown', keyHandler);
      ac.abort();
      app._resCleanup = null;
    };
  }

  /* =========================================================
     Academic Map
  ========================================================== */
  // H45.2: load Leaflet + topojson on demand (memoized — safe to call multiple times)
  let _mapLibsPromise = null;
  function loadMapLibs() {
    if (_mapLibsPromise) return _mapLibsPromise;
    _mapLibsPromise = new Promise((resolve, reject) => {
      let loaded = 0;
      const done = () => { if (++loaded === 3) resolve(); };
      const fail = () => reject(new Error('Map libraries failed to load'));

      // CSS — added after styles.css so site rules keep winning
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'assets/leaflet/leaflet.css';
      css.onload = done;
      css.onerror = fail;
      document.head.appendChild(css);

      // leaflet.js and topojson in parallel (independent)
      ['assets/leaflet/leaflet.js', 'assets/js/topojson-client.min.js'].forEach(src => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = done;
        s.onerror = fail;
        document.head.appendChild(s);
      });
    });
    return _mapLibsPromise;
  }

  let _mapRenderGen = 0; // incremented on each renderMap call to cancel stale rAF callbacks

  function renderMap() {
    const app = $('#app');
    const places = state.data.places || [];
    const myGen = ++_mapRenderGen;
    const isIt = state.lang === 'it';

    const pageTitle = isIt ? 'Mappa accademica' : 'Academic Map';
    const pageIntro = isIt
      ? 'Luoghi che hanno fatto parte del mio percorso accademico.'
      : 'Places that have shaped my academic journey.';
    setPageMeta(pageTitle, pageIntro);

    const TYPE_ORDER    = ['conference', 'workshop', 'school', 'office']; // display order (chips, sections)
    const TYPE_PRIORITY = ['office', 'workshop', 'school', 'conference']; // marker dominant color priority
    const typeLabels = {
      all:        isIt ? 'Tutti'          : 'All',
      office:     isIt ? 'Luogo di lavoro': 'Workplace',
      workshop:   'Workshop',
      school:     'School',
      conference: isIt ? 'Conferenze'     : 'Conferences',
    };
    const typeColors = {
      office: '#059669', workshop: '#7c3aed', school: '#2563eb', conference: '#b85020',
    };

    // Place/country translations (IT only)
    const CITY_TR    = { 'Milan': 'Milano', 'London': 'Londra' };
    const COUNTRY_TR = { 'Italy': 'Italia', 'United Kingdom': 'Regno Unito' };
    const fmtCity    = (c) => isIt ? (CITY_TR[c]    || c) : c;
    const fmtCountry = (c) => isIt ? (COUNTRY_TR[c] || c) : c;
    const fmtPlaceName = (p) => `${fmtCity(p.city)}, ${fmtCountry(p.country)}`;

    // Role translations (IT)
    const ROLE_IT = { 'Speaker': 'relatore', 'Student': 'studente', 'Author': 'autore', 'Co-author': 'co-autore' };
    const fmtRole = (r) => isIt ? (ROLE_IT[r] || r) : r;

    // Date formatting: handles year-only ("2025") and ISO "YYYY-MM-DD"
    const fmtEventDate = (start, end) => {
      if (!start) return '';
      const loc = isIt ? 'it-IT' : 'en-GB';
      if (/^\d{4}$/.test(start)) {
        const toStr = (!end || end === 'present') ? (isIt ? 'oggi' : 'present') : end;
        return `${start} – ${toStr}`;
      }
      const parseD = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
      const sd = parseD(start);
      const fmtDay   = (d) => new Intl.DateTimeFormat(loc, { day: 'numeric' }).format(d);
      const fmtMonYr = (d) => fixSept(new Intl.DateTimeFormat(loc, { month: 'short', year: 'numeric' }).format(d).replace('.', ''));
      const fmtMon   = (d) => fixSept(new Intl.DateTimeFormat(loc, { month: 'short' }).format(d).replace('.', ''));
      if (!end || end === start) {
        return fixSept(new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' }).format(sd).replace('.', ''));
      }
      const ed = parseD(end);
      if (sd.getFullYear() === ed.getFullYear() && sd.getMonth() === ed.getMonth()) {
        return `${fmtDay(sd)}–${fmtDay(ed)} ${fmtMonYr(ed)}`;
      }
      if (sd.getFullYear() === ed.getFullYear()) {
        return `${fmtDay(sd)} ${fmtMon(sd)} – ${fmtDay(ed)} ${fmtMonYr(ed)}`;
      }
      return `${fmtDay(sd)} ${fmtMonYr(sd)} – ${fmtDay(ed)} ${fmtMonYr(ed)}`;
    };

    // Dominant type by fixed priority (independent of display order)
    const getDominantType = (events) => {
      for (const t of TYPE_PRIORITY) {
        if (events.some(e => e.type === t)) return t;
      }
      return events[0]?.type || 'conference';
    };

    // Event counts per type
    const typeCounts = { all: 0 };
    TYPE_ORDER.forEach(t => { typeCounts[t] = 0; });
    places.forEach(p => (p.events || []).forEach(ev => {
      typeCounts.all++;
      if (typeCounts[ev.type] !== undefined) typeCounts[ev.type]++;
    }));

    // Filter chips HTML
    const chipsHtml = ['all', ...TYPE_ORDER].map((type, i) => {
      const dot = type !== 'all'
        ? `<span class="map-filter-dot" style="background:${typeColors[type]}"></span>` : '';
      return `<button class="map-filter-chip${i === 0 ? ' map-filter-chip--active' : ''}" data-filter="${type}" aria-pressed="${i === 0 ? 'true' : 'false'}">${dot}${esc(typeLabels[type])} <span class="map-filter-count">${typeCounts[type] || 0}</span></button>`;
    }).join('');

    // List sections HTML
    const listHtml = TYPE_ORDER.map(type => {
      const rows = [];
      places.forEach((place, pi) => {
        (place.events || []).forEach(ev => {
          if (ev.type === type) rows.push({ place, pi, ev });
        });
      });
      if (!rows.length) return '';
      rows.sort((a, b) => (b.ev.start || '') > (a.ev.start || '') ? 1 : -1);

      const rowsHtml = rows.map(({ place, pi, ev }) => {
        const dateStr = fmtEventDate(ev.start || ev.date || '', ev.end || null);
        const placeName = fmtPlaceName(place);
        const sub = ev.type === 'office'
          ? [ev.title, ev.institution].filter(Boolean).join(' · ')
          : [ev.title, ev.role ? fmtRole(ev.role) : null].filter(Boolean).join(' · ');
        return `<div class="rs-row-item map-event-row" data-place="${pi}" role="button" tabindex="0"><div class="rs-row rs-row--map"><div class="rs-row-date">${esc(dateStr)}</div><div class="rs-row-main"><span class="rs-row-name">${esc(placeName)}</span><div class="rs-row-sub">${esc(sub)}</div></div></div></div>`;
      }).join('');

      return `<div class="map-list-section" data-type="${type}"><div class="rs-sec-header"><h2><span class="map-type-dot" style="background:${typeColors[type]}"></span>${esc(typeLabels[type])}</h2><span class="rs-sec-count">${rows.length}</span></div><div class="rs-list">${rowsHtml}</div></div>`;
    }).join('');

    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, pageIntro)}
      <section class="section">
        <div class="map-filters" role="toolbar" aria-label="${esc(isIt ? 'Filtra per tipo' : 'Filter by type')}">${chipsHtml}</div>
        <div id="academic-map"></div>
        <div class="map-list" id="map-list">${listHtml.trim() || `<p class="rs-empty">${isIt ? 'Nessun luogo.' : 'No places.'}</p>`}</div>
      </section>`;

    requestAnimationFrame(async () => {
      if (_mapRenderGen !== myGen) return;

      const container = document.getElementById('academic-map');
      if (!container) return;

      // H45.2: load Leaflet + topojson on demand; ignore error (fallback below)
      try { await loadMapLibs(); } catch (_) {}

      // User may have navigated away while libraries were loading
      if (_mapRenderGen !== myGen) return;

      if (typeof L === 'undefined' || typeof topojson === 'undefined') {
        container.innerHTML = '<p class="map-fallback">' +
          (isIt ? 'Mappa non disponibile.' : 'Map unavailable.') + '</p>';
        return;
      }

      const CARTO_KEY_PROD = 'cb1_5b61_1_90d5d5319619ecc514fc7b69'; // angelido.github.io
      const CARTO_KEY_DEV  = 'cb1_5b69_1_4bbd34b22c6364f0ae101a07'; // localhost / 127.0.0.1
      const CARTO_KEY = ['localhost', '127.0.0.1'].includes(location.hostname)
        ? CARTO_KEY_DEV : CARTO_KEY_PROD;

      const getThemePalette = () => {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        return {
          ocean:     isDark ? '#1e2d3d' : '#d4e8f4',
          land:      isDark ? '#2e2b27' : '#ede9e3',
          border:    isDark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.13)',
          tileStyle: isDark ? 'dark_all' : 'light_all',
        };
      };

      let palette = getThemePalette();

      const map = L.map(container, { zoomControl: true, attributionControl: true });

      // Dedicated pane below the tile pane (tilePane = 200) for the local fallback base
      map.createPane('localBase');
      map.getPane('localBase').style.zIndex = '150';
      map.getPane('localBase').style.pointerEvents = 'none';

      // Local GeoJSON base: created only when CARTO is absent or has failed
      let geoLayer = null;
      const addLocalBase = () => {
        if (geoLayer) return;
        fetch('assets/geo/countries-110m.json')
          .then(r => r.json())
          .then(topo => {
            palette = getThemePalette();
            const countries = topojson.feature(topo, topo.objects.countries);
            geoLayer = L.geoJSON(countries, {
              pane: 'localBase',
              style: { fillColor: palette.land, weight: 0.6, color: palette.border, fillOpacity: 1 },
              interactive: false,
            }).addTo(map);
            container.style.background = palette.ocean;
          })
          .catch(() => {});
      };

      if (!CARTO_KEY) {
        container.style.background = palette.ocean;
        addLocalBase();
      } else {
        container.style.background = palette.tileStyle === 'dark_all' ? '#0e0e0e' : '#d4dadc';
      }

      // CARTO tile layer: added only when key is set
      let tileLayer = null;
      const addTileLayer = (style) => {
        if (tileLayer) map.removeLayer(tileLayer);
        let errors = 0, loads = 0;
        tileLayer = L.tileLayer(
          `https://{s}.basemaps.cartocdn.com/rastertiles/${style}/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`,
          {
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
            subdomains: 'abcd',
            maxZoom: 19,
          }
        );
        tileLayer.on('tileload', () => { loads++; });
        tileLayer.on('tileerror', () => {
          errors++;
          if (errors >= 5 && loads === 0) {
            map.removeLayer(tileLayer);
            tileLayer = null;
            console.warn('[map] CARTO tiles failed — falling back to local map.');
            addLocalBase();
          }
        });
        tileLayer.addTo(map);
      };
      if (CARTO_KEY) addTileLayer(palette.tileStyle);

      // Marker icon: pin SVG with optional badge for multi-event places
      const makeIcon = (type, badge = 0) => {
        const c = typeColors[type] || '#6b7280';
        const badgeHtml = badge > 1
          ? `<span style="position:absolute;top:-4px;right:-5px;min-width:15px;height:15px;padding:0 2px;background:#1c1410;color:#fff;font-size:9px;line-height:15px;text-align:center;font-weight:700;border-radius:50%;box-sizing:border-box;">${badge}</span>`
          : '';
        return L.divIcon({
          className: '',
          html: `<div style="position:relative;display:inline-block;width:26px;height:34px;"><svg width="26" height="34" viewBox="0 0 26 34" xmlns="http://www.w3.org/2000/svg"><path d="M13 0C5.82 0 0 5.82 0 13C0 22.75 13 34 13 34C13 34 26 22.75 26 13C26 5.82 20.18 0 13 0Z" fill="${c}" stroke="rgba(255,255,255,.75)" stroke-width="1.5"/><circle cx="13" cy="12.5" r="5" fill="white" opacity="0.55"/></svg>${badgeHtml}</div>`,
          iconSize:    [26, 34],
          iconAnchor:  [13, 34],
          popupAnchor: [0, -36],
        });
      };

      // Popup HTML for a place
      const makePopup = (place) => {
        const evHtml = (place.events || []).map(ev => {
          const dateStr = fmtEventDate(ev.start || ev.date || '', ev.end || null);
          const roleLbl = ev.role ? fmtRole(ev.role) : null;
          return `<li class="map-popup-event">
            <span class="map-popup-badge" style="--badge-color:${typeColors[ev.type] || '#6b7280'}">${esc(typeLabels[ev.type] || ev.type)}</span>
            <div class="map-popup-title">${esc(ev.title)}</div>
            ${roleLbl ? `<div class="map-popup-meta">${esc(roleLbl)}${ev.institution ? ' &middot; ' + esc(ev.institution) : ''}</div>` : ''}
            ${!roleLbl && ev.institution ? `<div class="map-popup-meta">${esc(ev.institution)}</div>` : ''}
            ${ev.note ? `<div class="map-popup-note">${esc(ev.note)}</div>` : ''}
            ${dateStr ? `<div class="map-popup-date">${dateStr}</div>` : ''}
          </li>`;
        }).join('');
        return `<div class="map-popup"><div class="map-popup-city">${esc(fmtCity(place.city))}<span class="map-popup-country">, ${esc(fmtCountry(place.country))}</span></div><ul class="map-popup-events">${evHtml}</ul></div>`;
      };

      // Build marker objects (one per place)
      const markerObjects = places.map((place) => {
        const dominantType = getDominantType(place.events || []);
        const badge = (place.events || []).length;
        const marker = L.marker([place.lat, place.lng], { icon: makeIcon(dominantType, badge) });
        marker.bindPopup(makePopup(place), { maxWidth: 290, className: 'academic-popup' });
        marker.addTo(map);
        return { place, marker, dominantType };
      });

      // Filter: show/hide markers and list sections
      const applyFilter = (filter) => {
        $$('.map-filter-chip', app).forEach(btn => {
          const active = btn.dataset.filter === filter;
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
          btn.classList.toggle('map-filter-chip--active', active);
        });

        const visible = [];
        markerObjects.forEach(({ place, marker, dominantType }) => {
          const hasType = filter === 'all' || (place.events || []).some(e => e.type === filter);
          if (hasType) {
            const iconType = filter === 'all' ? dominantType : filter;
            const badge    = filter === 'all' ? (place.events || []).length : 0;
            marker.setIcon(makeIcon(iconType, badge));
            if (!map.hasLayer(marker)) marker.addTo(map);
            visible.push([place.lat, place.lng]);
          } else {
            if (map.hasLayer(marker)) map.removeLayer(marker);
          }
        });

        $$('.map-list-section', app).forEach(sec => {
          sec.hidden = !(filter === 'all' || sec.dataset.type === filter);
        });

        const reduced = prefersReducedMotion();
        if (visible.length === 1) {
          map.setView(visible[0], 6, { animate: !reduced });
        } else if (visible.length > 1) {
          map.fitBounds(L.latLngBounds(visible), { padding: [60, 60], animate: !reduced, duration: reduced ? 0 : 0.4 });
        }
      };

      // H42.6: shared handler for activating a map row (click + keyboard)
      const activateMapRow = (row) => {
        const pi    = Number(row.dataset.place);
        const place = places[pi];
        if (!place) return;
        const md = markerObjects[pi];
        if (md) {
          if (!map.hasLayer(md.marker)) md.marker.addTo(map);
          map.setView([place.lat, place.lng], 6, { animate: !prefersReducedMotion() });
          md.marker.openPopup();
        }
        if (window.innerWidth <= 900) {
          document.getElementById('academic-map')?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
        }
      };

      // Click delegation: filter chips + list rows
      app.addEventListener('click', (e) => {
        const chip = e.target.closest('.map-filter-chip');
        if (chip) { applyFilter(chip.dataset.filter); return; }

        const row = e.target.closest('.map-event-row');
        if (row) activateMapRow(row);
      });

      // H42.6: keyboard activation for map rows (Enter / Space)
      app.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const row = e.target.closest('.map-event-row');
        if (!row) return;
        e.preventDefault();
        activateMapRow(row);
      });

      // Initial fit
      if (places.length > 0) {
        const bounds = L.latLngBounds(places.map(p => [p.lat, p.lng]));
        map.fitBounds(bounds, { padding: [60, 60] });
      } else {
        map.setView([48, 10], 4);
      }

      // React to light/dark theme toggle while map is in the DOM
      const observer = new MutationObserver(() => {
        if (!document.getElementById('academic-map')) { observer.disconnect(); return; }
        palette = getThemePalette();
        if (geoLayer) {
          container.style.background = palette.ocean;
          geoLayer.setStyle({ fillColor: palette.land, color: palette.border });
        } else if (CARTO_KEY) {
          container.style.background = palette.tileStyle === 'dark_all' ? '#0e0e0e' : '#d4dadc';
        } else {
          container.style.background = palette.ocean;
        }
        if (CARTO_KEY) addTileLayer(palette.tileStyle);
      });
      observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    });
  }

  function renderCV() {
    const app  = $('#app');
    const isIt = state.lang === 'it';
    setPageMeta(
      'Curriculum Vitae',
      isIt ? 'Curriculum vitae di Angelo Nardone.' : 'Curriculum vitae of Angelo Nardone.'
    );

    const title  = state.i18n?.cv?.title || 'Curriculum Vitae';
    const intro  = state.i18n?.cv?.intro || '';
    const cvData = state.data.cv || {};
    const cvIt   = cvData.it || 'assets/pdf/cv-it.pdf';
    const cvEn   = cvData.en || 'assets/pdf/cv-en.pdf';

    // --- helpers ---
    const fmtIsoDate = (iso) => {
      if (!iso) return '';
      const [y, m, d] = iso.split('-').map(Number);
      const loc = isIt ? 'it-IT' : 'en-GB';
      return fixSept(new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(y, m - 1, d)).replace('.', ''));
    };
    const fmtEduPeriod = (from, to) => {
      const toStr = (!to || to === 'Present') ? (isIt ? 'oggi' : 'present') : to;
      return `${from} – ${toStr}`;
    };
    const fmtExpPeriod = (from, to) => {
      if (!from) return '';
      const loc = isIt ? 'it-IT' : 'en-GB';
      const parseYM = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 1); };
      const fmtMon = (d, yr) => fixSept(new Intl.DateTimeFormat(loc, yr ? { month: 'short', year: 'numeric' } : { month: 'short' }).format(d).replace('.', ''));
      const fd = parseYM(from);
      if (!to || to === 'present') return `${fmtMon(fd, true)} – ${isIt ? 'oggi' : 'present'}`;
      const td = parseYM(to);
      return fd.getFullYear() === td.getFullYear()
        ? `${fmtMon(fd, false)} – ${fmtMon(td, true)}`
        : `${fmtMon(fd, true)} – ${fmtMon(td, true)}`;
    };
    const parseLink = (mdLink) => {
      if (!mdLink) return { text: '', url: null };
      const m = mdLink.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
      return m ? { text: m[1], url: m[2] } : { text: mdLink, url: null };
    };

    const updatedStr = fmtIsoDate(cvData.lastUpdated);
    const openLbl     = isIt ? 'Apri' : 'Open';
    const dlLbl       = isIt ? 'Scarica' : 'Download';
    const updLbl      = isIt ? 'aggiornato il' : 'updated';
    const eduTitle    = isIt ? 'Formazione' : 'Education';
    const expTitle    = isIt ? 'Esperienza' : 'Experience';
    const skillsTitle = isIt ? 'Competenze tecniche' : 'Technical skills';
    const certTitle   = isIt ? 'Certificazioni' : 'Certifications';
    const thesisLbl   = isIt ? 'Tesi' : 'Thesis';
    const researchBoxTitle = isIt ? 'Ricerca' : 'Research';
    const researchMsg = isIt
      ? 'Pubblicazioni, talk, scuole e software sono nella pagina Ricerca.'
      : 'Publications, talks, schools and software are on the Research page.';
    const researchLinkLbl = isIt ? 'Vai a Ricerca →' : 'Go to Research →';

    // --- education helpers (H31.4) ---
    const extractEduAbbr = (type) => {
      const m = type.match(/\(([^)]+)\)/);
      return m ? m[1] : type;
    };
    const buildEduTitle = (type, title) => {
      const m = type.match(/^Laurea\s+(\S+)/i);
      if (m) return `Laurea ${m[1].toLowerCase()} in ${title}`;
      return title;
    };
    const eduTagClass = (abbr) => {
      if (abbr === 'Ph.D.') return 'rs-cv-type-phd';
      if (/^LM/i.test(abbr)) return 'rs-cv-type-msc';
      if (/^L-/i.test(abbr)) return 'rs-cv-type-bsc';
      return '';
    };
    const expTagClass = (type) => {
      const t = type.toLowerCase();
      if (t.includes('teaching') || t.includes('tutor')) return 'rs-cv-type-teaching';
      if (t.includes('research') || t.includes('borsa')) return 'rs-cv-type-research';
      return '';
    };

    // --- skill chip mapping (H31.3) ---
    const LANG_CHIP = {
      'C/C++': 'cpp', 'Python': 'python', 'Java': 'java', 'Rust': 'rust',
      'LaTeX': 'latex', 'Matlab': 'matlab', 'JavaScript': 'javascript',
      'OCaml': 'ocaml', 'R': 'r', 'HTML/CSS': 'html'
    };
    const skillChip = (item) => {
      const lang = LANG_CHIP[item];
      if (lang) return `<span class="rs-chip rs-chip--lang" data-lang="${lang}">${esc(item)}</span>`;
      return `<span class="rs-chip rs-chip--tool">${esc(item)}</span>`;
    };

    const iconOpen = `<svg viewBox="0 0 16 16" fill="none" width="13" height="13" aria-hidden="true"><path d="M6.5 2H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V8.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/><path d="M9 2h5v5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><line x1="14" y1="2" x2="8" y2="8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;
    const iconDl   = `<svg viewBox="0 0 16 16" fill="none" width="13" height="13" aria-hidden="true"><path d="M8 2v8m0 0-3-3m3 3 3-3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M2 11v2a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>`;

    // H31.5: left col = language label; title = "Curriculum Vitae"; sub = "PDF · updated date"; no EN/IT tag
    const cvRowHtml = (pdfPath, langLabel) => {
      const sub = updatedStr ? `PDF · ${updLbl} ${updatedStr}` : 'PDF';
      return `
        <div class="rs-row-item">
          <div class="rs-row rs-row--cv rs-row--cv-dl rs-row--no-hover">
            <div class="rs-row-date">${esc(langLabel)}</div>
            <div class="rs-row-main">
              <span class="rs-row-name">Curriculum Vitae</span>
              <div class="rs-row-sub">${sub}</div>
            </div>
            <div class="rs-cv-btns">
              <a class="rs-btn rs-btn--doc rs-btn--sm" href="${pdfPath}" target="_blank" rel="noopener">${iconOpen} ${openLbl}</a>
              <a class="rs-btn rs-btn--code rs-btn--sm" href="${pdfPath}" download>${iconDl} ${dlLbl}</a>
            </div>
          </div>
        </div>`;
    };

    const education = state.data.education || [];
    const eduHtml = education.map(e => {
      const abbr     = extractEduAbbr(e.type || '');
      const tagCls   = eduTagClass(abbr);
      const tagHtml  = tagCls ? `<span class="rs-news-kind ${tagCls}">${esc(abbr)}</span>` : '';
      const dispTitle = buildEduTitle(e.type || '', e.title || '');
      const sv = parseLink(e.supervisor);
      const svHtml = sv.url
        ? `<a class="inline-link" href="${sv.url}" target="_blank" rel="noopener">${esc(sv.text)}</a>`
        : esc(sv.text);
      const parts = [esc(e.institution)];
      if (sv.text) parts.push(svHtml);
      if (e.finalGrade) parts.push(esc(e.finalGrade));
      const sub = parts.join(' · ');
      const thesisHtml = e.thesis ? `<div class="rs-row-sub">${thesisLbl}: ${esc(e.thesis)}</div>` : '';
      return `
        <div class="rs-row-item">
          <div class="rs-row rs-row--cv rs-row--no-hover">
            <div class="rs-row-date">${esc(fmtEduPeriod(e.from, e.to))}</div>
            <div class="rs-row-main">
              <div class="rs-row-title">
                <span class="rs-row-name">${esc(dispTitle)}</span>
                ${tagHtml}
              </div>
              <div class="rs-row-sub">${sub}</div>
              ${thesisHtml}
            </div>
            <div></div>
          </div>
        </div>`;
    }).join('');

    const experience = state.data.experience || [];
    const expHtml = experience.map(e => {
      const tagCls  = expTagClass(e.type || '');
      const tagHtml = tagCls ? `<span class="rs-news-kind ${tagCls}">${esc(e.type)}</span>` : '';
      return `
        <div class="rs-row-item">
          <div class="rs-row rs-row--cv rs-row--no-hover">
            <div class="rs-row-date">${esc(fmtExpPeriod(e.from, e.to))}</div>
            <div class="rs-row-main">
              <div class="rs-row-title">
                <span class="rs-row-name">${esc(e.title)}</span>
                ${tagHtml}
              </div>
              <div class="rs-row-sub">${esc(e.company)}</div>
            </div>
            <div></div>
          </div>
        </div>`;
    }).join('');

    const skills = state.data.skills || [];
    const skillsHtml = skills.map(g => `
      <div class="rs-row-item">
        <div class="rs-row rs-row--cv rs-row--cv-skills rs-row--no-hover">
          <div class="rs-row-date">${esc(g.label)}</div>
          <div class="rs-row-main rs-cv-chips">
            ${(g.items || []).map(i => skillChip(i)).join('')}
          </div>
        </div>
      </div>`).join('');

    const certs = state.data.certifications || [];
    const certHtml = certs.map(c => `
      <div class="rs-row-item">
        <div class="rs-row rs-row--cv rs-row--no-hover">
          <div class="rs-row-date">${esc(String(c.year))}</div>
          <div class="rs-row-main">
            <span class="rs-row-name">${esc(c.title)}</span>
            <div class="rs-row-sub">${esc(c.issuer)}</div>
          </div>
          <div></div>
        </div>
      </div>`).join('');

    const secHtml = (titleStr, _count, listHtml) => `
      <section class="section cv-sec">
        <div class="rs-sec-header">
          <h2>${titleStr}</h2>
        </div>
        <div class="rs-list">${listHtml}</div>
      </section>`;

    app.innerHTML = `
      ${pageHeaderHTML(title, intro)}

      ${secHtml('Download', 2,
        cvRowHtml(cvEn, isIt ? 'inglese' : 'English') +
        cvRowHtml(cvIt, isIt ? 'italiano' : 'Italian')
      )}

      ${secHtml(eduTitle, education.length, eduHtml)}
      ${secHtml(expTitle, experience.length, expHtml)}
      ${skills.length ? secHtml(skillsTitle, skills.length, skillsHtml) : ''}
      ${certs.length  ? secHtml(certTitle,   certs.length,  certHtml)  : ''}

      <section class="section cv-research-box">
        <div class="cv-research-box-text">
          <strong>${researchBoxTitle}</strong>
          <p>${researchMsg}</p>
        </div>
        <a class="rs-btn rs-btn--doc" href="/research">${researchLinkLbl}</a>
      </section>
    `;
  }

  function renderPublications() {
    setPageMeta('Publications', 'Full list of academic publications by Angelo Nardone.');
    const app = $('#app');
    const pubs = state.data.publications.slice().sort((a, b) => (b.year || 0) - (a.year || 0));

    app.innerHTML = `
      <section class="section">
        <div class="row space-between">
          <h1 data-i18n="section.publications">Pubblicazioni</h1>
          <a class="btn btn-outline" href="/research">← <span data-i18n="action.back">Indietro</span></a>
        </div>

        <div class="toolbar">
          <input id="q" class="input" placeholder="${state.i18n?.publications?.searchPlaceholder || ''}" />
          <select id="yearSel" class="input">
            <option value="">${state.i18n?.publications?.allYears || ''}</option>
            ${Array.from(new Set(pubs.map((p) => p.year)))
              .sort((a, b) => b - a)
              .map((y) => `<option>${y}</option>`)
              .join('')}
          </select>
        </div>

        <div id="pubList" class="list"></div>
      </section>
    `;

    const render = (items) => {
      $('#pubList').innerHTML = items
        .map((p) => {
          const links = Array.isArray(p.links) ? p.links.filter((l) => l.url) : [];
          return `
            <article class="pub-card">
              <h3>${p.title}</h3>
              <div class="pub-meta">${p.authors || ''}</div>
              <div class="pub-meta">${[p.venueShort || p.venue, p.year].filter(Boolean).join(' · ')}</div>
              ${links.length ? `
                <div class="row">
                  ${links.map((l) => `<a class="btn btn-outline" href="${l.url}" target="_blank" rel="noopener">${l.label}</a>`).join('')}
                </div>
              ` : ''}
            </article>
          `;
        })
        .join('');
    };

    render(pubs);

    $('#q').addEventListener(
      'input',
      debounce(() => {
        filter();
      }, 180)
    );
    $('#yearSel').addEventListener('change', filter);

    function filter() {
      const q = $('#q').value.toLowerCase();
      const y = $('#yearSel').value;

      const res = pubs.filter(
        (p) =>
          (!y || String(p.year) === String(y)) &&
          (p.title?.toLowerCase().includes(q) ||
            p.authors?.toLowerCase().includes(q) ||
            p.venue?.toLowerCase().includes(q))
      );

      render(res);
    }
  }

  async function renderPrivacy() {
    const app = $('#app');
    const isIt = state.lang === 'it';
    const pageTitle = isIt ? 'Privacy' : 'Privacy Policy';
    setPageMeta(pageTitle, '');

    const mdPath = `data/privacy.${state.lang}.md`;

    let bodyHtml = '';
    let lede = '';
    try {
      const md = await fetch(mdPath).then(r => r.text());
      // H40.3: extract "Last updated" / "Ultimo aggiornamento" from the first paragraph
      const ledeMatch = md.match(/\*\*(?:Last updated|Ultimo aggiornamento)[^*]*\*\*[^\n]*/);
      if (ledeMatch) lede = ledeMatch[0].replace(/\*\*/g, '').trim();
      // Strip the leading h1 (first "# …" line) so pageHeaderHTML provides it
      const mdBody = md.replace(/^#[^\n]*\n+/, '').replace(/^\*\*(?:Last updated|Ultimo aggiornamento)[^\n]*\n+/, '');
      bodyHtml = (await renderMarkdown(mdBody)).bodyHtml;
    } catch (e) {
      bodyHtml = `<p class="pub-meta">${isIt
        ? 'Impossibile caricare la pagina privacy.'
        : 'Unable to load the privacy page.'}</p>`;
    }

    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, lede)}
      <section class="section privacy-page markdown-body">
        ${bodyHtml}
      </section>
    `;
    renderMath($('.section.privacy-page', app));
  }

  function renderNotFound() {
    setPageMeta('404 — Page Not Found', '');
    const t = state.i18n?.errors?.notFoundTitle || '404';
    const p = state.i18n?.errors?.notFoundText || 'Page not found.';
    $('#app').innerHTML = `<section class="section"><h1>${t}</h1><p>${p}</p></section>`;
  }


  /* =========================================================
     Boot: wire up topbar + router + initial theme/lang
  ========================================================== */
  async function boot() {
    setYear();

    // Theme: use saved theme if present, otherwise follow system preference
    const storedTheme = localStorage.getItem('theme');
    if (!storedTheme) {
      const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
      setTheme(prefersDark ? 'dark' : 'light');
    } else {
      setTheme(storedTheme);
    }

    // Theme toggle button
    $('#themeToggle')?.addEventListener('click', async () => {
      setTheme(state.theme === 'dark' ? 'light' : 'dark');
      onRouteChange(true); // H42.2: keep focus on the toggle button
    });

    // Load translations + data in parallel
    await Promise.all([loadI18n(), loadData()]);

    // Language inline switch (EN | IT)
    syncLangUI();
    updateActiveNavLinks();

    $$('.lang-inline').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        const newLang = e.currentTarget.dataset.lang;
        if (!newLang || newLang === state.lang) return;

        state.lang = newLang;
        localStorage.setItem('lang', newLang);

        await loadI18n();
        await loadData();

        onRouteChange(true); // H42.2: keep focus on the lang button
        syncLangUI();
      });
    });


    // More dropdown (H15)
    const moreBtn  = $('#moreBtn');
    const moreMenu = $('#moreMenu');

    const closeMore = () => {
      if (!moreMenu || moreMenu.hidden) return;
      moreMenu.hidden = true;
      moreBtn?.setAttribute('aria-expanded', 'false');
    };

    const openMore = () => {
      if (!moreMenu) return;
      moreMenu.hidden = false;
      moreBtn?.setAttribute('aria-expanded', 'true');
    };

    if (moreBtn && moreMenu) {
      moreBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isOpen = !moreMenu.hidden;
        isOpen ? closeMore() : openMore();
      });

      // keyboard navigation inside the menu
      moreBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openMore();
          moreMenu.querySelector('.nav-more-item')?.focus();
        }
      });

      moreMenu.addEventListener('keydown', (e) => {
        const items = [...$$('.nav-more-item', moreMenu)];
        const idx   = items.indexOf(document.activeElement);
        if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(idx+1, items.length-1)]?.focus(); }
        if (e.key === 'ArrowUp')   { e.preventDefault(); if (idx === 0) { closeMore(); moreBtn.focus(); } else items[idx-1]?.focus(); }
        if (e.key === 'Home')      { e.preventDefault(); items[0]?.focus(); }
        if (e.key === 'End')       { e.preventDefault(); items[items.length-1]?.focus(); }
        if (e.key === 'Escape')    { closeMore(); moreBtn.focus(); }
        if (e.key === 'Tab')       { closeMore(); }
      });

      // close on click outside
      document.addEventListener('click', (e) => {
        if (!moreMenu.hidden && !moreBtn.contains(e.target) && !moreMenu.contains(e.target)) {
          closeMore();
        }
      });

      // close on resize at/below hamburger breakpoint
      window.addEventListener('resize', () => {
        if (window.innerWidth <= 1040) closeMore();
      });
    }

    // Mobile nav (hamburger)
    const navToggle = $('#navToggle');
    const mobileNav = $('#mobileNav');

    // H42.4: helper to open/close mobile nav with inert + focus management
    const openMobileNav = () => {
      mobileNav.classList.add('open');
      mobileNav.inert = false;
      navToggle.setAttribute('aria-expanded', 'true');
      document.body.classList.add('nav-open');
      // move focus to first link in the drawer
      const firstLink = mobileNav.querySelector('.nav-item');
      if (firstLink) firstLink.focus();
    };
    const closeMobileNav = (returnFocus = true) => {
      mobileNav.classList.remove('open');
      mobileNav.inert = true;
      navToggle.setAttribute('aria-expanded', 'false');
      document.body.classList.remove('nav-open');
      if (returnFocus) navToggle.focus();
    };

    navToggle?.addEventListener('click', () => {
      const isOpen = !mobileNav.classList.contains('open');
      if (isOpen) openMobileNav(); else closeMobileNav();
    });

    // Esc closes the menu and returns focus to the hamburger button
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mobileNav.classList.contains('open')) {
        closeMobileNav();
      }
    });

    // Close mobile menu when a link is clicked (focus follows H42.2 route change)
    $$('#mobileNav .nav-item').forEach((link) => {
      link.addEventListener('click', () => {
        closeMobileNav(false); // focus will go to h1 via _manageFocus
      });
    });

    // Intercept in-page anchor clicks (e.g. citation links) to prevent SPA routing
    document.addEventListener('click', e => {
      const link = e.target.closest('a.cite-inline');
      if (!link) return;
      const href = link.getAttribute('href');
      if (href && href.startsWith('#')) {
        e.preventDefault();
        const target = document.getElementById(href.slice(1));
        if (target) target.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
      }
    });

    // H42.1: skip link — focus #app without touching the URL or the router
    document.addEventListener('click', (e) => {
      const a = e.target.closest('.skip-link');
      if (!a) return;
      e.preventDefault();
      const app = $('#app');
      if (app) app.focus({ preventScroll: false });
    });

    // SPA click interceptor: intercept internal path links, use pushState
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[href]');
      if (!a) return;
      const href = a.getAttribute('href');
      if (!href || !href.startsWith('/') || href.startsWith('//')) return;
      e.preventDefault();
      navigate(href);
    });

    // Route changes via browser back/forward
    window.addEventListener('popstate', () => {
      onRouteChange();
      if (mobileNav?.classList.contains('open')) closeMobileNav(false);
    });

    // If resized to desktop, ensure the mobile menu is closed
    window.addEventListener('resize', () => {
      if (window.innerWidth > 1040 && mobileNav?.classList.contains('open')) {
        closeMobileNav(false);
      }
    });

    document.addEventListener('click', (e) => {
      if (!document.body.classList.contains('nav-open')) return;

      const clickedInsideDrawer = mobileNav.contains(e.target);
      const clickedToggle = navToggle.contains(e.target);

      if (!clickedInsideDrawer && !clickedToggle) {
        mobileNav.classList.remove('open');
        mobileNav.setAttribute('aria-hidden', 'true');
        navToggle.setAttribute('aria-expanded', 'false');
        document.body.classList.remove('nav-open');
      }
    });

    // Copy-to-clipboard for code blocks (event delegation, CSP-safe)
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('.code-block-copy');
      if (!btn) return;
      const codeEl = btn.closest('.code-block')?.querySelector('code');
      if (!codeEl) return;
      navigator.clipboard.writeText(codeEl.innerText).then(() => {
        btn.classList.add('copied');
        setTimeout(() => btn.classList.remove('copied'), 1800);
      });
    });


    // Initial render
    onRouteChange();
  }

  boot();

  // Seasonal snow (temporary): to remove it, delete these lines and assets/snow/
  document.head.appendChild(Object.assign(document.createElement('script'), { src: 'assets/snow/snow.js' }));
})();