import type {Route} from './+types/sitemap.$type.$page[.xml]';
import {getSitemap} from '@shopify/hydrogen';
import {SUPPORTED_LOCALES} from '~/lib/i18n';

// Languages that have their own URL prefix (e.g. /DE-CH). The default
// language (English, no prefix) is the main link of each sitemap entry.
const SITEMAP_LOCALES = SUPPORTED_LOCALES.filter((l) => l.pathPrefix !== '').map(
  (l) => `${l.language}-${l.country}`,
);

export async function loader({
  request,
  params,
  context: {storefront},
}: Route.LoaderArgs) {
  const response = await getSitemap({
    storefront,
    request,
    params,
    locales: SITEMAP_LOCALES,
    getLink: ({type, baseUrl, handle, locale}) => {
      if (!locale) return `${baseUrl}/${type}/${handle}`;
      return `${baseUrl}/${locale}/${type}/${handle}`;
    },
  });

  response.headers.set('Cache-Control', `max-age=${60 * 60 * 24}`);

  return response;
}
