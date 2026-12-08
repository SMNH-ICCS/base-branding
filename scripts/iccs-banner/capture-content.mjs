#!/usr/bin/env node
/*
 * Keep the look of the Atlas page content when the 2024 branding CSS goes away.
 *
 * The 2024 branding loaded the whole WordPress CSS (css/iccs-published.css + the WordPress links in head.html).
 * Besides the old header and footer, it also styles the Atlas pages themselves (right-to-left layout, colours,
 * fonts, sizes). This script opens a sample of live Atlas pages that still use that branding, keeps the rules of
 * that CSS that style the page content (not the old header/footer), and writes them to
 * app/iccs-v2/static/iccs-la-content.css with local copies of the fonts and images they use.
 *
 *   node scripts/iccs-banner/capture-content.mjs        (run before the live branding is switched to v2)
 *
 * The output is meant to be trimmed over time: it is the 2024 look, frozen, not a design.
 * Environment: PLAYWRIGHT_DIR as for capture.mjs, ICCS_LA_PAGES (comma-separated) to change the sample.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '../..');
const STATIC = path.join(repo, 'app/iccs-v2/content'); // copied to dist/iccs-v2/ next to the header files
const LANGS = ['he', 'en'];
const PAGES = (process.env.ICCS_LA_PAGES || [
  'https://species.citizen-science.smnh.tau.ac.il/',
  'https://species.citizen-science.smnh.tau.ac.il/search?q=Columba',
  'https://species.citizen-science.smnh.tau.ac.il/species/2495404',
  'https://records.citizen-science.smnh.tau.ac.il/search',
  'https://records.citizen-science.smnh.tau.ac.il/occurrences/search?q=*',
  'https://records.citizen-science.smnh.tau.ac.il/occurrences/b39fe36e-8414-44a2-8950-3ebbfba705c1',
  'https://records.citizen-science.smnh.tau.ac.il/explore/your-area',
  'https://collections.citizen-science.smnh.tau.ac.il/',
  'https://collections.citizen-science.smnh.tau.ac.il/datasets',
  'https://lists.citizen-science.smnh.tau.ac.il/',
  'https://lists.citizen-science.smnh.tau.ac.il/speciesListItem/list/dr23',
  'https://images.citizen-science.smnh.tau.ac.il/',
  'https://auth.citizen-science.smnh.tau.ac.il/cas/login',
].join(',')).split(',');

// stylesheets that belong to the 2024 branding (everything else is the Atlas application's own CSS)
// (bootstrap, ala-styles, font-awesome… also come from the branding server, but the Atlas apps keep loading those)
const BRANDING_SHEET = /branding\.citizen-science\.smnh\.tau\.ac\.il\/brand-2023\/css\/(app|iccs-published)\.css|\/\/citizen-science\.smnh\.tau\.ac\.il\/wp-/;
const BRANDING_INLINE = /^(automaticcss-|classic-theme-styles|bricks-|core-block-supports|wpml-|global-styles|wp-)/;
// widgets the Atlas pages create later (menus, dialogs, autocomplete…): keep their rules even when not on screen
const DYNAMIC_WIDGETS = /\.(ui-|modal|dropdown|popover|tooltip|autocomplete|alert|collapse|collapsing|in\b|fade|tab-|nav-tabs|pagination|leaflet|select2|typeahead|tt-|twitter-typeahead|daterangepicker|bootstrap-switch|progress|has-error|has-success|help-block|btn)/;

function loadPlaywright() {
  for (const t of [process.env.PLAYWRIGHT_DIR && path.join(process.env.PLAYWRIGHT_DIR, 'x.js'), path.join(repo, 'x.js')].filter(Boolean)) {
    try { return createRequire(t)('playwright'); } catch { /* next */ }
  }
  throw new Error('Playwright not found: set PLAYWRIGHT_DIR or run `npm i --no-save playwright`');
}

function collectContent([SHEET, INLINE, DYN]) {
  const sheetRe = new RegExp(SHEET); const inlineRe = new RegExp(INLINE); const dynRe = new RegExp(DYN);
  const old = [document.getElementById('brx-header'), document.getElementById('brx-footer')].filter(Boolean);
  const inOld = el => old.some(o => o.contains(el));
  const DYNAMIC = /::?(?:-webkit-|-moz-|-ms-)[\w-]+(?:\([^()]*\))?|::[\w-]+(?:\([^()]*\))?|:(?:hover|focus-visible|focus-within|focus|active|visited|link|any-link|target|checked|disabled|enabled|placeholder-shown|invalid|valid|open|modal|autofill)\b/g;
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
  function keep(sel) {
    if (dynRe.test(sel) && !/#brx|brxe-|bricks-|wpml|\.x-/.test(sel)) return true;
    const r = sel.replace(DYNAMIC, '').replace(/:(?:is|where|not)\(\s*\)/g, '').trim() || '*';
    let list;
    try { list = document.querySelectorAll(r); } catch { return false; }
    for (const el of list) if (!inOld(el)) return true;
    return false;
  }
  const rules = []; const fontFaces = []; const keyframes = {};
  let idx = 0;
  function walk(list, ctx, href) {
    for (const rule of list) {
      const t = rule.constructor.name;
      if (t === 'CSSStyleRule') {
        const sels = splitList(rule.selectorText).filter(keep);
        if (sels.length) rules.push({ id: href + '#' + (idx), sels, style: rule.style.cssText, ctx, href });
        idx++;
      } else if (t === 'CSSMediaRule') walk(rule.cssRules, [...ctx, '@media ' + rule.conditionText], href);
      else if (t === 'CSSSupportsRule') walk(rule.cssRules, [...ctx, '@supports ' + rule.conditionText], href);
      else if (t === 'CSSLayerBlockRule') walk(rule.cssRules, [...ctx, '@layer ' + rule.name], href);
      else if (t === 'CSSFontFaceRule') fontFaces.push({ text: rule.cssText, href });
      else if (t === 'CSSKeyframesRule') keyframes[rule.name] = { text: rule.cssText, href };
      else if (t === 'CSSLayerStatementRule') rules.push({ id: href + '#' + (idx++), statement: rule.cssText, ctx, href });
    }
  }
  const sheets = [];
  for (const sheet of document.styleSheets) {
    const owner = sheet.ownerNode;
    const branding = sheet.href ? sheetRe.test(sheet.href) : (owner && owner.id && inlineRe.test(owner.id)) || (owner && /otgs-development-site/.test(owner.textContent));
    if (!branding) continue;
    let list;
    try { list = sheet.cssRules; } catch { sheets.push('UNREADABLE ' + sheet.href); continue; }
    idx = 0;
    // the 2024 banner loaded several sheets a second time, later in the page; the later copy wins, so keep both
    const base = sheet.href || 'inline:' + (owner.id || 'anon');
    let key = base, n = 1;
    while (sheets.includes(key)) key = `${base}@${++n}`;
    sheets.push(key);
    walk(list, [], key);
  }
  return { rules, fontFaces, keyframes, sheets };
}

const assetCache = new Map();
async function localAsset(url, kind) {
  if (assetCache.has(url)) return assetCache.get(url);
  let rel = url;
  try {
    const res = await fetch(url);
    if (res.ok) {
      const buf = Buffer.from(await res.arrayBuffer());
      const base = path.basename(new URL(url).pathname).replace(/[^\w.-]/g, '_');
      const name = base.replace(/(\.[\w]+)?$/, `.${crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8)}$1`);
      fs.mkdirSync(path.join(STATIC, kind), { recursive: true });
      fs.writeFileSync(path.join(STATIC, kind, name), buf);
      rel = `${kind}/${name}`;
    } else console.warn('  ! asset', res.status, url);
  } catch (e) { console.warn('  ! asset', e.message, url); }
  assetCache.set(url, rel);
  return rel;
}
async function rewriteUrls(text, base) {
  let out = text;
  for (const m of [...text.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)]) {
    const raw = m[2].trim();
    if (/^(data:|#)/.test(raw) || !/^https?:|^\/|^\.|^[\w]/.test(raw)) continue;
    let abs;
    try { abs = new URL(raw, base.startsWith('inline:') ? 'https://citizen-science.smnh.tau.ac.il/' : base).href; } catch { continue; }
    const kind = /\.(woff2?|ttf|otf|eot)(\?|#|$)/i.test(abs) ? 'fonts' : 'img';
    out = out.split(m[0]).join(`url("${await localAsset(abs, kind)}")`);
  }
  return out;
}

async function main() {
  const { chromium } = loadPlaywright();
  // the branding CSS comes from other origins; reading its rules needs the same-origin check off (read-only use)
  const browser = await chromium.launch({ args: ['--disable-web-security'] });
  const byId = new Map(); // rule id -> {rule, sels:Set}
  const order = []; // rule ids in sheet order (first seen)
  const sheetOrder = [];
  const fontFaces = new Map(); const keyframes = {};
  for (const page0 of PAGES) for (const lang of LANGS) {
    for (const width of [1280, 390]) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 } });
      await ctx.addCookies([{ name: 'la-lang-session', value: '/', domain: new URL(page0).hostname, path: '/' }]);
      const p = await ctx.newPage();
      const url = page0 + (page0.includes('?') ? '&' : '?') + 'lang=' + lang;
      await p.goto(url, { waitUntil: 'networkidle', timeout: 90000 }).catch(e => console.warn('  ! ', url, e.message.slice(0, 80)));
      await p.waitForTimeout(1500);
      const d = await p.evaluate(collectContent, [BRANDING_SHEET.source, BRANDING_INLINE.source, DYNAMIC_WIDGETS.source]);
      for (const s of d.sheets) if (!sheetOrder.includes(s)) sheetOrder.push(s);
      for (const r of d.rules) {
        if (!byId.has(r.id)) { byId.set(r.id, { r, sels: new Set() }); order.push(r.id); }
        r.sels?.forEach(s => byId.get(r.id).sels.add(s));
      }
      d.fontFaces.forEach(f => fontFaces.set(f.text, f));
      Object.assign(keyframes, d.keyframes);
      console.log(`${url} @${width}: ${d.rules.length} rules from ${d.sheets.length} sheets`);
      await ctx.close();
    }
  }
  await browser.close();
  // sheet order first (as the pages load them), then rule order inside each sheet
  const pos = id => { const [sheet, n] = [id.slice(0, id.lastIndexOf('#')), +id.slice(id.lastIndexOf('#') + 1)]; return sheetOrder.indexOf(sheet) * 1e6 + n; };
  order.sort((a, b) => pos(a) - pos(b));
  const parts = [];
  const usedFamilies = new Set(); const usedAnims = new Set();
  for (const id of order) {
    const { r, sels } = byId.get(id);
    let text = r.statement ? r.statement : `${[...sels].join(',\n')} { ${r.style} }`;
    for (const m of (r.style || '').matchAll(/font-family:\s*([^;]+)/g)) m[1].split(',').forEach(f => usedFamilies.add(f.trim().replace(/^['"]|['"]$/g, '')));
    for (const m of (r.style || '').matchAll(/animation(?:-name)?:\s*([^;]+)/g)) m[1].split(/[\s,]+/).forEach(a => usedAnims.add(a));
    text = await rewriteUrls(text, r.href);
    for (const c of [...r.ctx].reverse()) text = `${c} {\n${text}\n}`;
    parts.push(text);
  }
  const ff = [];
  for (const f of fontFaces.values()) {
    const fam = (f.text.match(/font-family:\s*([^;]+);/) || [])[1]?.trim().replace(/^['"]|['"]$/g, '');
    if (fam && usedFamilies.has(fam)) ff.push(await rewriteUrls(f.text, f.href));
  }
  const kf = [...usedAnims].filter(a => keyframes[a]).map(a => keyframes[a].text);
  const head = `/* Atlas page content styles from the 2024 ICCS branding (frozen). Generated by scripts/iccs-banner/capture-content.mjs\n   from ${PAGES.length} pages x ${LANGS.join('/')} on ${new Date().toISOString().slice(0, 10)}. Sheets: ${sheetOrder.map(s => s.split('/').pop().split('?')[0]).join(', ')} */\n`;
  fs.writeFileSync(path.join(STATIC, 'iccs-la-content.css'), head + [...ff, ...kf, ...parts].join('\n') + '\n');
  console.log(`content css: ${parts.length} rules, ${ff.length} font faces, ${Math.round(fs.statSync(path.join(STATIC, 'iccs-la-content.css')).size / 1024)} KB`);
}
main().catch(e => { console.error(e); process.exit(1); });
