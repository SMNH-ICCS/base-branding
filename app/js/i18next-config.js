import settings from './settings';
import i18n from 'i18next';
import jqueryI18next from 'jquery-i18next';
import backend from 'i18next-http-backend';
import lngDetector from 'i18next-browser-languagedetector';
import cache from 'i18next-localstorage-cache';
import Url from 'domurl';
import Cookies from 'js-cookie';


const backOpts = {
  loadPath: `${import.meta.env.BASE_URL}locales/{{lng}}/{{ns}}`,
  crossDomain: true,
};

var currentUrl  = new Url;

const laSessionCookie = 'la-lang-session';

const i18nOpts = {
  backend: backOpts,
  //  lng: 'es',
  fallbackLng: {
    zh: ['en'],
    'sw-TZ': ['en'],
    default: ['en']
  },
  sendMissingTo: 'fallback',
  interpolation: {
    escapeValue: false,
    formatSeparator: ',',
    format: function f(value, format, lng) {
      // https://www.i18next.com/formatting.html
      // console.log(`Value: ${value} with format: ${format} to lang: ${lng}`);
      if (format === 'uppercase') return value.toUpperCase();
      if (value instanceof Date) return moment(value).format(format);
      if (format === 'number') return Intl.NumberFormat(lng).format(value);
      return value;
    }
  },
  supportedLngs: settings.enabledLangs,
  load: 'languageOnly', // 'es' o 'en', previously: 'all', // es-ES -> es, en-US -> en
  debug: true,
  ns: 'common',
  defaultNS: 'common',
  saveMissing: true, // if true seems it's fails to getResourceBundle
  saveMissingTo: 'en',
  keySeparator: 'ß',
  nsSeparator: 'ð',
  pluralSeparator: 'đ'
};

const detectorOptions = {
  // order and from where user language should be detected
  order: ['querystring', 'cookie', 'navigator', 'localStorage', 'htmlTag'],

  // keys or params to lookup language from
  lookupQuerystring: 'lang',
  lookupCookie: 'i18next',
  lookupLocalStorage: 'i18nextLng',
  cookieMinutes: 525600, // a year
  // cache user language on
  caches: ['cookie'],
  excludeCacheFor: ['cimode'] // languages to not persist (cookie, localStorage)
};

if (document.location.host !== 'localhost:3333') {
  // We set the upper domain in production so all ALA modules get the same locale
  detectorOptions.cookieDomain = settings.mainDomain;
}

const cacheOptions = {
  // turn on or off
  enabled: false,
  // prefix for stored languages
  prefix: 'i18next_res_',
  // expiration
  expirationTime: 7 * 24 * 60 * 60 * 1000,
  // language versions
  versions: {}
};

i18nOpts.cache = cacheOptions;
i18nOpts.detection = detectorOptions;

i18nOpts.sendMissing = false;
i18nOpts.missingKeyHandler = function miss(lng, ns, key, defaultValue) {
  // call to some API here
  console.log(`"${key}": "${defaultValue}"`);
};

const logoPaths = {
  en: {
    museum: '2024/10/SMNH_ENG.svg',
    iccs: '2024/10/iccs_eng-2.svg',
  },
  he: {
    museum: '2024/04/NM_LOGO_MASTER.svg',
    iccs: '2024/04/ICSC_LOGO_HEB_VECTOR.svg',
  },
};

function updateLogos(language) {
  const paths = logoPaths[language];
  if (!paths) return;

  for (const [id, path] of [
    ['smnh-logo', paths.museum],
    ['footer-smnh-logo', paths.museum],
    ['iccs-logo', paths.iccs],
  ]) {
    const logo = document.getElementById(id);
    if (logo) logo.src = `${settings.mainLAUrl}/wp-content/uploads/${path}`;
  }
}

i18n.on('languageChanged', function (lng) {
  if (i18n.services.languageDetector) {
    console.log(`On lang changed ${lng}`);
    // Store in the cookie the selection
    i18n.services.languageDetector.cacheUserLanguage(lng);
  }
  document.documentElement.lang = lng;
  jQuery(() => updateLogos(lng));
});

(function ($) {
  i18n.use(backend)
    .use(lngDetector)
    .use(cache)
    .init(i18nOpts, (err) => {
      // initialized and ready to
      if (err) {
        console.error(err);
        return;
      }
      console.log(`Language initialized: ${i18n.language}`);
      jqueryI18next.init(i18n, $, { i18nName: 'i18next' });
      console.log('jquery i18next initialized');
      $(() => {
        $('body').localize();

        $('.locale-link').on('click', function (e) {
          e.preventDefault();
          const lang = $(this).data('locale');
          i18n.changeLanguage(lang);
          currentUrl.query.lang = lang;
          document.location.search = currentUrl.query;
        });
        $('#dropdown-lang .dropdown-toggle').html(i18n.language + ' <span class="caret"></span>');

        if (typeof Cookies.get(laSessionCookie) === 'undefined' && typeof currentUrl.query.lang === 'undefined') {
          // Reload once to set the locale for the 30-minute Grails session.
          Cookies.set(laSessionCookie, '/', { expires: 1 / 48 });
          currentUrl.query.lang = i18n.language;
          document.location.search = currentUrl.query;
        }
      });

      // cookies eu consent
      /* const cookiesOpt = {
       *   cookieTitle: t('Uso de Cookies'),
       *   cookieMessage: t('Utilizamos cookies para asegurar un mejor uso de nuestra web. Si continúas navegando, consideramos que aceptas su uso'),
       *   showLink: false,
       *   position: 'bottom',
       *   linkText: 'Lee más',
       *   linkRouteName: '/privacy',
       *   acceptButtonText: t('Aceptar'),
       *   html: false,
       *   expirationInDays: 70,
       *   forceShow: false
       * };
       */
      // CookieConsent.init(cookiesOpt);
    });
  window.i18next = i18n;
}(jQuery));
