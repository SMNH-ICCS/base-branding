/*
 * ICCS header/footer v2 on Living Atlas pages (hand-written, not generated).
 * Loaded by banner.html right after the header markup, before the Bricks script.
 *
 * 1. Language: the banner holds the Hebrew header/footer and <template>s with the English and Arabic ones.
 *    The language is ?lang=, else the `i18next` cookie the Atlas pages share, else Hebrew.
 * 2. Language links keep the current Atlas page and only change ?lang=.
 * 3. Sign-in: Grails replaces ::loginStatus:: with signedIn / signedOut (see iccs-la.css).
 * 4. Accessibility: loads the website's UserWay widget (not on the sign-in host, where people type passwords).
 */
(function () {
  'use strict';
  var LANGS = ['he', 'en', 'ar'];

  function pickLang() {
    var m = /[?&]lang=([a-zA-Z-]+)/.exec(location.search);
    var l = m && m[1].slice(0, 2).toLowerCase();
    if (LANGS.indexOf(l) < 0) {
      var c = /(?:^|;\s*)i18next=([^;]+)/.exec(document.cookie);
      l = c && decodeURIComponent(c[1]).slice(0, 2).toLowerCase();
    }
    return LANGS.indexOf(l) < 0 ? 'he' : l;
  }

  var lang = pickLang();

  function langUrl(code) {
    var u = new URL(location.href);
    u.searchParams.set('lang', code);
    return u.pathname + u.search + u.hash;
  }

  function fixLangLinks(root) {
    root.querySelectorAll('a[hreflang]').forEach(function (a) {
      var code = a.getAttribute('hreflang').slice(0, 2);
      if (LANGS.indexOf(code) >= 0) { a.setAttribute('href', langUrl(code)); }
    });
  }

  // Replace the Hebrew part with the template of the current language (part: 'header' | 'footer').
  function swap(part) {
    var id = part === 'header' ? 'iccs-la-header' : 'iccs-la-footer';
    var cur = document.getElementById(id);
    if (!cur) { return; }
    if (lang !== 'he') {
      var tpl = document.querySelector('template[data-iccs-part="' + part + '"][data-iccs-lang="' + lang + '"]');
      if (tpl) {
        var next = tpl.content.firstElementChild.cloneNode(true);
        cur.replaceWith(next);
        cur = next;
      }
    }
    fixLangLinks(cur);
  }

  window.ICCSLA = { lang: lang, swap: swap };
  swap('header');

  if (/^auth\./.test(location.hostname)) {
    document.documentElement.classList.add('iccs-la-no-userway');
  } else if (!window.UserWay && !document.querySelector('script[src*="cdn.userway.org/widget.js"]')) {
    var uw = document.createElement('script');
    uw.setAttribute('data-account', 'QibXRtwYoY'); // public widget id, the same one the website uses
    uw.src = 'https://cdn.userway.org/widget.js';
    document.body.appendChild(uw);
  }
})();
