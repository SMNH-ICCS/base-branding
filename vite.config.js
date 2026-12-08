import { defineConfig } from 'vite';
import fs from 'fs';
import path from 'path';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import multiReplacePlugin from './vite-plugin-multi-replace';
import settings from './app/js/settings.js';
import eslintPlugin from 'vite-plugin-eslint';
import glob from 'fast-glob';
import { brandingBaseUrl } from './vite.runtime.config.js';

const theme = settings.theme;
const cleanBased = [
  'flatly', 'superhero', 'yeti', 'cosmo', 'darkly', 'paper', 'sandstone', 'simplex', 'slate'
].includes(theme);
const themeAssets = cleanBased || theme === 'clean' ? 'clean' : theme;
const isDevelopment = process.env.NODE_ENV === 'development';
const baseUrl = brandingBaseUrl(isDevelopment);

const toReplace = [
  /index\.html$/, /errorPage\.html$/, /testPage\.html$/, /testSmall\.html$/
];

const toReplaceOthers = [
  /banner\.html$/, /footer\.html$/, ...toReplace
];

const r = (files, find, replace) => ({ files, match: { find, replace } });

// ICCS header/footer: 'v2' = the WordPress v2 header/footer captured by scripts/iccs-banner (app/iccs-v2),
// anything else = the 2024 fragments of the theme (app/themes/<theme>/assets).
const iccsV2 = settings.iccsBanner === 'v2';
const fragmentDir = iccsV2 ? 'app/iccs-v2' : `app/themes/${themeAssets}/assets`;

const fragmentFiles = {
  INDEX_BODY: `app/themes/${themeAssets}/assets/indexBody.html`,
  TEST_BODY: `app/themes/${themeAssets}/assets/testBody.html`,
  HEADLOCAL_HERE: `app/themes/${themeAssets}/assets/headLocal.html`,
  HEAD_HERE: `${fragmentDir}/head.html`,
  BANNER_HERE: `${fragmentDir}/banner.html`,
  FOOTER_HERE: `${fragmentDir}/footer.html`
};

const rulesBase = [
  r(toReplace, '::containerClass::', 'container'),
  r(toReplace, '::headerFooterServer::', process.env.NODE_ENV === 'development'
    ? 'http://localhost:3333'
    : settings.baseFooterUrl),
  r(toReplace, '::loginURL::', `${settings.services.cas.url}/cas/login`),
  r(toReplace, '::logoutURL::', `${settings.services.cas.url}/cas/logout`),
  r(toReplace, '::searchServer::', settings.services.bie.url),
  r(toReplace, '::searchPath::', '/search'),
  r(toReplace, '::centralServer::', settings.mainLAUrl),
  r(toReplaceOthers, '::collectoryURL::', settings.services.collectory.url),
  r(toReplaceOthers, '::datasetsURL::', `${settings.services.collectory.url}/datasets`),
  r(toReplaceOthers, '::biocacheURL::', settings.services.biocache.url),
  r(toReplaceOthers, '::bieURL::', settings.services.bie.url),
  r(toReplaceOthers, '::regionsURL::', settings.services.regions.url),
  r(toReplaceOthers, '::listsURL::', settings.services.lists.url),
  r(toReplaceOthers, '::spatialURL::', settings.services.spatial.url),
  r(toReplaceOthers, '::casURL::', settings.services.cas.url),
  r(toReplaceOthers, '::imagesURL::', settings.services.images.url)
];

const replacements = Object.fromEntries(
  Object.entries(fragmentFiles).map(([k, f]) => {
    // Tokens are replaced after the fragment is inserted (see `rules`), each only in the files its rule lists,
    // so banner.html/footer.html keep ::loginURL::, ::loginStatus:: etc. for Grails to fill in.
    return [k, prepareFragment(fs.readFileSync(f, 'utf8'))];
  })
);

const rules = [
  ...Object.entries(fragmentFiles).map(([key]) =>
    r([/\.html$/], key, replacements[key])
  ),
  ...rulesBase
];

function prefixStaticUrls(html, baseUrl) {
  return html.replace(/(href|src)=["'](css|js|fonts|images)\/(.*?)["']/g, (_, attr, folder, rest) => {
    return `${attr}="${baseUrl}/${folder}/${rest}"`;
  });
}

function prepareFragment(html) {
  const runtimeTag = isDevelopment
    ? '<script type="module" src="/app/js/init.js"></script>'
    : `<script src="${baseUrl}/js/iccs.js"></script>`;
  return prefixStaticUrls(html, baseUrl)
    .replace(/(["'\s,])iccs-v2\//g, `$1${baseUrl}/iccs-v2/`)
    .replace('ICCS_RUNTIME_TAG', runtimeTag);
}

function virtualGlobalCss() {
  const cssFiles = glob.sync('app/css/*.css', { onlyFiles: true });
  const content = cssFiles.map(f => `import '/${f}';`).join('\n');

  return {
    name: 'virtual-global-css',
    resolveId(id) {
      if (id === 'virtual:global-css') return id;
    },
    load(id) {
      if (id === 'virtual:global-css') return content;
    }
  };
}

function injectThemeCssLinks(theme) {
  const themePath = `app/themes/${theme}/css/*.css`;
  const files = glob.sync(themePath, { onlyFiles: true });

  return {
    name: 'inject-theme-css-links',
    transformIndexHtml(html) {
      const links = files.map(file => ({
        tag: 'link',
        attrs: {
          rel: 'stylesheet',
          href: `${baseUrl}/${file}`,
          'data-theme': theme
        },
        injectTo: 'head'
      }));
      return { html, tags: links };
    }
  };
}

function hotReloadFragments() {
  const watched = new Set(Object.values(fragmentFiles).map(f => path.resolve(f)));
  return {
    name: 'hot-reload-fragments',
    handleHotUpdate({ file, server }) {
      const abs = path.resolve(file);
      if (!watched.has(abs)) return;
      for (const [key, fragPath] of Object.entries(fragmentFiles)) {
        if (path.resolve(fragPath) === abs) {
          replacements[key] = prepareFragment(fs.readFileSync(abs, 'utf8'));
        }
      }
      server.ws.send({ type: 'full-reload' });
    }
  };
}

const copyCommands = [
  { src: 'commonui-bs3-2019/build/js/*', dest: 'js' },
  // ALA css, except ala-styles(.min).css: ICCS keeps the live copies (ala-styles.css was edited on the server on 2026-11-09)
  { src: ['commonui-bs3-2019/build/css/*', '!commonui-bs3-2019/build/css/ala-styles.css', '!commonui-bs3-2019/build/css/ala-styles.min.css'], dest: 'css' },
  { src: 'app/assets/iccs-overrides/*', dest: 'css' },
  { src: 'commonui-bs3-2019/build/fonts/*', dest: 'fonts' },
  { src: 'app/assets/fonts/*', dest: 'fonts' },
  { src: 'app/assets/*.*', dest: '' },
  { src: 'app/assets/iccs-css/*', dest: 'css' },
  { src: 'app/assets/iccs-bricks/*', dest: 'js/iccs-bricks' },
  { src: `app/themes/${themeAssets}`, dest: 'app/themes/' },
  { src: 'app/assets/images/*', dest: 'images' },
  { src: 'app/assets/locales/*', dest: 'locales' },
  // ICCS header/footer v2: generated files and the hand-written Atlas glue
  { src: 'app/iccs-v2/static/*', dest: 'iccs-v2' },
  { src: 'app/iccs-v2/content/*', dest: 'iccs-v2' },
  { src: 'app/iccs-v2/src/*', dest: 'iccs-v2' }
];

if (theme === 'material') {
  copyCommands.push(
    { src: 'app/themes/material/material-lite/*', dest: 'material-lite' },
    { src: 'app/themes/material/custom-bootstrap/*', dest: 'custom-bootstrap' }
  );
}

export default defineConfig({
  base: `${baseUrl}/`,
  assetsInclude: ['app/assets/*.ico', 'app/assets/images/*', 'app/assets/locales/**/*'],
  plugins: [
    eslintPlugin(),
    multiReplacePlugin(rules),
    virtualGlobalCss(),
    hotReloadFragments(),
    viteStaticCopy({ targets: copyCommands }),
    injectThemeCssLinks(themeAssets),
  ],
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, 'index.html'),
        errorPage: path.resolve(__dirname, 'errorPage.html'),
        testPage: path.resolve(__dirname, 'testPage.html'),
        testSmall: path.resolve(__dirname, 'testSmall.html'),
        head: path.resolve(__dirname, 'head.html'),
        banner: path.resolve(__dirname, 'banner.html'),
        footer: path.resolve(__dirname, 'footer.html')
      },
      output: {
        entryFileNames: 'js/[name].[hash].js',
        chunkFileNames: 'js/[name].[hash].js',
        assetFileNames: 'css/[name].[hash].css',
        dir: 'dist',
        manualChunks(id) {
          if (id.includes('node_modules')) return 'vendor';
          if (id.includes('app/js')) return 'app';
          if (cleanBased && id.includes('app/themes/clean/js')) return 'app';
          if (id.includes(`app/themes/${theme}/js`)) return 'app';
          if (id.includes('app/css')) return 'app';
          if (cleanBased && id.includes('app/themes/clean/css')) return 'app';
          if (id.includes(`app/themes/${theme}/css`)) return 'app';
          if (id.includes(`app/themes/${theme}/fonts`)) return 'app';
        }
      },
      external: [
        'js/jquery.min.js',
        'js/jquery-migration.min.js',
        'js/bootstrap.js',
        'js/autocomplete.js',
        'js/application.js',
        'css/bootstrap.min.css',
        'css/bootstrap-theme.min.css',
        'css/ala-styles.min.css',
        'css/ala-theme.min.css',
        'css/autocomplete.min.css',
        'css/autocomplete-extra.min.css',
        'css/font-awesome.min.css'
      ]
    },
    cssCodeSplit: true
  },
  server: {
    port: 3333,
    open: false,
    hmr: true,
    watch: { usePolling: true }
  }
});

