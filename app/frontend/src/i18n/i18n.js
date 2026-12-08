// Internationalization for the designer and team chat: message catalogs, plural rules, and
// locale-aware numbers and dates, all built on the browser's Intl APIs.
import { minorUnits } from '../models/currencies.js';
import en from './locales/en.json' with { type: 'json' };
import es from './locales/es.json' with { type: 'json' };

export const SUPPORTED_LOCALES = ['en', 'es'];
export const DEFAULT_LOCALE = 'en';
// A test-only locale: every message is accented and bracketed, so untranslated text stands out.
export const PSEUDO_LOCALE = 'qps';
export const LANGUAGE_NAMES = { en: 'English', es: 'Español' };

const CATALOGS = { en, es };
const STORAGE_KEY = 'qg_locale';
const ACCENTS = { a: 'à', b: 'ƀ', c: 'ç', d: 'ď', e: 'é', f: 'ƒ', g: 'ĝ', h: 'ĥ', i: 'î', j: 'ĵ', k: 'ķ', l: 'ļ', m: 'ɱ', n: 'ñ', o: 'ö', p: 'þ', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', v: 'ṽ', w: 'ŵ', y: 'ý', z: 'ž',
  A: 'À', B: 'Ɓ', C: 'Ç', D: 'Ď', E: 'É', F: 'Ƒ', G: 'Ĝ', H: 'Ĥ', I: 'Î', J: 'Ĵ', K: 'Ķ', L: 'Ļ', M: 'Ṁ', N: 'Ñ', O: 'Ö', P: 'Þ', R: 'Ŕ', S: 'Š', T: 'Ţ', U: 'Û', V: 'Ṽ', W: 'Ŵ', Y: 'Ý', Z: 'Ž' };

export function pseudoLocalize(text) {
  // Parameters ({name}) are left intact so they can still be filled in.
  return `⟦${text.split(/(\{[a-zA-Z_]+\})/).map(part => (part.startsWith('{') ? part : [...part].map(c => ACCENTS[c] ?? c).join(''))).join('')}⟧`;
}

// The best supported locale for a list of preferences such as navigator.languages.
export function negotiateLocale(preferences, supported = SUPPORTED_LOCALES) {
  for (const preference of preferences ?? []) {
    const language = String(preference).toLowerCase().split(/[-_]/)[0];
    if (supported.includes(language)) return language;
  }
  return DEFAULT_LOCALE;
}

const fill = (text, params) => text.replace(/\{([a-zA-Z_]+)\}/g, (match, name) => (name in params ? String(params[name]) : match));

export function createI18n({ catalogs = CATALOGS, locale = DEFAULT_LOCALE, onMissing = () => {} } = {}) {
  const api = {
    locale: locale === PSEUDO_LOCALE || catalogs[locale] ? locale : DEFAULT_LOCALE,

    // The locale Intl formats with (the pseudo-locale formats like English).
    get intlLocale() { return api.locale === PSEUDO_LOCALE ? DEFAULT_LOCALE : api.locale; },

    setLocale(next) { api.locale = next === PSEUDO_LOCALE || catalogs[next] ? next : DEFAULT_LOCALE; },

    has(key) { return key in (catalogs[DEFAULT_LOCALE] ?? {}); },

    t(key, params = {}) {
      const own = api.locale === PSEUDO_LOCALE ? undefined : catalogs[api.locale]?.[key];
      let text = own;
      if (text === undefined) {
        const fallback = catalogs[DEFAULT_LOCALE]?.[key];
        if (api.locale !== PSEUDO_LOCALE || fallback === undefined) onMissing(key, api.locale);
        text = fallback ?? key;
        if (api.locale === PSEUDO_LOCALE && fallback !== undefined) text = pseudoLocalize(fallback);
      }
      return fill(text, params);
    },

    // Picks key.one / key.other / key.many ... by the locale's plural rules; "other" is the fallback.
    tn(key, count, params = {}) {
      const rule = new Intl.PluralRules(api.intlLocale).select(count);
      const form = api.has(`${key}.${rule}`) ? rule : 'other';
      return api.t(`${key}.${form}`, { count: api.formatNumber(count), ...params });
    },

    formatNumber(value, { minimumFractionDigits = 0, maximumFractionDigits = 2 } = {}) {
      return new Intl.NumberFormat(api.intlLocale, { minimumFractionDigits, maximumFractionDigits }).format(value);
    },

    // Amounts are rounded to the currency's smallest unit (2 digits for USD, 0 for JPY, 3 for
    // KWD). Whole amounts of 100 or more drop the decimals; anything smaller always shows them.
    // The ISO code follows the number, since a symbol like $ is ambiguous across currencies.
    formatMoney(value, currency) {
      const digits = minorUnits(currency);
      const scale = 10 ** digits;
      const whole = Number.isInteger(Math.round(value * scale) / scale);
      const shown = whole && Math.abs(value) >= 100 ? 0 : digits;
      const number = new Intl.NumberFormat(api.intlLocale, { minimumFractionDigits: shown, maximumFractionDigits: shown }).format(value);
      return currency ? `${number} ${currency}` : number;
    },

    // ISO dates (YYYY-MM-DD) are calendar days, formatted in UTC so no time zone shifts them.
    formatDate(iso, { year = true } = {}) {
      if (!iso) return '';
      const text = new Intl.DateTimeFormat(api.intlLocale, { timeZone: 'UTC', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })
        .format(new Date(`${iso}T00:00:00Z`)).replace(/\.$/, '');
      return api.markFormatted(text);
    },

    // "2 minutes ago", "yesterday": the largest unit that fits, in the current language.
    formatRelativeTime(iso, now = Date.now()) {
      const seconds = (new Date(iso).getTime() - now) / 1000;
      const units = [['year', 31_536_000], ['month', 2_592_000], ['week', 604_800], ['day', 86_400], ['hour', 3_600], ['minute', 60]];
      const [unit, size] = units.find(([, length]) => Math.abs(seconds) >= length) ?? ['second', 1];
      const text = new Intl.RelativeTimeFormat(api.intlLocale, { numeric: 'auto' }).format(Math.round(seconds / size), unit);
      return api.markFormatted(text);
    },

    formatMonth(iso, { year = false } = {}) {
      const text = new Intl.DateTimeFormat(api.intlLocale, { timeZone: 'UTC', month: 'short', ...(year ? { year: '2-digit' } : {}) })
        .format(new Date(`${iso}T00:00:00Z`)).replace(/\.$/, '');
      return api.markFormatted(text);
    },

    // The pseudo-locale formats dates as English; brackets show they went through the
    // formatter, so a pseudo-localized page reveals any date that was built by hand.
    markFormatted(text) { return api.locale === PSEUDO_LOCALE ? `⟦${text}⟧` : text; }
  };
  return api;
}

// ---- The app's shared instance ------------------------------------------------------------------

function storage() { try { return globalThis.localStorage ?? null; } catch { return null; } }

function initialLocale() {
  const requested = globalThis.location ? new URLSearchParams(globalThis.location.search).get('lang') : null;
  if (requested === PSEUDO_LOCALE) return PSEUDO_LOCALE;
  if (requested && SUPPORTED_LOCALES.includes(requested)) return requested;
  let saved = null;
  try { saved = storage()?.getItem(STORAGE_KEY); } catch { /* storage unavailable */ }
  if (saved && SUPPORTED_LOCALES.includes(saved)) return saved;
  return negotiateLocale(globalThis.navigator?.languages ?? [globalThis.navigator?.language].filter(Boolean));
}

export const missingKeys = [];
export const i18n = createI18n({ locale: initialLocale(), onMissing: (key, locale) => missingKeys.push(`${locale}:${key}`) });

const listeners = new Set();
export function onLocaleChange(listener) { listeners.add(listener); return () => listeners.delete(listener); }

export function setLocale(locale) {
  i18n.setLocale(locale);
  if (locale !== PSEUDO_LOCALE) {
    try { storage()?.setItem(STORAGE_KEY, i18n.locale); } catch { /* storage unavailable */ }
  }
  if (globalThis.document) globalThis.document.documentElement.lang = i18n.intlLocale;
  for (const listener of listeners) listener(i18n.locale);
}

export const t = (key, params) => i18n.t(key, params);
export const tn = (key, count, params) => i18n.tn(key, count, params);
export const formatMoney = (value, currency) => i18n.formatMoney(value, currency);
export const formatNumber = (value, options) => i18n.formatNumber(value, options);
export const formatDate = (iso, options) => i18n.formatDate(iso, options);
export const formatMonth = (iso, options) => i18n.formatMonth(iso, options);
export const formatRelativeTime = (iso, now) => i18n.formatRelativeTime(iso, now);
export const currentLocale = () => i18n.locale;
export const acceptLanguage = () => i18n.intlLocale;

// Applies data-i18n (text), data-i18n-placeholder, data-i18n-aria-label, and data-i18n-title.
export function translatePage(root = globalThis.document) {
  if (!root) return;
  for (const el of root.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const [attribute, data] of [['placeholder', 'i18nPlaceholder'], ['aria-label', 'i18nAriaLabel'], ['title', 'i18nTitle']]) {
    for (const el of root.querySelectorAll(`[data-i18n-${attribute}]`)) el.setAttribute(attribute, t(el.dataset[data]));
  }
  if (root.documentElement) root.documentElement.lang = i18n.intlLocale;
}
