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

  async function highlightCodeWithShiki(code, lang) {
    if (!window.shikiCodeToHtml && window._shikiReady) {
      await window._shikiReady;
    }
    const shiki = window.shikiCodeToHtml;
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

    state.data = { profile, posts, education, experience, publications, topics, talks, projects, schools, social, cv, places };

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
      history.replaceState(null, null, '/about#path');
      updateActiveNavLinks();
      await renderAbout();
    },
    '/cv': renderCV,
    '/map': renderMap,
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
    const navPath = path.startsWith('/posts/') ? '/posts' : path;

    $$('.nav-item[data-route]').forEach((link) => {
      link.classList.toggle('active', navPath === link.dataset.route);
    });
  }

  function navigate(href) {
    if (href !== location.pathname) history.pushState({}, '', href);
    onRouteChange();
  }

  function onRouteChange() {
    const path = parsePath();

    // Run any page-specific cleanup registered by the previous route
    $('#app')?._resCleanup?.();

    // Dynamic post route: /posts/<id>
    if (path.startsWith('/posts/') && path.split('/').length >= 3) {
      const postId = decodeURIComponent(path.split('/')[2] || '');
      renderPostDetail(postId);
      updateActiveNavLinks();
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    const view = routes[path] || renderNotFound;

    view();
    updateActiveNavLinks();
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
    md = md.replace(/\\begin\{(equation\*?|align\*?|gather\*?|multline\*?|split)\}([\s\S]*?)\\end\{\1\}/g, (match, env, inner) => {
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

  async function renderMarkdown(md) {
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
    };
    const counters = {};
    const blocks = [];

    md = await replaceAsync(md, /:::(\w+)(?:\[([^\]]*)\])?\s*\n([\s\S]*?)\n:::/g,
      async (_, type, name, content) => {
        const key = type.toLowerCase();
        const info = TYPES[key];
        if (!info) return _;
        const lang = state.lang === 'it' ? 'it' : 'en';
        let label = info[lang];
        if (!info.noNum) {
          counters[key] = (counters[key] || 0) + 1;
          label += ` ${counters[key]}`;
        }
        if (name) label += ` (${name})`;

        let inner = await renderMarkdownFragment(content.trim());
        const labelHtml = info.style === 'proof'
          ? `<em class="theorem-label">${label}.</em>&ensp;`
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
          svgText = svgText.replace('<svg ', '<svg class="post-html-figure__svg" ');
          svgText = svgText.replace(/(<svg[^>]*>)/, '$1<rect width="100%" height="100%" class="post-html-figure__bg"/>');
          media = svgText;
        } catch {
          media = `<img src="${src}" alt="${safeTitle}" class="post-html-figure__img">`;
        }
      } else if (isImg) {
        media = `<img src="${src}" alt="${safeTitle}" class="post-html-figure__img">`;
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

  // Capitalize first letter -> "Feb 2026", "Giu 2026"
  s = s.charAt(0).toUpperCase() + s.slice(1);

  return s;
}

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

        target.scrollIntoView({
          behavior: 'smooth',
          block: 'start'
        });

        // Compensate the fixed topbar after scrollIntoView
        setTimeout(() => {
          window.scrollBy({
            top: -96,
            behavior: 'instant'
          });
        }, 40);

        // Release observer lock shortly after the jump
        setTimeout(() => {
          tocClickLock = false;
        }, 450);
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
        <img src="assets/svg/${item.icon}" alt="${item.label}">
      </a>
    `;
  }

  function pageHeaderHTML(title, intro) {
    return `
      <section class="section section-head">
        <h1>${title}</h1>
        ${intro ? `<p class="page-intro">${intro}</p>` : ``}
      </section>
    `;
  }


  /* =========================================================
     Page meta helpers
  ========================================================== */
  function setPageMeta(title, description) {
    const siteName = 'Angelo Nardone';
    const fullTitle = title ? `${title} — ${siteName}` : siteName;
    document.title = fullTitle;
    const set = (sel, val) => { const el = document.querySelector(sel); if (el) el.setAttribute('content', val); };
    set('meta[name="description"]',        description || '');
    set('meta[property="og:title"]',       fullTitle);
    set('meta[property="og:description"]', description || '');
    set('meta[property="og:url"]',         location.href);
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
     Views
  ========================================================== */
  function renderAcademicHome() {
    const { profile } = state.data;
    const app = $('#app');
    setPageMeta(null, state.lang === 'it'
      ? 'Dottorando in Informatica all\'Università di Pisa. Compressione lossless, algoritmi su stringhe e Large Language Models.'
      : 'PhD Student in Computer Science at the University of Pisa. Lossless compression, string algorithms and Large Language Models.');

    // Latest post (first by date desc)
    const posts = (state.data.posts || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    const latest = posts[0] || null;

    // Singolare: "Ultimo post" / "Latest post"
    const latestTitle = state.i18n?.home?.latestTitle || (state.lang === 'it' ? 'Ultimo post' : 'Latest post');

    const formatPostDate = (iso) => {
      if (!iso) return '';
      const d = new Date(iso + 'T00:00:00');
      return isNaN(d.getTime())
        ? iso
        : d.toLocaleDateString(state.lang === 'it' ? 'it-IT' : 'en-GB', { year: 'numeric', month: 'short', day: '2-digit' });
    };

    const dateStr = latest?.date ? formatPostDate(latest.date) : '';

    const line1 = state.lang === 'it'
      ? `👨🏻‍🎓 Dottorando in Informatica presso ${profile?.university || 'Università di Pisa'}`
      : `👨🏻‍🎓 PhD Student in Computer Science at ${profile?.university || 'University of Pisa'}`;

    const line2 = state.lang === 'it'
      ? `📌 Stanza 304, ${profile?.department || 'Dipartimento di Informatica'}`
      : `📌 Room 304, ${profile?.department || 'Department of Computer Science'}`;

    app.innerHTML = `
      <section class="home-simple">
        <div class="home-simple-head">
          <div class="home-simple-avatar">
            <img src="assets/img/personal.jpg" alt="Foto profilo di ${profile?.name || 'Angelo Nardone'}" />
          </div>

          <h1 class="home-simple-name">${profile?.name || 'Angelo Nardone'}</h1>

          <div class="home-simple-lines">
            <div class="home-simple-line">${renderInlineMD(line1)}</div>
            <div class="home-simple-line">${renderInlineMD(line2)}</div>
          </div>

          <div class="home-social">
            ${(state.data.social || []).map((s) => socialIcon(s, { mono: true })).join('')}
          </div>
        </div>

        <section class="home-latest">
          <div class="home-latest-title">${latestTitle}</div>

          ${latest ? `
            <a class="home-latest-card" href="/posts/${encodeURIComponent(latest.id)}" aria-label="${latest.title || ''}">
              ${latest.title ? `<div class="home-latest-posttitle">${latest.title}</div>` : ''}
              ${latest.abstract ? `<div class="home-latest-abstract">${latest.abstract}</div>` : ''}
              ${(latest.tags||[]).length ? `
                <div class="home-latest-tags">
                  <span class="home-latest-tags-label">${state.lang === 'it' ? 'Tag:' : 'Tags:'}</span>
                  ${latest.tags.map(t => `<span class="tag">${t}</span>`).join('')}
                </div>
              ` : ''}
              ${dateStr ? `<div class="home-latest-meta">
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <rect x="1" y="3" width="14" height="12" rx="2" stroke="currentColor" stroke-width="1.4"/>
                  <line x1="1" y1="7" x2="15" y2="7" stroke="currentColor" stroke-width="1.4"/>
                  <line x1="5" y1="1" x2="5" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                  <line x1="11" y1="1" x2="11" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                </svg>
                ${dateStr}
              </div>` : ''}
            </a>
          ` : `
            <div class="pub-meta">${state.lang === 'it' ? 'Nessun post disponibile.' : 'No posts available.'}</div>
          `}
        </section>
      </section>
    `;
  }

  async function renderAbout() {
    const app = $('#app');
    const isIt = state.lang === 'it';

    setPageMeta(
      isIt ? 'Chi sono' : 'About me',
      isIt ? 'Informazioni su Angelo Nardone: formazione, interessi di ricerca e contatti.'
           : 'About Angelo Nardone: background, research interests and contact information.'
    );

    const pageTitle  = state.i18n?.aboutPage?.title    || (isIt ? 'Chi sono' : 'About me');
    const intro      = state.i18n?.aboutPage?.intro     || '';
    const pathTitle  = state.i18n?.aboutPage?.pathTitle || (isIt ? 'Formazione ed esperienza' : 'Education and experience');

    const mdPath = `data/about_me.${state.lang}.md`;
    let bodyHtml = '';
    try {
      const md = await fetch(mdPath).then(r => r.text());
      bodyHtml = (await renderMarkdown(md)).bodyHtml;
    } catch (e) {
      bodyHtml = `<p class="pub-meta">${isIt ? 'Impossibile caricare la pagina About me.' : 'Unable to load the About me page.'}</p>`;
    }

    // --- build timeline ---
    const ongoingLabel = isIt ? 'in corso' : 'ongoing';
    const sortByToDesc = (a, b) => (b.to || '9999').localeCompare(a.to || '9999');
    const eduItems = (state.data.education  || []).slice().sort(sortByToDesc);
    const expItems = (state.data.experience || []).slice().sort(sortByToDesc);

    // merge education (kind=edu) + experience (kind=exp), sort by `to` desc
    const allItems = [
      ...eduItems.map(x => ({ ...x, _kind: 'edu' })),
      ...expItems.map(x => ({ ...x, _kind: 'exp' })),
    ].sort(sortByToDesc);

    const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

    const monthShort = (ym) => {
      const d = new Date(`${ym}-01`);
      return isNaN(d) ? ym : d.toLocaleDateString(isIt ? 'it-IT' : 'en-GB', { month: 'short' });
    };
    const formatPeriod = (from, to) => {
      const isOngo = !to || to === 'Present' || to === 'present';
      const nowLabel = isIt ? 'in corso' : 'ongoing';
      if (from && from.length === 7 && from[4] === '-') {
        // YYYY-MM format (experience)
        const fMon = monthShort(from);
        const fromY = from.slice(0, 4);
        if (isOngo) return `${fMon} ${fromY} –\n${nowLabel}`;
        const tMon = monthShort(to);
        const toY  = to.slice(0, 4);
        if (fromY === toY) return `${fMon} – ${tMon}\n${fromY}`;
        return `${fMon} ${fromY} –\n${tMon} ${toY}`;
      }
      // year-only format (education)
      const fromY = String(from || '').slice(0, 4);
      const toY   = isOngo ? nowLabel : String(to || '').slice(0, 4);
      if (!fromY) return toY;
      if (fromY === toY) return fromY;
      return `${fromY} –\n${toY}`;
    };

    const timelineItem = (x) => {
      const kind   = x._kind;
      const period = formatPeriod(x.from, x.to);
      const inst   = esc(x.institution || x.company || '');
      const city   = esc(x.city || '');
      const tag    = esc(x.type || (kind === 'edu' ? (isIt ? 'Formazione' : 'Education') : (isIt ? 'Esperienza' : 'Experience')));
      const topic  = x.topic     ? `<p class="path-tl-detail"><em>${esc(x.topic)}</em></p>` : '';
      const grade  = x.finalGrade ? `<p class="path-tl-detail"><strong>${esc(isIt ? 'Voto: ' : 'Grade: ')}</strong>${esc(x.finalGrade)}</p>` : '';
      const thesis = x.thesis    ? `<p class="path-tl-detail"><em>${esc(isIt ? 'Tesi: ' : 'Thesis: ')}${esc(x.thesis)}</em></p>` : '';
      const sup    = x.supervisor ? `<p class="path-tl-detail">${esc(isIt ? 'Supervisore: ' : 'Supervisor: ')}${renderInlineMD(x.supervisor)}</p>` : '';

      return `<li class="path-tl-item path-tl-item--${kind}">
        <div class="path-tl-period">${esc(period)}</div>
        <div class="path-tl-dot"></div>
        <div class="path-tl-content">
          <span class="path-tl-tag path-tl-tag--${kind}">${tag}</span>
          <p class="path-tl-title">${esc(x.title || '')}</p>
          ${inst ? `<p class="path-tl-sub">${inst}${city ? ' · ' + city : ''}</p>` : ''}
          ${topic}${grade}${thesis}${sup}
        </div>
      </li>`;
    };

    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, intro)}
      <section class="section aboutme markdown-body">
        ${bodyHtml}
      </section>
      <section class="section" id="path">
        <h2 class="path-section-title">${esc(pathTitle)}</h2>
        <ul class="path-tl">
          ${allItems.map(timelineItem).join('')}
        </ul>
      </section>
    `;

    renderMath($('.section.aboutme', app));

    // scroll to #path if URL says so
    if (location.hash === '#path') {
      requestAnimationFrame(() => {
        document.getElementById('path')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    }
  }

  function formatPostDate(iso) {
    // ISO YYYY-MM-DD -> locale
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    return isNaN(d.getTime()) ? iso : d.toLocaleDateString(state.lang === 'it' ? 'it-IT' : 'en-GB', {
      year: 'numeric', month: 'short', day: '2-digit'
    });
  }

  function collectAllTags(posts) {
    const set = new Set();
    (posts || []).forEach(p => (p.tags || []).forEach(t => set.add(String(t))));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }

  function renderPosts() {
    const app = $('#app');
    setPageMeta(
      state.lang === 'it' ? 'Post' : 'Posts',
      state.lang === 'it'
        ? 'Note tecniche, resoconti di conferenze e articoli di divulgazione sulla compressione dati e gli algoritmi.'
        : 'Technical notes, conference reports and explainers on data compression and algorithms.'
    );

    const POSTS_PER_PAGE = 5;

    const pageTitle = state.i18n?.postsPage?.title || 'Posts';
    const intro = state.i18n?.postsPage?.intro || '';
    const filterLabel = state.i18n?.postsPage?.filterByTag || (state.lang === 'it' ? 'Filtra per tag' : 'Filter by tag');
    const allTagsLabel = state.i18n?.postsPage?.allTags || (state.lang === 'it' ? 'Tutti' : 'All');
    const emptyLabel = state.i18n?.postsPage?.noItems || (state.lang === 'it' ? 'Nessun post trovato.' : 'No posts found.');
    const minReadLabel = state.lang === 'it' ? 'min di lettura' : 'min read';
    const tagsLabel = state.lang === 'it' ? 'Tag:' : 'Tags:';

    const posts = (state.data.posts || []).slice().sort((a, b) => (b.date || '').localeCompare(a.date || ''));

    const allTags = collectAllTags(posts);

    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, intro)}

      <section class="section posts-section">
        <div class="posts-list-header">
          <div class="posts-list-header-row">
            <span class="posts-count" id="postsCount"></span>
            <div class="posts-filter">
              <button class="filter-toggle" id="filterToggle" aria-expanded="false">
                <svg class="filter-toggle-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true" width="13" height="13">
                  <line x1="2" y1="4" x2="14" y2="4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                  <line x1="4" y1="8" x2="12" y2="8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                  <line x1="6" y1="12" x2="10" y2="12" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                </svg>
                <span class="filter-toggle-text">${filterLabel}</span>
                <span class="filter-toggle-sep">·</span>
                <span class="filter-toggle-value" id="filterValue">${allTagsLabel}</span>
                <svg class="filter-toggle-chevron" viewBox="0 0 16 16" fill="none" aria-hidden="true" width="12" height="12">
                  <polyline points="4,6 8,10 12,6" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
              </button>
            </div>
          </div>
          <div class="tag-chips" id="tagChips">
            <button class="tag-chip tag-chip--active" data-tag="">${allTagsLabel}</button>
            ${allTags.map(t => `<button class="tag-chip" data-tag="${t}">${t}</button>`).join('')}
          </div>
        </div>
        <div id="postsList"></div>
      </section>

      <div class="posts-pagination" id="postsPagination"></div>
    `;

    const listEl = $('#postsList');
    const paginationEl = $('#postsPagination');

    let currentPage = 1;
    let currentItems = posts;

    const renderPage = (items, page, readingMinutes = {}) => {
      const total = items.length;
      const totalPages = Math.ceil(total / POSTS_PER_PAGE);
      const start = (page - 1) * POSTS_PER_PAGE;
      const slice = items.slice(start, start + POSTS_PER_PAGE);

      listEl.innerHTML = total
        ? slice.map((p, idx) => {
            const dateStr = formatPostDate(p.date);
            const tags = Array.isArray(p.tags) ? p.tags : [];
            const mins = readingMinutes[p.id] || 1;
            const isLast = idx === slice.length - 1;

            const href = `/posts/${encodeURIComponent(p.id)}`;

            return `
              <article class="post-flat-item${isLast ? ' post-flat-item--last' : ''}${p.image ? ' post-flat-item--hasimg' : ''}"
                       role="link"
                       tabindex="0"
                       aria-label="${p.title || ''}">

                <div class="post-flat-inner">
                  <div class="post-flat-content">
                    <a class="post-flat-link" href="${href}" tabindex="-1" aria-hidden="true">
                      ${p.title ? `<h2 class="post-flat-title">${p.title}</h2>` : ''}
                    </a>

                    ${p.abstract ? `<p class="post-flat-abstract">${p.abstract}</p>` : ''}

                    ${tags.length ? `
                      <div class="post-flat-tags">
                        <span class="post-flat-tags-label">${tagsLabel}</span>
                        ${tags.map(t => `<span class="tag">${t}</span>`).join('')}
                      </div>
                    ` : ''}

                    <div class="post-flat-meta">
                      ${dateStr ? `<span class="post-flat-date">
                        <svg class="post-flat-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <rect x="1" y="3" width="14" height="12" rx="2" stroke="currentColor" stroke-width="1.4"/>
                          <line x1="1" y1="7" x2="15" y2="7" stroke="currentColor" stroke-width="1.4"/>
                          <line x1="5" y1="1" x2="5" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                          <line x1="11" y1="1" x2="11" y2="5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                        </svg>
                        ${dateStr}
                      </span>` : ''}
                      <span class="post-flat-readtime">
                        <svg class="post-flat-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                          <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4"/>
                          <line x1="8" y1="5" x2="8" y2="8.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                          <line x1="8" y1="8.5" x2="10.5" y2="10.5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>
                        </svg>
                        ${mins} ${minReadLabel}
                      </span>
                    </div>
                  </div>

                  ${p.image ? `
                    <div class="post-flat-thumb">
                      <img src="${p.image}" alt="${p.title || ''}" loading="lazy" />
                    </div>
                  ` : ''}
                </div>
              </article>
            `;
          }).join('')
        : `<p class="pub-meta">${emptyLabel}</p>`;

      const countEl = $('#postsCount');
      if (countEl) countEl.textContent = `${total} ${total === 1 ? 'post' : 'posts'}`;

      // Pagination
      if (totalPages > 1) {
        const prevDisabled = page <= 1;
        const nextDisabled = page >= totalPages;

        // Build page numbers: always show up to 5 pages around current
        const pageNums = [];
        for (let i = 1; i <= totalPages; i++) pageNums.push(i);

        paginationEl.innerHTML = `
          <nav class="pagination" aria-label="Paginazione post">
            <button class="pagination-btn" data-page="${page - 1}" ${prevDisabled ? 'disabled aria-disabled="true"' : ''} aria-label="Pagina precedente">
              &lsaquo;
            </button>
            ${pageNums.map(n => `
              <button class="pagination-btn${n === page ? ' pagination-btn--active' : ''}" data-page="${n}" aria-label="Pagina ${n}" ${n === page ? 'aria-current="page"' : ''}>
                ${n}
              </button>
            `).join('')}
            <button class="pagination-btn" data-page="${page + 1}" ${nextDisabled ? 'disabled aria-disabled="true"' : ''} aria-label="Pagina successiva">
              &rsaquo;
            </button>
          </nav>
        `;

        $$('.pagination-btn', paginationEl).forEach(btn => {
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            currentPage = parseInt(btn.dataset.page, 10);
            renderPage(currentItems, currentPage);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          });
        });
      } else {
        paginationEl.innerHTML = '';
      }
    };

    const activeTags = new Set();

    const applyFilter = () => {
      currentItems = activeTags.size === 0
        ? posts
        : posts.filter(p => (p.tags || []).some(t => activeTags.has(String(t))));
      currentPage = 1;
      renderPage(currentItems, currentPage, readingMinutes);
    };

    const filterToggleEl = $('#filterToggle');
    const tagChipsEl = $('#tagChips');
    const filterValueEl = $('#filterValue');

    const updateToggleLabel = () => {
      if (activeTags.size === 0) {
        filterValueEl.textContent = allTagsLabel;
      } else if (activeTags.size === 1) {
        filterValueEl.textContent = [...activeTags][0];
      } else {
        filterValueEl.textContent = `${activeTags.size} tags`;
      }
    };

    filterToggleEl.addEventListener('click', () => {
      const isOpen = tagChipsEl.classList.contains('is-open');
      tagChipsEl.classList.toggle('is-open', !isOpen);
      filterToggleEl.setAttribute('aria-expanded', String(!isOpen));
    });

    tagChipsEl.addEventListener('click', e => {
      const chip = e.target.closest('.tag-chip');
      if (!chip) return;
      const tag = chip.dataset.tag || '';

      if (tag === '') {
        activeTags.clear();
        $$('.tag-chip', tagChipsEl).forEach(c => c.classList.toggle('tag-chip--active', c.dataset.tag === ''));
        tagChipsEl.classList.remove('is-open');
        filterToggleEl.setAttribute('aria-expanded', 'false');
      } else {
        if (activeTags.has(tag)) {
          activeTags.delete(tag);
        } else {
          activeTags.add(tag);
        }
        const allChip = tagChipsEl.querySelector('[data-tag=""]');
        if (allChip) allChip.classList.toggle('tag-chip--active', activeTags.size === 0);
        chip.classList.toggle('tag-chip--active', activeTags.has(tag));
      }

      updateToggleLabel();
      applyFilter();
    });

    // Fetch all markdown files in parallel to compute real reading times
    const readingMinutes = {};
    Promise.all(
      posts.map(p => {
        const mdPath = p.content || p.contentPath || '';
        if (!mdPath || !/\.md$/i.test(mdPath)) return Promise.resolve({ id: p.id, mins: 1 });
        return fetch(mdPath)
          .then(r => r.text())
          .then(text => {
            const words = text.trim().split(/\s+/).filter(Boolean).length;

            const baseMinutes = Math.max(1, Math.round(words / 200));
            return { id: p.id, mins: baseMinutes + 1 };
          })
          .catch(() => ({ id: p.id, mins: 1 }));
      })
    ).then(results => {
      results.forEach(r => { readingMinutes[r.id] = r.mins; });
      renderPage(currentItems, currentPage, readingMinutes);
    });

    // Initial render with placeholder (1 min) until fetch completes
    renderPage(posts, currentPage, readingMinutes);
  }

  async function renderPostDetail(postId) {
    const app = $('#app');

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
    const minReadLabel = state.lang === 'it' ? 'min di lettura' : 'min read';

    const authorName = (state.data.profile || {}).name || '';
    const printLabel = state.lang === 'it' ? 'Stampa / PDF' : 'Print / PDF';
    const keywordsLabel = state.lang === 'it' ? 'Parole chiave' : 'Keywords';

    // Related posts
    const relatedIds = Array.isArray(p.related) ? p.related : [];
    const relatedPosts = relatedIds.map(id => posts.find(x => String(x.id) === String(id))).filter(Boolean);
    const seeAlsoLabel = state.lang === 'it' ? 'Vedi anche' : 'See also';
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

    app.innerHTML = `
    <section class="section post-shell">
      ${showTOC ? `<aside class="post-toc" aria-hidden="false"></aside>` : ``}

      <div class="post-page">

        <div class="post-page-header">
          ${p.title ? `<h1 class="post-page-title">${p.title}</h1>` : ''}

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
              ${tags.map(t => `<span class="tag">${t}</span>`).join('')}
            </div>
          ` : ''}
        </div>

        <hr class="post-page-divider" />

        ${(!isMarkdown && p.image) ? `
          <figure class="post-page-figure">
            <img class="post-page-img" src="${p.image}" alt="${p.title || ''}">
          </figure>
        ` : ''}

        <div class="post-page-body markdown-body">
          ${bodyHtml}
        </div>

        ${refsHtml}

        ${relatedHTML}

        <div class="post-page-footer">
          <a href="/posts" class="post-back-link">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true" width="14" height="14">
              <line x1="13" y1="8" x2="3" y2="8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
              <polyline points="7,4 3,8 7,12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
            </svg>
            ${state.lang === 'it' ? 'Torna ai post' : 'Back to posts'}
          </a>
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
      </section>    
    `;
    renderMath($('.post-page-body', app));
    if (showTOC) {
      setupPostTOC(app);
    }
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
    const projects = state.data.projects || [];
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
      if (CODE_SET.has(l))  return ' res-btn--code';
      if (EVENT_SET.has(l)) return ' res-btn--event';
      if (DOC_SET.has(l))   return ' res-btn--doc';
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

    // C36: flat topic chip — always full label, always grey .res-topic-chip; must be before pubHtml/eventHtml/projHtml
    const topicChipHtml = (key) => {
      const t = taxonomy.find(x => x.key === key);
      const lbl = t ? esc(t.label) : esc(key);
      return `<span class="res-topic-chip">${lbl}</span>`;
    };
    // C36: keyword chip (yellow) — same as today
    const kwChipHtml = (kw, kwTitle) =>
      `<span class="res-kw-chip" title="${escAttr(kwTitle)}" aria-label="${escAttr(kwTitle)}: ${escAttr(kw)}">${esc(kw)}</span>`;

    // pub HTML (C5: button kinds; C7: deduplicated meta)
    const pubHtml = (p, globalIdx) => {
      // meta row: year · venue · arXiv ID or publisher+pages (C7: deduplicated; pending: arXiv for preprints)
      const venueDisplay = p.venueShort || '';
      const arxivLM  = (p.links||[]).find(l => l.url?.includes('arxiv.org/abs/'));
      const arxivIdM = arxivLM ? arxivLM.url.split('/abs/')[1] : null;
      const pubPart  = [p.publisher, p.pages ? `pp. ${p.pages}` : null].filter(Boolean).join(', ');
      const metaVenue = venueDisplay || (['preprint'].includes((p.status||'').toLowerCase()) ? 'Preprint' : '');
      const metaExtra = (!venueDisplay && arxivIdM) ? `arXiv:${arxivIdM}` : (pubPart || null);
      const metaParts = [p.year, metaVenue, metaExtra].filter(Boolean).join(' · ');
      const kwTitle    = isIt ? 'Parola chiave (usata dalla ricerca)' : 'Keyword (used by search)';
      // C36: topics in file order; keywords alphabetical
      const sortedTopics = [...(p.topics||[])].sort((a, b) => {
        const ia = taxonomy.findIndex(x => x.key === a), ib = taxonomy.findIndex(x => x.key === b);
        return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib);
      });
      const topicChips = sortedTopics.map(k => topicChipHtml(k)).join('');
      const kwChips    = [...(p.keywords||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'}))
        .map(k => kwChipHtml(k, kwTitle)).join('');
      const links      = (p.links||[]).filter(l => l.url);
      const linkBtns   = links.map(l => `<a class="res-btn${btnKind(l.label)}" href="${escAttr(l.url)}" target="_blank" rel="noopener">${esc(l.label)}</a>`).join('');
      const citeMenu   = `<div class="res-cite-wrap" data-idx="${globalIdx}">
        <button class="res-btn res-btn--action res-btn--cite" aria-expanded="false" aria-haspopup="menu" type="button">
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
        ? `<button class="res-btn res-btn--action res-btn--abstract" aria-expanded="false" type="button">${esc(abstractLbl)}</button>` : '';

      return `<li class="res-pub" data-pub-idx="${globalIdx}" data-res-id="pub-${globalIdx}" data-topics='${JSON.stringify(p.topics||[])}'>
        ${metaParts ? `<div class="pub-meta res-pub-meta-line">${esc(metaParts)}</div>` : ''}
        ${reviewBadge(p.status)}
        <h3 class="res-pub-title" lang="en" data-orig-title="${escAttr(p.title)}">${esc(p.title)}</h3>
        <div class="res-pub-authors pub-meta">${formatAuthors(p.authors)}</div>
        ${(topicChips||kwChips) ? `<div class="res-pub-tags">${topicChips}${(topicChips && kwChips) ? '<span class="res-tag-sep" aria-hidden="true"></span>' : ''}${kwChips}</div>` : ''}
        <div class="res-pub-buttons">${linkBtns}${citeMenu}${absBtn}</div>
        ${p.abstract ? `<div class="res-pub-abstract" hidden lang="en"><p>${esc(p.abstract)}</p></div>` : ''}
        <div class="res-cite-feedback" aria-live="polite" aria-atomic="true"></div>
      </li>`;
    };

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
        if (!isNaN(d)) return d.toLocaleDateString(isIt ? 'it-IT' : 'en-GB', { month: 'short', year: 'numeric' });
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
      const typeTag  = ev.type ? `<span class="res-ts-badge"${kindKey ? ` data-kind="${kindKey}"` : ''}>${esc(ev.type)}</span>` : '';
      const roleKey  = (ev.role || '').toLowerCase().includes('speaker') || (ev.role || '').toLowerCase().includes('relatore') ? 'speaker'
                     : (ev.role || '').toLowerCase().includes('student') || (ev.role || '').toLowerCase().includes('studente') ? 'student' : '';
      const roleTag  = ev.role ? `<span class="res-ts-role-badge"${roleKey ? ` data-role="${roleKey}"` : ''}>${esc(ev.role)}</span>` : '';
      const talkSubRow = ev.talk
        ? `<div class="res-ts-talk-row"><span class="res-ts-talk-label">Talk:</span><span class="res-ts-talk-title" lang="en">${esc(ev.talk.title)}</span></div>` : '';

      // "About the event" block — C36: topics + separator + keywords
      const evTagsRow = (evChips || evKwChips)
        ? `<div class="res-proj-tags" style="margin-top:.4rem">${evChips}${(evChips && evKwChips) ? '<span class="res-tag-sep" aria-hidden="true"></span>' : ''}${evKwChips}</div>` : '';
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
        ${ev.url ? `<div class="res-ts-actions"><a class="res-btn res-btn--event" href="${escAttr(ev.url)}" target="_blank" rel="noopener">${esc(ev._srcKind === 'school' ? schoolPgLbl : eventLbl)}</a></div>` : ''}`;

      // "My talk" block (only if talk exists); C36: talkTopics + separator + talkKeywords
      const tkTagsRow = (tkChips || tkKwChips)
        ? `<div class="res-proj-tags" style="margin-top:.4rem">${tkChips}${(tkChips && tkKwChips) ? '<span class="res-tag-sep" aria-hidden="true"></span>' : ''}${tkKwChips}</div>` : '';
      const myTalkBlock = ev.talk ? `
        <div class="res-ev-block-hd">${esc(myTalkLbl)}</div>
        <div class="res-ts-talktitle" lang="en">${esc(ev.talk.title)}</div>
        ${ev.talk.subtitle ? `<p class="pub-meta"><em>${esc(ev.talk.subtitle)}</em></p>` : ''}
        ${ev.talk.description ? `<p class="pub-meta">${esc(ev.talk.description)}</p>` : ''}
        ${tkTagsRow}
        ${(ev.talk.poster||ev.talk.slides) ? `<div class="res-ts-actions">
          ${ev.talk.poster ? `<a class="res-btn res-btn--event" href="${escAttr(ev.talk.poster)}" target="_blank" rel="noopener">${esc(posterLbl)}</a>` : ''}
          ${ev.talk.slides ? `<a class="res-btn res-btn--doc"   href="${escAttr(ev.talk.slides)}" target="_blank" rel="noopener">${esc(slidesLbl)}</a>` : ''}
        </div>` : ''}` : '';

      const expandedHtml = `${aboutBlock}${myTalkBlock}`;

      // C30: data-topics contains all explicit topics for filtering via effectiveTopics
      const allEvTopics = [...(ev.topics||[]), ...(ev.talkTopics||[])];
      return `<li class="res-ts-item" data-event-idx="${idx}" data-res-id="${escAttr(ev._resId||`event-${idx}`)}" data-topics='${JSON.stringify(allEvTopics)}'>
        <div class="res-ts-row">
          <span class="res-ts-date">${esc(dateStr)}</span>
          <div class="res-ts-main">
            <div class="res-ts-title-row">
              <span class="res-ts-name" data-orig-title="${escAttr(ev.name)}">${esc(ev.name)}</span>
              ${typeTag}${roleTag}
            </div>
            ${talkSubRow}
            ${ev.location ? `<span class="res-ts-loc">${esc(ev.location)}</span>` : ''}
          </div>
          <button class="res-expand-btn" aria-expanded="false" aria-controls="event-${idx}" type="button">
            <svg viewBox="0 0 10 6" fill="none" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
        <div id="event-${idx}" class="res-ts-expanded" hidden>${expandedHtml}</div>
      </li>`;
    };

    // software (C2/C15/C19: no date column; C27: tools separate from languages)
    const langKeyMap = { 'c++':'cpp', 'c':'c', 'cmake':'cmake', 'python':'python', 'latex':'latex', 'rust':'rust', 'java':'java' };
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
      const sepProj  = (tChips && pKwChips) ? '<span class="res-tag-sep" aria-hidden="true"></span>' : '';
      const lChips   = [...(p.languages||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'})).map(l => {
        const dk = langKeyMap[l.toLowerCase()] || '';
        if (!dk) console.warn('[Research] unknown language color:', l);
        return `<span class="res-lang-chip"${dk ? ` data-lang="${dk}"` : ''}>${esc(l)}</span>`;
      }).join('');
      const toolChips = [...(p.tools||[])].sort((a, b) => a.localeCompare(b, undefined, {sensitivity:'base'}))
        .map(t => `<span class="res-tool-chip">${esc(t)}</span>`).join('');
      // C39: expanded shows only topics+sep+keywords; languages+tools stay in closed row always visible
      const row1 = (tChips || pKwChips)
        ? `<div class="res-proj-row">${tChips}${sepProj}${pKwChips}</div>` : '';
      const expandedHtml = `
        ${p.description ? `<p class="pub-meta">${esc(p.description)}</p>` : ''}
        ${row1}
        ${p.repo ? `<div class="res-ts-actions"><a class="res-btn res-btn--code" href="${escAttr(p.repo)}" target="_blank" rel="noopener">GitHub</a></div>` : ''}`;
      // C39: languages+tools always visible in closed row (no hide on expand)
      const closedChips = (lChips || toolChips)
        ? `<div class="res-proj-langs">${lChips}${toolChips}</div>` : '';
      return `<li class="res-ts-item res-proj-item" data-proj-idx="${idx}" data-res-id="proj-${idx}" data-topics='${JSON.stringify(p.topics||[])}'${idx >= 3 ? ' hidden' : ''}>
        <div class="res-ts-row">
          <div class="res-ts-main">
            <div class="res-ts-title-row">
              <span class="res-ts-name" data-orig-title="${escAttr(p.title)}">${esc(p.title)}</span>
            </div>
            ${closedChips}
          </div>
          <button class="res-expand-btn" aria-expanded="false" aria-controls="proj-${idx}" type="button">
            <svg viewBox="0 0 10 6" fill="none" aria-hidden="true"><path d="M1 1l4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
        <div id="proj-${idx}" class="res-ts-expanded" hidden>${expandedHtml}</div>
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
          <p class="res-no-results" id="resPubNoRes" hidden>${esc(noResults)}</p>
        </section>

        <section id="res-events" class="res-section">
          <h2>${esc(eventsLabel)}</h2>
          <ul class="res-ts-list" id="resEventsList">
            ${eventItems.map((ev, i) => eventHtml(ev, i)).join('')}
          </ul>
          <p class="res-no-results" id="resEventsNoRes" hidden>${esc(noResults)}</p>
        </section>

        <section id="res-software" class="res-section">
          <h2>${esc(softLabel)}</h2>
          <ul class="res-ts-list" id="resSoftList">
            ${projects.map((p, i) => projHtml(p, i)).join('')}
          </ul>
          ${projects.length > 3 ? `<button class="res-soft-toggle" id="resSoftToggle" type="button" aria-expanded="false">${showAllLbl(projects.length)}</button>` : ''}
          <p class="res-no-results" id="resSoftNoRes" hidden>${esc(noResults)}</p>
        </section>

        <p class="res-no-results" id="resGlobalNoRes" hidden>${esc(noResults)}</p>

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
      const visEv = $$('#resEventsList .res-ts-item', app).filter(el => {
        const show = itemPassesTopic(el) && itemPassesSearch(el);
        el.style.display = show ? '' : 'none';
        return show;
      }).length;

      // software (C40: if filtered/searching show all matching; else first-3 with toggle)
      let visSoft = 0;
      const isExpanded = st ? st.getAttribute('aria-expanded') === 'true' : false;
      $$('.res-proj-item', app).forEach((el, i) => {
        if (isActive) {
          const match = itemPassesTopic(el) && itemPassesSearch(el);
          el.removeAttribute('hidden');
          el.style.display = match ? '' : 'none';
          if (match) visSoft++;
        } else {
          el.style.display = '';
          el.hidden = i >= 3 && !isExpanded;
          if (!el.hidden) visSoft++;
        }
      });
      if (st) st.hidden = isActive;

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
      const counts = { 'res-pubs': visP, 'res-events': visEv, 'res-software': visSoft };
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
      requestAnimationFrame(() => document.getElementById('res-events')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }

    // sub-nav links (C1: fix <base href="/">; C17: update spy after scroll)
    app.addEventListener('click', (e) => {
      const link = e.target.closest('.res-subnav-link');
      if (!link) return;
      e.preventDefault();
      const target = document.getElementById(link.dataset.section);
      if (!target) return;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setTimeout(updateSpyActive, 500);
    }, { signal });

    // make entire .res-ts-row clickable (C14)
    app.addEventListener('click', (e) => {
      const row = e.target.closest('.res-ts-row');
      if (!row) return;
      if (e.target.closest('a') || e.target.closest('button')) return;
      const btn = row.querySelector('.res-expand-btn');
      if (!btn) return;
      const ctrlId  = btn.getAttribute('aria-controls');
      const content = document.getElementById(ctrlId);
      if (!content) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      btn.classList.toggle('res-expand-btn--open', !open);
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
      const btn = e.target.closest('.res-btn--abstract');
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
      const btn = e.target.closest('.res-expand-btn');
      if (!btn) return;
      const ctrlId  = btn.getAttribute('aria-controls');
      const content = document.getElementById(ctrlId);
      if (!content) return;
      const open = btn.getAttribute('aria-expanded') === 'true';
      btn.setAttribute('aria-expanded', open ? 'false' : 'true');
      btn.classList.toggle('res-expand-btn--open', !open);
      content.hidden = open;
    }, { signal });

    // cite dropdowns (C7: click-outside on document)
    app.addEventListener('click', (e) => {
      const citeBtnEl = e.target.closest('.res-btn--cite');
      if (citeBtnEl) {
        const wrap = citeBtnEl.closest('.res-cite-wrap');
        const menu = wrap?.querySelector('.res-cite-menu');
        if (!menu) return;
        const isOpen = citeBtnEl.getAttribute('aria-expanded') === 'true';
        $$('.res-btn--cite', app).forEach(b => b.setAttribute('aria-expanded','false'));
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
        wrap.querySelector('.res-btn--cite')?.setAttribute('aria-expanded','false');
        wrap.querySelector('.res-cite-menu').hidden = true;
        return;
      }
    }, { signal });

    // click-outside → close cite menus (C7: on document, not app)
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.res-cite-wrap')) {
        $$('.res-btn--cite', app).forEach(b => b.setAttribute('aria-expanded','false'));
        $$('.res-cite-menu', app).forEach(m => { m.hidden = true; });
      }
    }, { signal });

    // keyboard nav inside cite menus
    app.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openWrap = app.querySelector('.res-btn--cite[aria-expanded="true"]')?.closest('.res-cite-wrap');
        if (openWrap) {
          openWrap.querySelector('.res-btn--cite').setAttribute('aria-expanded','false');
          openWrap.querySelector('.res-cite-menu').hidden = true;
          openWrap.querySelector('.res-btn--cite')?.focus();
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
  let _mapRenderGen = 0; // incremented on each renderMap call to cancel stale rAF callbacks

  function renderMap() {
    const app = $('#app');
    const places = state.data.places || [];
    const myGen = ++_mapRenderGen;

    const isIt = state.lang === 'it';
    const pageTitle  = isIt ? 'Mappa accademica' : 'Academic Map';
    const pageIntro  = isIt
      ? 'Luoghi che hanno fatto parte del mio percorso accademico.'
      : 'Places that have shaped my academic journey.';
    setPageMeta(pageTitle, pageIntro);

    const typeLabels = {
      conference: isIt ? 'Conferenza'    : 'Conference',
      school:     isIt ? 'Scuola estiva' : 'Summer School',
      workshop:   isIt ? 'Workshop'      : 'Workshop',
      office:     isIt ? 'Sede di lavoro': 'Workplace',
    };

    const typeColors = {
      conference: '#b85020',
      school:     '#2563eb',
      workshop:   '#7c3aed',
      office:     '#059669',
    };

    app.innerHTML = `
      ${pageHeaderHTML(pageTitle, pageIntro)}
      <section class="section">
        <div id="academic-map"></div>
        <div class="map-legend">
          ${Object.entries(typeLabels).map(([type, label]) => `
            <span class="map-legend-item">
              <span class="map-legend-dot" style="background:${typeColors[type]}"></span>
              ${label}
            </span>
          `).join('')}
        </div>
      </section>
    `;

    requestAnimationFrame(async () => {
      if (_mapRenderGen !== myGen) return; // renderMap was called again; abort stale callback

      const container = document.getElementById('academic-map');
      if (!container) return;

      if (typeof L === 'undefined' || typeof topojson === 'undefined') {
        container.innerHTML = '<p class="map-fallback">' +
          (state.lang === 'it' ? 'Mappa non disponibile.' : 'Map unavailable.') + '</p>';
        return;
      }

      const CARTO_KEY_PROD = 'cb1_5b61_1_90d5d5319619ecc514fc7b69'; // angelido.github.io
      const CARTO_KEY_DEV  = 'cb1_5b69_1_4bbd34b22c6364f0ae101a07'; // localhost / 127.0.0.1
      const CARTO_KEY = ['localhost', '127.0.0.1'].includes(location.hostname)
        ? CARTO_KEY_DEV : CARTO_KEY_PROD;

      const getThemePalette = () => {
        const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
        return {
          ocean:      isDark ? '#1e2d3d' : '#d4e8f4',
          land:       isDark ? '#2e2b27' : '#ede9e3',
          border:     isDark ? 'rgba(255,255,255,.07)' : 'rgba(0,0,0,.13)',
          tileStyle:  isDark ? 'dark_all'  : 'light_all',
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
        // No tiles: show local base immediately
        container.style.background = palette.ocean;
        addLocalBase();
      } else {
        // Neutral background that blends with Positron / Dark Matter while tiles load
        container.style.background = palette.tileStyle === 'dark_all' ? '#0e0e0e' : '#d4dadc';
      }

      // CARTO tile layer: added only when key is set (empty key → "API KEY REQUIRED" watermark)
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
            console.warn('[map] CARTO tiles failed — check key/referrer restrictions. Falling back to local map.');
            addLocalBase();
          }
        });
        tileLayer.addTo(map);
      };
      if (CARTO_KEY) addTileLayer(palette.tileStyle);

      const makeIcon = (type) => {
        const c = typeColors[type] || '#6b7280';
        return L.divIcon({
          className: '',
          html: `<svg width="26" height="34" viewBox="0 0 26 34" xmlns="http://www.w3.org/2000/svg">
            <path d="M13 0C5.82 0 0 5.82 0 13C0 22.75 13 34 13 34C13 34 26 22.75 26 13C26 5.82 20.18 0 13 0Z"
                  fill="${c}" stroke="rgba(255,255,255,.75)" stroke-width="1.5"/>
            <circle cx="13" cy="12.5" r="5" fill="white" opacity="0.55"/>
          </svg>`,
          iconSize:    [26, 34],
          iconAnchor:  [13, 34],
          popupAnchor: [0, -36],
        });
      };

      places.forEach((place) => {
        const dominantType = place.events?.[0]?.type || 'office';
        const icon = makeIcon(dominantType);

        const eventsHtml = (place.events || []).map((ev) => `
          <li class="map-popup-event">
            <span class="map-popup-badge" style="--badge-color:${typeColors[ev.type] || '#6b7280'}">
              ${typeLabels[ev.type] || ev.type}
            </span>
            <div class="map-popup-title">${ev.title}</div>
            ${ev.role       ? `<div class="map-popup-meta">${ev.role}${ev.institution ? ' &middot; ' + ev.institution : ''}</div>` : ''}
            ${!ev.role && ev.institution ? `<div class="map-popup-meta">${ev.institution}</div>` : ''}
            ${ev.note       ? `<div class="map-popup-note">${ev.note}</div>` : ''}
            <div class="map-popup-date">${ev.date}</div>
          </li>
        `).join('');

        const popup = `
          <div class="map-popup">
            <div class="map-popup-city">${place.city}<span class="map-popup-country">, ${place.country}</span></div>
            <ul class="map-popup-events">${eventsHtml}</ul>
          </div>
        `;

        L.marker([place.lat, place.lng], { icon })
          .addTo(map)
          .bindPopup(popup, { maxWidth: 290, className: 'academic-popup' });
      });

      // Auto-fit to markers; fall back to Europe view if no places
      if (places.length > 0) {
        const bounds = L.latLngBounds(places.map(p => [p.lat, p.lng]));
        map.fitBounds(bounds, { padding: [60, 60] });
      } else {
        map.setView([48, 10], 4);
      }

      // React to light/dark theme toggle while the map is in the DOM
      const observer = new MutationObserver(() => {
        if (!document.getElementById('academic-map')) {
          observer.disconnect();
          return;
        }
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
    const app = $('#app');
    setPageMeta(
      'Curriculum Vitae',
      state.lang === 'it' ? 'Curriculum vitae di Angelo Nardone.' : 'Curriculum vitae of Angelo Nardone.'
    );

    const title        = state.i18n?.cv?.title         || 'Curriculum Vitae';
    const intro        = state.i18n?.cv?.intro          || '';
    const itLabel      = state.i18n?.cv?.itLabel        || (state.lang === 'it' ? 'CV in italiano'  : 'Italian CV');
    const enLabel      = state.i18n?.cv?.enLabel        || (state.lang === 'it' ? 'CV in inglese'   : 'English CV');
    const openText     = state.i18n?.actions?.openNewTab  || (state.lang === 'it' ? 'Apri'           : 'Open');
    const downloadText = state.i18n?.actions?.downloadPdf || (state.lang === 'it' ? 'Scarica PDF'    : 'Download PDF');
    const lastUpdatedLabel = state.i18n?.cv?.lastUpdatedLabel || (state.lang === 'it' ? 'Ultimo aggiornamento' : 'Last updated');

    const cvIt   = state.data.cv?.it          || 'assets/pdf/cv-it.pdf';
    const cvEn   = state.data.cv?.en          || 'assets/pdf/cv-en.pdf';
    const updated = state.data.cv?.lastUpdated || '';

    const noteHtml = state.lang === 'it'
      ? `Il contenuto principale è già nelle sezioni <a class="inline-link" href="/research">Ricerca</a> e <a class="inline-link" href="/about#path">Formazione &amp; Esperienza</a>.`
      : `Most of the content is already in <a class="inline-link" href="/research">Research</a> and <a class="inline-link" href="/about#path">Education &amp; Experience</a>.`;

    // SVG icons inline (no external dependency)
    const iconExternal = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;
    const iconDownload = `<svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>`;
    const iconCalendar = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`;

    const cvCard = (label, langTag, pdfPath) => `
      <div class="cv-card">
        <div class="cv-card-top">
          <span class="cv-lang-badge">${langTag}</span>
          <div class="cv-card-doc-icon" aria-hidden="true">
            <div class="cv-doc-sheet">
              <div class="cv-doc-line cv-doc-line--title"></div>
              <div class="cv-doc-line"></div>
              <div class="cv-doc-line cv-doc-line--short"></div>
              <div class="cv-doc-line"></div>
              <div class="cv-doc-line cv-doc-line--short"></div>
            </div>
          </div>
          <div class="cv-card-label">${label}</div>
          <div class="cv-card-meta">PDF</div>
        </div>
        <div class="cv-card-actions">
          <a class="cv-card-btn cv-card-btn--primary" href="${pdfPath}" target="_blank" rel="noopener">
            ${iconExternal} ${openText}
          </a>
          <a class="cv-card-btn cv-card-btn--outline" href="${pdfPath}" download>
            ${iconDownload} ${downloadText}
          </a>
        </div>
      </div>
    `;

    app.innerHTML = `
      ${pageHeaderHTML(title, intro)}

      <section class="section cv-gateway-v2">

        <div class="cv-cards-row">
          ${cvCard(enLabel, 'EN', cvEn)}
          ${cvCard(itLabel, 'IT', cvIt)}
        </div>

        ${updated ? `
          <div class="cv-updated-v2">
            ${iconCalendar}
            <span>${lastUpdatedLabel}: <strong>${updated}</strong></span>
          </div>
        ` : ''}

        <p class="cv-note-v2">${noteHtml}</p>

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
    setPageMeta('Privacy Policy', '');

    // Load markdown (language-specific)
    const mdPath = `data/privacy.${state.lang}.md`;

    let bodyHtml = '';
    try {
      const md = await fetch(mdPath).then(r => r.text());
      bodyHtml = (await renderMarkdown(md)).bodyHtml;

    } catch (e) {
      bodyHtml = `<p class="pub-meta">${state.lang === 'it'
        ? 'Impossibile caricare la pagina privacy.'
        : 'Unable to load the privacy page.'}</p>`;
    }

    // IMPORTANT: no extra title/intro here — markdown only
    app.innerHTML = `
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
      onRouteChange();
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

        onRouteChange();
        syncLangUI();
      });
    });


    // Mobile nav (hamburger)
    const navToggle = $('#navToggle');
    const mobileNav = $('#mobileNav');

    navToggle?.addEventListener('click', () => {
      const isOpen = mobileNav.classList.toggle('open');
      navToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      mobileNav.setAttribute('aria-hidden', isOpen ? 'false' : 'true');

      // NEW: overlay + body state
      document.body.classList.toggle('nav-open', isOpen);
    });

    // Close mobile menu when a link is clicked
    $$('#mobileNav .nav-item').forEach((link) => {
      link.addEventListener('click', () => {
        mobileNav.classList.remove('open');
        mobileNav.setAttribute('aria-hidden', 'true');
        navToggle.setAttribute('aria-expanded', 'false');

        // NEW
        document.body.classList.remove('nav-open');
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
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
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

      mobileNav?.classList.remove('open');
      mobileNav?.setAttribute('aria-hidden', 'true');
      navToggle?.setAttribute('aria-expanded', 'false');

      document.body.classList.remove('nav-open');
    });

    // If resized to desktop, ensure the mobile menu is closed
    window.addEventListener('resize', () => {
      if (window.innerWidth > 1000 && mobileNav && navToggle) {
        mobileNav.classList.remove('open');
        mobileNav.setAttribute('aria-hidden', 'true');
        navToggle.setAttribute('aria-expanded', 'false');

        // NEW
        document.body.classList.remove('nav-open');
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

    // Post card click/keyboard (event delegation, CSP-safe)
    document.addEventListener('click', (e) => {
      const card = e.target.closest('.post-flat-item[role="link"]');
      if (!card || e.target.closest('a')) return;
      const link = card.querySelector('.post-flat-link');
      if (link) navigate(link.getAttribute('href'));
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      const card = e.target.closest('.post-flat-item[role="link"]');
      if (!card) return;
      const link = card.querySelector('.post-flat-link');
      if (link) navigate(link.getAttribute('href'));
    });

    // Initial render
    onRouteChange();
  }

  boot();
})();