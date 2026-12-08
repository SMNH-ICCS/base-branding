#!/usr/bin/env node
/*
 * Capture the ICCS WordPress header and footer (v2) for the Living Atlas branding.
 *
 * Reads the rendered header/footer of the ICCS WordPress site in he/en/ar, keeps only the CSS rules that
 * style them, downloads the images/fonts they use, and writes everything under app/iccs-v2/ so the LA
 * banner no longer loads anything from WordPress at run time. The output is committed; the normal
 * `npm run build` only copies it (see vite.config.js). Run this again whenever the WordPress header or
 * footer changes.
 *
 *   node scripts/iccs-banner/capture.mjs
 *
 * Environment:
 *   ICCS_WP_SOURCE   site to read from            (default https://citizen-science.smnh.tau.ac.il)
 *   ICCS_WP_PUBLIC   origin the links should use  (default https://citizen-science.smnh.tau.ac.il)
 *   ICCS_WP_COOKIE   JSON file {"cookies":[{name,value}]} for a logged-in admin (only for the DEV preview)
 *   ICCS_WP_PREVIEW  1 = add ?hf=next (DEV preview of the new templates, needs ICCS_WP_COOKIE)
 *   PLAYWRIGHT_DIR   folder that contains node_modules/playwright, if it is not installed here
 *
 * Needs Playwright (Chromium). It is not a dependency of the build on purpose.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const OUT = path.join(repo, 'app/iccs-v2');
const STATIC = path.join(OUT, 'static'); // copied to dist/iccs-v2/
const SRC = (process.env.ICCS_WP_SOURCE || 'https://citizen-science.smnh.tau.ac.il').replace(/\/+$/, '');
const PUBLIC = (process.env.ICCS_WP_PUBLIC || 'https://citizen-science.smnh.tau.ac.il').replace(/\/+$/, '');
const PREVIEW = process.env.ICCS_WP_PREVIEW === '1';
const LANGS = ['he', 'en', 'ar'];
const SCOPE = '.iccs-la';

function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_DIR && path.join(process.env.PLAYWRIGHT_DIR, 'x.js'), path.join(repo, 'x.js')].filter(Boolean);
  for (const t of tries) {
    try { return createRequire(t)('playwright'); } catch { /* next */ }
  }
  throw new Error('Playwright not found: set PLAYWRIGHT_DIR or run `npm i --no-save playwright`');
}

// ---------- browser side: collect the CSS rules that style the header/footer ----------
// Runs in the WordPress page. Returns rules in document order with their at-rule context.
function collectInPage(STATE) {
  const roots = [document.getElementById('brx-header'), document.getElementById('brx-footer')].filter(Boolean);
  const html = document.documentElement;
  const body = document.body;
  const DYNAMIC = /::?(?:-webkit-|-moz-|-ms-)[\w-]+(?:\([^()]*\))?|::[\w-]+(?:\([^()]*\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|link|any-link|target|checked|disabled|enabled|placeholder-shown|invalid|valid|popover-open|open|modal|user-invalid|autofill)\b/g;
  const stateCls = new RegExp('\\.(?:' + STATE.join('|') + ')(?![\\w-])', 'g');
  const stateAttr = /\[(?:aria-expanded|aria-current|aria-selected|data-static|data-transferred|aria-hidden)[^\]]*\]/g;
  function splitList(s) {
    const out = []; let depth = 0, cur = '', q = null;
    for (const ch of s) {
      if (q) { cur += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; continue; }
      cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  // split "a > b.c d" into compounds and combinators (outside () and [])
  function compounds(sel) {
    const parts = []; let cur = '', depth = 0, q = null;
    const flush = () => { if (cur.trim()) parts.push(cur.trim()); cur = ''; };
    for (let i = 0; i < sel.length; i++) {
      const ch = sel[i];
      if (q) { cur += ch; if (ch === q) q = null; continue; }
      if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
      if (ch === '(' || ch === '[') depth++;
      if (ch === ')' || ch === ']') depth--;
      if (depth === 0 && /[\s>+~]/.test(ch)) {
        flush();
        if (/[>+~]/.test(ch)) parts.push(ch);
        else if (parts.length && !/^[>+~]$/.test(parts[parts.length - 1])) {
          let j = i; while (/\s/.test(sel[j + 1] || '')) j++;
          if (!/[>+~]/.test(sel[j + 1] || '')) parts.push(' ');
          i = j;
        }
        continue;
      }
      cur += ch;
    }
    flush();
    return parts;
  }
  // the selector without dynamic pseudo-classes and state classes; a compound emptied this way becomes "*"
  function relaxed(sel) {
    return compounds(sel).map(p => {
      if (/^[>+~ ]$/.test(p)) return p === ' ' ? ' ' : ` ${p} `;
      const c = p.replace(DYNAMIC, '').replace(stateCls, '').replace(stateAttr, '').replace(/:(?:is|where|not)\(\s*\)/g, '');
      return c || '*';
    }).join('') || '*';
  }
  // 'in'  = styles something inside the header/footer
  // 'top' = only html/body/:root (only inherited properties and custom properties are kept later)
  function where(sel) {
    let r;
    try { r = relaxed(sel); document.querySelector(r); } catch { return null; }
    for (const root of roots) {
      try { if (root.matches(r) || root.querySelector(r)) return 'in'; } catch { return null; }
    }
    try { if (html.matches(r) || body.matches(r) || r === ':root') return 'top'; } catch { /* ignore */ }
    return null;
  }
  const rules = [];
  const fontFaces = [];
  const keyframes = {};
  function walk(list, ctx, layered, href) {
    for (const rule of list) {
      const t = rule.constructor.name;
      if (t === 'CSSStyleRule') {
        const kept = [];
        for (const sel of splitList(rule.selectorText)) {
          const w = where(sel);
          if (w) kept.push({ sel, w });
        }
        if (kept.length) rules.push({ kept, style: rule.style.cssText, ctx, layered, href });
        if (rule.cssRules && rule.cssRules.length) walk(rule.cssRules, ctx, layered, href); // nesting (rare)
      } else if (t === 'CSSMediaRule') {
        walk(rule.cssRules, [...ctx, '@media ' + rule.conditionText], layered, href);
      } else if (t === 'CSSSupportsRule') {
        walk(rule.cssRules, [...ctx, '@supports ' + rule.conditionText], layered, href);
      } else if (t === 'CSSContainerRule') {
        walk(rule.cssRules, [...ctx, '@container ' + rule.conditionText], layered, href);
      } else if (t === 'CSSLayerBlockRule') {
        walk(rule.cssRules, ctx, true, href);
      } else if (t === 'CSSFontFaceRule') {
        fontFaces.push({ text: rule.cssText, href });
      } else if (t === 'CSSKeyframesRule') {
        keyframes[rule.name] = { text: rule.cssText, href };
      } else if (t === 'CSSImportRule' && rule.styleSheet) {
        try { walk(rule.styleSheet.cssRules, ctx, layered, rule.styleSheet.href || href); } catch { /* cross-origin */ }
      }
    }
  }
  const skipped = [];
  for (const sheet of document.styleSheets) {
    const owner = sheet.ownerNode;
    // admin bar, cookie banner and other plugins that do not touch the header/footer
    if (owner && owner.id && /^(admin-bar|dashicons|wordfence|cmplz|complianz|wp-img-auto-sizes)/.test(owner.id)) continue;
    let list;
    try { list = sheet.cssRules; } catch { skipped.push(sheet.href); continue; }
    walk(list, [], false, sheet.href || location.href);
  }
  return {
    rules, fontFaces, keyframes, skipped,
    lang: html.getAttribute('lang') || '', dir: html.getAttribute('dir') || 'ltr',
    bodyClass: body.className,
  };
}

// ---------- node side ----------
const INHERITED = /^(--|font|color$|line-height|letter-spacing|word-spacing|text-|direction|-webkit-font-smoothing|-moz-osx-font-smoothing|hyphens|tab-size|quotes|white-space|overflow-wrap|word-break)/;
// state classes added by Bricks/BricksExtras/hf-header.js or by the LA login status; rules using them are kept
const STATE = ['brx-open', 'brx-closing', 'open', 'active', 'is-active', 'show', 'brx-submenu-positioned', 'brx-submenu-hidden',
  'brx-sticky', 'scrolling', 'slide-up', 'current-menu-item', 'iccs-hdr__parent', 'iccs-hdr__linkparent', 'iccs-hdr__all-item',
  'signedIn', 'signedOut', 'brx-has-megamenu', 'brx-has-multilevel'];
const KEEP_BODY_CLASSES = /^(rtl|brx-body|bricks-is-frontend|wp-theme-bricks|wp-child-theme-bricks-child)$/;

function splitDecls(cssText) {
  const out = []; let depth = 0, cur = '', q = null;
  for (const ch of cssText) {
    if (q) { cur += ch; if (ch === q) q = null; continue; }
    if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ';' && depth === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// html / body / :root at the start of a selector become the wrapper (which carries lang, dir and the body classes).
// WordPress puts the Bricks base CSS in cascade layers, which lose to every unlayered rule. Here the unlayered rules
// get the wrappers' ids (+1 id) and the layered ones only the wrapper class (+1 class), so the unlayered ones still win
// while both keep their own specificity among themselves and beat the Atlas pages' Bootstrap element rules.
const UNLAYERED = ':is(#iccs-la-header, #iccs-la-footer)';
const TOP = /^(?:(?::root|html|body)((?:[.#[:][^\s>+~]*)?))(\s*[>+~]?\s*)/;
function scopeSelector(sel, layered, langQual) {
  let s = sel.trim();
  let quals = '';
  let m;
  let top = false;
  while ((m = s.match(TOP))) {
    top = true;
    quals += m[1] || '';
    s = s.slice(m[0].length);
    if (!m[2]) break; // e.g. "body.rtl" alone
  }
  const wrap = (layered ? SCOPE : UNLAYERED) + (langQual ? `:where(${langQual})` : '');
  if (top) {
    if (!s) return wrap + quals;
    const comb = s.match(/^([>+~])\s*/);
    return wrap + quals + (comb ? ` ${comb[1]} ${s.slice(comb[0].length)}` : ` ${s}`);
  }
  return `${wrap} ${s || '*'}`;
}

const assetCache = new Map();
async function localAsset(url, kind) {
  if (/^data:/.test(url)) return url;
  if (assetCache.has(url)) return assetCache.get(url);
  const res = await fetch(url);
  if (!res.ok) { console.warn('  ! asset', res.status, url); assetCache.set(url, url); return url; }
  const buf = Buffer.from(await res.arrayBuffer());
  const u = new URL(url);
  const base = path.basename(u.pathname).replace(/[^\w.-]/g, '_');
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
  const name = base.replace(/(\.[\w]+)?$/, `.${hash}$1`);
  fs.mkdirSync(path.join(STATIC, kind), { recursive: true });
  fs.writeFileSync(path.join(STATIC, kind, name), buf);
  const rel = `${kind}/${name}`;
  assetCache.set(url, rel);
  return rel;
}

async function rewriteUrls(cssText, baseHref) {
  const urls = [...cssText.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)];
  let out = cssText;
  for (const m of urls) {
    const raw = m[2].trim();
    if (raw.startsWith('data:') || raw.startsWith('#')) continue;
    const abs = new URL(raw, baseHref).href;
    const kind = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(abs) ? 'fonts' : 'img';
    const local = await localAsset(abs, kind);
    out = out.split(m[0]).join(`url("${local}")`);
  }
  return out;
}

function extract(html, tag, id) {
  const start = html.indexOf(`<${tag} id="${id}"`);
  if (start < 0) throw new Error(`#${id} not found`);
  const end = html.indexOf(`</${tag}>`, start);
  return html.slice(start, end + tag.length + 3);
}

async function main() {
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (process.env.ICCS_WP_COOKIE) {
    const ck = JSON.parse(fs.readFileSync(process.env.ICCS_WP_COOKIE, 'utf8'));
    const domain = new URL(SRC).hostname;
    await ctx.addCookies(ck.cookies.map(c => ({ name: c.name, value: c.value, domain, path: '/', secure: true, httpOnly: true })));
  }
  fs.rmSync(STATIC, { recursive: true, force: true });
  fs.mkdirSync(STATIC, { recursive: true });

  const per = {};
  let scriptSrcs = [];
  for (const lang of LANGS) {
    const q = new URLSearchParams();
    if (lang !== 'he') q.set('lang', lang);
    if (PREVIEW) q.set('hf', 'next');
    const url = `${SRC}/${q.toString() ? '?' + q : ''}`;
    console.log('read', url);
    const page = await ctx.newPage();
    const resp = await page.goto(url, { waitUntil: 'load', timeout: 90000 });
    const raw = await resp.text();
    const data = await page.evaluate(collectInPage, STATE);
    if (data.skipped.length) console.warn('  ! unreadable stylesheets:', data.skipped.join(', '));
    if (lang === 'he') {
      scriptSrcs = await page.evaluate(() => [...document.scripts].map(s => s.src).filter(Boolean));
    }
    per[lang] = {
      raw, data,
      header: extract(raw, 'header', 'brx-header'),
      footer: extract(raw, 'footer', 'brx-footer'),
      bricksData: (raw.match(/<script id="bricks-scripts-js-extra">\s*var bricksData = (\{.*?\});\s*<\/script>/s) || [])[1],
    };
    await page.close();
  }
  await browser.close();

  // ---- CSS: merge the three languages' rule lists keeping each language's order (the cascade depends on it).
  // Rules shared in the same relative order are written once; the others are limited to their languages.
  const keyOf = r => JSON.stringify([r.ctx, r.layered, r.kept.map(k => k.sel), r.style]);
  function merge(base, seq, lang) {
    const n = base.length, m = seq.length;
    const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
      L[i][j] = base[i].key === seq[j].key ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    }
    const out = []; let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && base[i].key === seq[j].key) { base[i].langs.add(lang); out.push(base[i]); i++; j++; }
      else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) { out.push(base[i]); i++; }
      else { out.push({ key: seq[j].key, r: seq[j].r, langs: new Set([lang]) }); j++; }
    }
    return out;
  }
  let merged = per[LANGS[0]].data.rules.map(r => ({ key: keyOf(r), r, langs: new Set([LANGS[0]]) }));
  for (const lang of LANGS.slice(1)) merged = merge(merged, per[lang].data.rules.map(r => ({ key: keyOf(r), r })), lang);
  const langAttr = { he: '[lang="he"]', en: '[lang="en"]', ar: '[lang="ar"]' };
  const blocks = [];
  const usedVars = new Set();
  const definedVars = new Map(); // name -> [decl strings]
  for (const { langs, r } of merged) {
    const langQual = langs.size === LANGS.length ? '' : [...langs].map(l => langAttr[l]).join(',');
    const inSel = r.kept.filter(k => k.w === 'in').map(k => scopeSelector(k.sel, r.layered, langQual));
    const topSel = r.kept.filter(k => k.w === 'top').map(k => scopeSelector(k.sel, r.layered, langQual));
    let decls = splitDecls(r.style);
    const emit = (sels, ds) => {
      if (!sels.length || !ds.length) return;
      blocks.push({ ctx: r.ctx, text: `${[...new Set(sels)].join(',\n')} { ${ds.join('; ')}; }`, href: r.href, decls: ds });
    };
    emit(inSel, decls);
    // html/:root sizes are the page's business (rem); body sizes apply to the wrapper
    const fromRoot = r.kept.some(k => k.w === 'top' && /^\s*(:root|html)\b/.test(k.sel) && !/\bbody\b/.test(k.sel));
    emit(topSel, decls.filter(d => {
      const n = d.split(':')[0].trim();
      return INHERITED.test(n) && !(fromRoot && n === 'font-size');
    }));
  }
  // drop custom properties nobody uses (ACSS defines thousands on :root)
  for (const b of blocks) {
    for (const d of b.decls) {
      const name = d.split(':')[0].trim();
      if (name.startsWith('--')) { if (!definedVars.has(name)) definedVars.set(name, []); definedVars.get(name).push(d); }
      else for (const m of d.matchAll(/var\(\s*(--[\w-]+)/g)) usedVars.add(m[1]);
    }
  }
  let grew = true;
  while (grew) {
    grew = false;
    for (const v of [...usedVars]) {
      for (const d of definedVars.get(v) || []) {
        for (const m of d.matchAll(/var\(\s*(--[\w-]+)/g)) if (!usedVars.has(m[1])) { usedVars.add(m[1]); grew = true; }
      }
    }
  }
  const usedAnims = new Set();
  const usedFamilies = new Set();
  const cssParts = [];
  for (const b of blocks) {
    const ds = b.decls.filter(d => { const n = d.split(':')[0].trim(); return !n.startsWith('--') || usedVars.has(n); });
    if (!ds.length) continue;
    for (const d of ds) {
      const [n, ...v] = d.split(':'); const val = v.join(':');
      if (/^animation(-name)?$/.test(n.trim())) val.split(/[\s,]+/).forEach(x => usedAnims.add(x.trim()));
      if (/^(font-family|font|--)/.test(n.trim())) val.split(',').forEach(x => usedFamilies.add(x.replace(/!important/, '').trim().replace(/^['"]|['"]$/g, '')));
    }
    let text = b.text.replace(/\{ .*; \}$/s, `{ ${ds.join('; ')}; }`);
    text = await rewriteUrls(text, b.href);
    for (const c of [...b.ctx].reverse()) text = `${c} {\n${text}\n}`;
    cssParts.push(text);
  }
  const ff = [];
  const fontSeen = new Set();
  for (const lang of LANGS) {
    for (const f of per[lang].data.fontFaces) {
      const fam = (f.text.match(/font-family:\s*([^;]+);/) || [])[1]?.trim().replace(/^['"]|['"]$/g, '');
      if (!fam || !usedFamilies.has(fam) || fontSeen.has(f.text)) continue;
      fontSeen.add(f.text);
      ff.push(await rewriteUrls(f.text, f.href));
    }
  }
  const kf = [];
  for (const name of usedAnims) {
    const k = per.he.data.keyframes[name] || per.en.data.keyframes[name];
    if (k) kf.push(k.text);
  }
  const header = `/* ICCS header/footer v2 for Living Atlas. Generated by scripts/iccs-banner/capture.mjs from ${SRC}${PREVIEW ? ' (preview)' : ''}.\n   Do not edit: change WordPress and run the script again. Local fixes go in app/iccs-v2/iccs-la.css. */\n`;
  fs.writeFileSync(path.join(STATIC, 'iccs-v2.css'), header + [...ff, ...kf, ...cssParts].join('\n') + '\n');

  // ---- HTML
  const pubify = s => s.split(SRC).join(PUBLIC).split(SRC.replace('https://', 'http://')).join(PUBLIC);
  async function localImages(h) {
    const imgs = [...h.matchAll(/(src|data-bricks-logo|srcset)="([^"]+)"/g)];
    for (const m of imgs) {
      const parts = m[2].split(',').map(p => p.trim());
      const done = [];
      for (const p of parts) {
        const [u, d] = p.split(/\s+/);
        if (!/^https?:/.test(u)) { done.push(p); continue; }
        const local = 'iccs-v2/' + await localImages.asset(u);
        done.push(d ? `${local} ${d}` : local);
      }
      h = h.split(m[0]).join(`${m[1]}="${done.join(', ')}"`);
    }
    return h;
  }
  localImages.asset = u => localAsset(u, 'img');

  function tidy(h, lang) {
    return h
      .replace(/<section id="brxe-ihbeta"[\s\S]*?<\/section>/, '') // "beta" notice bar: WordPress only
      .replace(/ aria-current="page"/g, '')
      .replace(/<script type="application\/json" class="x-notification-init">[\s\S]*?<\/script>/g, '');
  }

  const out = {};
  for (const lang of LANGS) {
    const d = per[lang].data;
    const cls = d.bodyClass.split(/\s+/).filter(c => KEEP_BODY_CLASSES.test(c));
    const attrs = `class="${SCOPE.slice(1)} ${cls.join(' ')}" lang="${lang}" dir="${d.dir}" data-iccs-lang="${lang}"`;
    let hdr = await localImages(pubify(tidy(per[lang].header, lang)));
    let ftr = await localImages(pubify(tidy(per[lang].footer, lang)));
    out[lang] = { attrs, hdr, ftr };
  }
  fs.writeFileSync(path.join(OUT, 'captured.json'), JSON.stringify({
    source: SRC, public: PUBLIC, preview: PREVIEW, capturedAt: new Date().toISOString(),
    langs: out, bricksData: per.he.bricksData,
  }, null, 1));

  // ---- scripts the header needs (Bricks front end + the ICCS header behaviour), same versions as WordPress
  for (const want of [/\/themes\/bricks\/assets\/js\/bricks\.min\.js/, /\/bricks-child\/js\/hf-header\.js/]) {
    const src = scriptSrcs.find(s => want.test(s));
    if (!src) { console.warn('  ! script not found on the page:', want); continue; }
    const res = await fetch(src);
    const name = path.basename(new URL(src).pathname);
    fs.mkdirSync(path.join(STATIC, 'js'), { recursive: true });
    fs.writeFileSync(path.join(STATIC, 'js', name), Buffer.from(await res.arrayBuffer()));
  }
  const size = fs.statSync(path.join(STATIC, 'iccs-v2.css')).size;
  console.log(`css rules ${cssParts.length}, font faces ${ff.length}, keyframes ${kf.length}, css ${Math.round(size / 1024)} KB`);
  console.log('assets', [...assetCache.values()].filter(v => !/^https?:/.test(v)).length);
  console.log('next: node scripts/iccs-banner/assemble.mjs');
}

main().catch(e => { console.error(e); process.exit(1); });
