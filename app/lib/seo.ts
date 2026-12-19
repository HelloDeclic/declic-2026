import {SUPPORTED_LOCALES, getCurrentLocale} from '~/lib/i18n';

/**
 * Public URL of the storefront. Used to build absolute canonical and hreflang
 * URLs, which search engines expect to be absolute.
 */
export const SITE_URL = 'https://declicworld.com';

/** Brand profiles, listed in the brand's structured data (sameAs). */
export const BRAND_PROFILES = [
  'https://www.instagram.com/declic.world/',
  'https://www.linkedin.com/company/declicworld',
  'https://www.wikidata.org/wiki/Q142449442',
];

/** Maximum length search engines usually display for a meta description. */
const DESCRIPTION_MAX_LENGTH = 160;

/** Default home page title and description, per language. */
const HOME_SEO: Record<string, {title: string; description: string}> = {
  EN: {
    title: 'DECLIC | Sustainable Swiss Fashion, Modular by Design',
    description:
      'Swiss sustainable and modular fashion brand. 9 pieces that connect to create over 200 looks, in TENCEL™, OEKO-TEX® certified and made in Portugal.',
  },
  DE: {
    title: 'DECLIC | Nachhaltige Mode aus der Schweiz, modular gedacht',
    description:
      'Nachhaltige und modulare Mode aus der Schweiz. 9 Teile, die sich zu über 200 Looks verbinden, aus TENCEL™, OEKO-TEX® zertifiziert und in Portugal hergestellt.',
  },
  FR: {
    title: 'DECLIC | Mode durable suisse, modulable et modulaire',
    description:
      'Marque suisse de mode durable et modulable. 9 pièces qui se connectent pour créer plus de 200 looks, en TENCEL™, certifiées OEKO-TEX® et fabriquées au Portugal.',
  },
  IT: {
    title: 'DECLIC | Moda sostenibile svizzera e modulare',
    description:
      'Marchio svizzero di moda sostenibile e modulare. 9 capi che si collegano per creare oltre 200 look, in TENCEL™, certificati OEKO-TEX® e prodotti in Portogallo.',
  },
};

export function getHomeSeo(pathname: string) {
  const {language} = getCurrentLocale(pathname);
  return HOME_SEO[language] ?? HOME_SEO.EN;
}

/** Collapses whitespace and shortens text to a meta-description length. */
export function truncateDescription(text?: string | null): string {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= DESCRIPTION_MAX_LENGTH) return clean;
  const cut = clean.slice(0, DESCRIPTION_MAX_LENGTH - 1);
  return cut.slice(0, cut.lastIndexOf(' ')).trim() + '…';
}

/**
 * Builds the SEO meta descriptors for a page:
 * - <title> and meta description (from Shopify SEO fields, with fallbacks)
 * - Open Graph tags for social sharing
 * - a canonical URL that keeps the current language prefix
 * - hreflang alternates for every supported language, plus x-default
 *
 * `pathname` is the current URL path (location.pathname), including any
 * locale prefix such as /FR-CH.
 */
export function buildSeoMeta({
  title,
  description,
  pathname,
  image,
  jsonLd,
}: {
  title: string;
  description?: string | null;
  pathname: string;
  image?: string | null;
  /** Structured data (schema.org) added as <script type="application/ld+json">. */
  jsonLd?: Record<string, unknown> | Array<Record<string, unknown>>;
}) {
  const current = getCurrentLocale(pathname);

  // Path without the locale prefix, e.g. /products/top-1-wh
  const basePath =
    current.pathPrefix !== '' &&
    pathname.toUpperCase().startsWith(current.pathPrefix.toUpperCase())
      ? pathname.slice(current.pathPrefix.length) || '/'
      : pathname || '/';

  const urlFor = (pathPrefix: string) =>
    `${SITE_URL}${pathPrefix}${basePath === '/' && pathPrefix ? '' : basePath}`;

  const metaDescription = truncateDescription(description);

  const tags: Array<Record<string, unknown>> = [
    {title},
    {property: 'og:title', content: title},
    {property: 'og:type', content: 'website'},
    {property: 'og:url', content: urlFor(current.pathPrefix)},
    {property: 'og:site_name', content: 'DECLIC'},
    {tagName: 'link', rel: 'canonical', href: urlFor(current.pathPrefix)},
  ];

  if (metaDescription) {
    tags.push(
      {name: 'description', content: metaDescription},
      {property: 'og:description', content: metaDescription},
    );
  }

  if (image) {
    tags.push({property: 'og:image', content: image});
  }

  for (const locale of SUPPORTED_LOCALES) {
    tags.push({
      tagName: 'link',
      rel: 'alternate',
      hrefLang: `${locale.language.toLowerCase()}-${locale.country}`,
      href: urlFor(locale.pathPrefix),
    });
  }

  const defaultLocale = SUPPORTED_LOCALES.find((l) => l.pathPrefix === '');
  tags.push({
    tagName: 'link',
    rel: 'alternate',
    hrefLang: 'x-default',
    href: urlFor(defaultLocale?.pathPrefix ?? ''),
  });

  for (const data of Array.isArray(jsonLd) ? jsonLd : jsonLd ? [jsonLd] : []) {
    tags.push({'script:ld+json': data});
  }

  return tags;
}

/** schema.org data describing the brand (shown by Google as a brand panel). */
export function organizationJsonLd(logoUrl?: string | null) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: 'DECLIC',
    url: SITE_URL,
    ...(logoUrl ? {logo: logoUrl} : {}),
    email: 'hello@declicworld.com',
    sameAs: BRAND_PROFILES,
  };
}

/** schema.org data for a product page (price, availability, brand). */
// Shipping and returns, as stated in the shop's shipping policy:
// free delivery in Switzerland, EUR 20 to the EU and the UK,
// 3 to 8 business days; returns within 14 days.
const EU_UK = [
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR',
  'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK',
  'SI', 'ES', 'SE', 'GB',
];

const DELIVERY_TIME = {
  '@type': 'ShippingDeliveryTime',
  handlingTime: {'@type': 'QuantitativeValue', minValue: 0, maxValue: 0, unitCode: 'DAY'},
  transitTime: {'@type': 'QuantitativeValue', minValue: 3, maxValue: 8, unitCode: 'DAY'},
};

const SHIPPING_DETAILS = [
  {
    '@type': 'OfferShippingDetails',
    shippingRate: {'@type': 'MonetaryAmount', value: 0, currency: 'CHF'},
    shippingDestination: {'@type': 'DefinedRegion', addressCountry: 'CH'},
    deliveryTime: DELIVERY_TIME,
  },
  {
    '@type': 'OfferShippingDetails',
    shippingRate: {'@type': 'MonetaryAmount', value: 20, currency: 'EUR'},
    shippingDestination: EU_UK.map((c) => ({
      '@type': 'DefinedRegion',
      addressCountry: c,
    })),
    deliveryTime: DELIVERY_TIME,
  },
];

function returnPolicy(countries: string[], free: boolean) {
  return {
    '@type': 'MerchantReturnPolicy',
    applicableCountry: countries,
    returnPolicyCategory: 'https://schema.org/MerchantReturnFiniteReturnWindow',
    merchantReturnDays: 14,
    returnMethod: 'https://schema.org/ReturnByMail',
    returnFees: free
      ? 'https://schema.org/FreeReturn'
      : 'https://schema.org/ReturnFeesCustomerResponsibility',
  };
}

function returnPolicies(freeInSwitzerland: boolean) {
  return [returnPolicy(['CH'], freeInSwitzerland), returnPolicy(EU_UK, false)];
}

export function productJsonLd({
  name,
  description,
  url,
  image,
  sku,
  price,
  currency,
  available,
  freeReturns = false,
}: {
  name: string;
  description?: string | null;
  url: string;
  image?: string | null;
  sku?: string | null;
  price?: string | null;
  currency?: string | null;
  available?: boolean | null;
  /** True when returns are free in Switzerland (e.g. the discovery kit). */
  freeReturns?: boolean;
}) {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name,
    ...(description ? {description: truncateDescription(description)} : {}),
    ...(image ? {image: [image]} : {}),
    ...(sku ? {sku} : {}),
    brand: {'@type': 'Brand', name: 'DECLIC'},
    ...(price && currency
      ? {
          offers: {
            '@type': 'Offer',
            url,
            price,
            priceCurrency: currency,
            itemCondition: 'https://schema.org/NewCondition',
            availability: available
              ? 'https://schema.org/InStock'
              : 'https://schema.org/OutOfStock',
            shippingDetails: SHIPPING_DETAILS,
            hasMerchantReturnPolicy: returnPolicies(freeReturns),
          },
        }
      : {}),
  };
}

/** Absolute URL of the current page, without query string. */
export function pageUrl(pathname: string) {
  return `${SITE_URL}${pathname === '/' ? '/' : pathname}`;
}
