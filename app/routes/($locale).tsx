import {redirect} from 'react-router';
import type {LoaderFunctionArgs} from '@shopify/remix-oxygen';
import {SUPPORTED_LOCALES} from '~/lib/i18n';

// Shopify's own language folders (/fr, /de, /it, /en) are sometimes picked up
// by Google. Send them to this site's Swiss language folders.
const SHOPIFY_LANGUAGE_FOLDERS: Record<string, string> = {
  en: '',
  fr: '/FR-CH',
  de: '/DE-CH',
  it: '/IT-CH',
};

export async function loader({params, request}: LoaderFunctionArgs) {
  const folder = params.locale?.toLowerCase();
  if (folder && folder in SHOPIFY_LANGUAGE_FOLDERS) {
    const url = new URL(request.url);
    const rest = url.pathname.replace(/^\/[^/]+/, '');
    const target = `${SHOPIFY_LANGUAGE_FOLDERS[folder]}${rest}` || '/';
    throw redirect(`${target}${url.search}`, 301);
  }

  // If a locale param is present, validate it against the supported locales list.
  // This avoids relying on context.storefront.i18n, which can be stale during
  // client-side navigation (root loader has shouldRevalidate: false).
  if (params.locale) {
    const isValid = SUPPORTED_LOCALES.some(
      (l) =>
        l.pathPrefix !== '' &&
        l.pathPrefix.slice(1).toLowerCase() === params.locale!.toLowerCase(),
    );
    if (!isValid) {
      throw new Response(null, {status: 404});
    }
  }

  return null;
}
