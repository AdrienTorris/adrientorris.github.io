# Blog

Just one more blog about programming.

## Site structure

Static site (HTML, CSS, JavaScript) served by GitHub Pages, in English (root) and French (`/fr/`).

- `wwwroot/css/site.css`: the whole design, with light (default) and dark themes driven by CSS variables.
- `wwwroot/js/site.js`: light/dark toggle (choice saved in `localStorage`) and the resume print button.
- `index.html`, `fr/index.html`: home pages (profile, introduction, article list).
- `resume.html`, `fr/cv.html`: resume.
- `side-projects.html`, `fr/side-projects.html`: side projects.

## Common edits

- **New article**: add an `<li class="post-item">` at the top of the list in `index.html` (and `fr/index.html` if translated), and move the oldest detailed entry into the compact `post-archive` list below. An optional illustration goes in `<img class="post-item__media">`.
- **New side project**: copy an `<article class="panel project">` block; the comment at the top of the list explains how to add a logo, social links and images.
- **Profile photo**: replace the `src` of `.profile__photo` in the home and resume pages.
