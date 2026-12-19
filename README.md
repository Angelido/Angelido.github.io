<div align="center">

# Personal Website

**Angelo Nardone** · PhD student in Computer Science · University of Pisa<br/>
Lossless compression of text and source code, with string algorithms and language models.

[**angelido.github.io**](https://angelido.github.io/)

[![Website](https://img.shields.io/website?url=https%3A%2F%2Fangelido.github.io&style=flat-square&label=website)](https://angelido.github.io/)
[![Last commit](https://img.shields.io/github/last-commit/Angelido/Angelido.github.io?style=flat-square&label=last%20update)](https://github.com/Angelido/Angelido.github.io/commits/main)
[![GitHub Pages](https://img.shields.io/badge/hosted%20on-GitHub%20Pages-222?style=flat-square&logo=github)](https://pages.github.com/)
[![No framework](https://img.shields.io/badge/framework-none-b85020?style=flat-square)](#built-with)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

[![ORCID](https://img.shields.io/badge/ORCID-0009--0006--2068--5934-A6CE39?style=flat-square&logo=orcid&logoColor=white)](https://orcid.org/0009-0006-2068-5934)
[![Google Scholar](https://img.shields.io/badge/Google%20Scholar-profile-4285F4?style=flat-square&logo=googlescholar&logoColor=white)](https://scholar.google.com/citations?user=C2QAXR4AAAAJ)
[![LinkedIn](https://img.shields.io/badge/LinkedIn-nardone--angelo-0A66C2?style=flat-square&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/nardone-angelo)

</div>

---

My academic home on the web: research, publications, talks, writing, and a few personal things. It is a small single-page application written in plain HTML, CSS and JavaScript, with no build framework and no tracking.

## What's inside

| Page | What you'll find |
| --- | --- |
| [**Home**](https://angelido.github.io/) | Research statement, latest news, recent publications and posts, this week's album and book |
| [**Research**](https://angelido.github.io/research/) | Publications by year, talks and events, software, topic filters and full-text search, one-click citations (BibTeX, APA, plain text) |
| [**Posts**](https://angelido.github.io/posts/) | Technical notes on compression (entropy, Bentley–McIlroy, …) and travel diaries from schools and workshops |
| [**About me**](https://angelido.github.io/about/) | Background, research interests, contact |
| [**CV**](https://angelido.github.io/cv/) | Curriculum vitae in English and Italian, with education, experience and skills at a glance |
| [**Map**](https://angelido.github.io/map/) | Interactive map of the places of my academic path |
| [**News**](https://angelido.github.io/news/) · [**Weekly picks**](https://angelido.github.io/picks/) | All updates, and the archive of albums and books I recommend |

## Highlights

- **Bilingual.** Every page is available in English and Italian; the choice is remembered.
- **Light and dark theme.** Follows the system preference on the first visit.
- **Accessible.** Skip link, visible focus, keyboard-navigable map, `prefers-reduced-motion` respected, WCAG AA contrast as a target.
- **Fast.** Images in WebP with explicit sizes; Markdown, math, syntax highlighting and the map libraries load only on the pages that need them. The home page contacts no third-party server.
- **Indexable.** Every route has a real HTML file with its own title, description, canonical URL, social preview and structured data (`Person`, `Article`, `ScholarlyArticle`), plus a complete sitemap.
- **Private.** No analytics, no cookies, no trackers. See the [privacy page](https://angelido.github.io/privacy/).

## Built with

| | |
| --- | --- |
| Core | HTML5, CSS3 (custom design, no CSS framework), vanilla JavaScript |
| Routing | History API router (`/posts/<id>`, `/research/<id>`) |
| Content | JSON and Markdown files in `data/` and `posts/` |
| Markdown | [marked](https://marked.js.org/) + [DOMPurify](https://github.com/cure53/DOMPurify), loaded on demand |
| Math | [KaTeX](https://katex.org/), only on posts with formulas |
| Code | [Shiki](https://shiki.style/), only on posts with code blocks |
| Map | [Leaflet](https://leafletjs.com/) and [topojson-client](https://github.com/topojson/topojson-client) (self-hosted), tiles by [CARTO](https://carto.com/) and © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors |
| Hosting | GitHub Pages |

## Project structure

```text
.
├── index.html            # App shell (also the template for generated pages)
├── main.js               # Router, rendering, i18n, theme
├── styles.css            # Design system and page styles
├── 404.html              # Fallback for unknown URLs
├── data/                 # Site content: one JSON file per section and language
│   ├── profile.{en,it}.json
│   ├── publications.{en,it}.json
│   ├── talks.{en,it}.json · projects.{en,it}.json · news.{en,it}.json
│   ├── posts.{en,it}.json      # Post metadata
│   ├── picks.json              # Weekly album and book
│   └── places.json             # Map locations
├── posts/                # Post bodies in Markdown, one file per language
├── i18n/                 # Interface strings (ui.en.json, ui.it.json)
├── assets/               # Images, PDFs (CV, papers, posters), icons, map libraries
├── tools/
│   └── build-pages.mjs   # Generates one index.html per route + sitemap.xml
├── about/ research/ posts/<id>/ …   # Generated pages (do not edit by hand)
├── sitemap.xml · robots.txt
└── LICENSE
```

## Updating the site

Most changes only touch files in `data/` or `posts/`.

| To add… | Edit |
| --- | --- |
| A post | `posts/<name>.en.md` and `posts/<name>.it.md`, then an entry in `data/posts.en.json` and `data/posts.it.json` |
| A publication, talk or project | `data/publications.*.json`, `data/talks.*.json`, `data/projects.*.json` |
| A news item | `data/news.en.json` and `data/news.it.json` |
| A weekly pick | `data/picks.json` and a WebP cover in `assets/picks/albums/` or `assets/picks/books/` |
| A place on the map | `data/places.json` |

Then regenerate the static pages and the sitemap, and publish:

```bash
node tools/build-pages.mjs   # Node 18+, no dependencies
git add -A && git commit -m "…" && git push
```

GitHub Pages redeploys automatically within a couple of minutes.

The script only overwrites files it generated itself (they carry a `generated by tools/build-pages.mjs` comment) and running it twice gives the same result.

## Running locally

Any static server works, as long as it serves `index.html` for folders:

```bash
python3 -m http.server 8000
# then open http://localhost:8000
```

## License

The **source code** is released under the [MIT License](LICENSE).

The **content** (texts, posts, CV, publications, photos) is © Angelo Nardone and may not be reused without permission.
