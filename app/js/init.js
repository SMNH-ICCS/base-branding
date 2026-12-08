import './settings.js';
import './index-auth.js';
import './i18next-config.js';
import './mante.js';
import './stats.js';
import './autocomplete-conf.js';
import 'url-polyfill'; // for URL() usage in older browsers

// Bricks expects this WordPress body class when initializing off-canvas controls.
document.body?.classList.add('bricks-is-frontend');
