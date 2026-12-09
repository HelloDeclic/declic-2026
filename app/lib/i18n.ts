import type {I18nBase} from '@shopify/hydrogen';

export interface I18nLocale extends I18nBase {
  pathPrefix: string;
}

// UI-layer extension — adds a display label for the language switcher.
// Kept separate from I18nLocale to avoid polluting the storefront i18n shape.
export interface LocaleEntry extends I18nLocale {
  label: string;
}

// Single source of truth for supported locales.
// Add a new entry here to make a new language appear in the switcher automatically.
export const SUPPORTED_LOCALES: LocaleEntry[] = [
  {language: 'EN', country: 'CH', pathPrefix: '',       label: 'EN'},
  {language: 'DE', country: 'CH', pathPrefix: '/DE-CH', label: 'DE'},
  {language: 'FR', country: 'CH', pathPrefix: '/FR-CH', label: 'FR'},
  {language: 'IT', country: 'CH', pathPrefix: '/IT-CH', label: 'IT'},
];

/**
 * Returns the current locale by matching the first URL path segment against
 * SUPPORTED_LOCALES. Falls back to the default locale (empty pathPrefix).
 */
export function getCurrentLocale(pathname: string): LocaleEntry {
  const firstPart = '/' + (pathname.split('/')[1] ?? '');
  const matched = SUPPORTED_LOCALES.find(
    (l) =>
      l.pathPrefix !== '' &&
      l.pathPrefix.toUpperCase() === firstPart.toUpperCase(),
  );
  return matched ?? SUPPORTED_LOCALES.find((l) => l.pathPrefix === '')!;
}

// Countries that have their own Shopify market (and price list).
// Any other visitor sees Swiss prices in CHF, exactly as before.
export const SHOP_COUNTRIES = new Set([
  'CH', 'LI', 'AT', 'BE', 'DE', 'DK', 'ES', 'FI', 'FR', 'GB', 'IE', 'IT',
  'LU', 'NL', 'PL', 'PT', 'SE',
]);

const COUNTRY_SESSION_KEY = 'country';

type CountrySession = {
  get: (key: string) => unknown;
  set: (key: string, value: string) => void;
};

/**
 * Picks the country used for prices and currency.
 * 1. ?country=XX in the URL (Google Shopping links carry it), remembered
 *    in the session so the next pages keep the same currency.
 * 2. The country remembered in the session.
 * 3. The visitor's country given by Oxygen (oxygen-buyer-country header).
 * 4. Switzerland.
 */
export function getCountryFromRequest(
  request: Request,
  session?: CountrySession,
): I18nLocale['country'] {
  const fromParam = new URL(request.url).searchParams
    .get('country')
    ?.toUpperCase();
  if (fromParam && SHOP_COUNTRIES.has(fromParam)) {
    if (session && session.get(COUNTRY_SESSION_KEY) !== fromParam) {
      session.set(COUNTRY_SESSION_KEY, fromParam);
    }
    return fromParam as I18nLocale['country'];
  }

  const fromSession = session?.get(COUNTRY_SESSION_KEY);
  if (typeof fromSession === 'string' && SHOP_COUNTRIES.has(fromSession)) {
    return fromSession as I18nLocale['country'];
  }

  const fromHeader = request.headers
    .get('oxygen-buyer-country')
    ?.toUpperCase();
  if (fromHeader && SHOP_COUNTRIES.has(fromHeader)) {
    return fromHeader as I18nLocale['country'];
  }

  return 'CH';
}

export function getLocaleFromRequest(
  request: Request,
  session?: CountrySession,
): I18nLocale {
  const url = new URL(request.url);
  const firstPathPart = url.pathname.split('/')[1]?.toUpperCase() ?? '';

  type I18nFromUrl = [I18nLocale['language'], I18nLocale['country']];

  let pathPrefix = '';
  let [language, country]: I18nFromUrl = ['EN', 'CH'];

  if (/^[A-Z]{2}-[A-Z]{2}$/i.test(firstPathPart)) {
    pathPrefix = '/' + firstPathPart;
    [language, country] = firstPathPart.split('-') as I18nFromUrl;
  }

  // The URL folder (/FR-CH…) only sets the language. Prices follow the
  // visitor's country, so a visitor in Germany sees euros on /FR-CH too.
  country = getCountryFromRequest(request, session);

  return {language, country, pathPrefix};
}
