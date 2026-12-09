import {redirect, useLoaderData, Link, Await, useLocation} from 'react-router';
import type {Route} from './+types/products.$handle';
import {buildSeoMeta, pageUrl, productJsonLd} from '~/lib/seo';
import {
  getSelectedProductOptions,
  Analytics,
  useOptimisticVariant,
  getProductOptions,
  getAdjacentAndFirstAvailableVariants,
  useSelectedOptionInUrlParam,
} from '@shopify/hydrogen';
import {Reveal} from '~/components/Reveal';

import {ProductPrice} from '~/components/ProductPrice';
import {getPaginationVariables, Image} from '@shopify/hydrogen';
import {Accordion, AccordionItem} from '~/components/Accordion';

import {ProductImage} from '~/components/ProductImage';
import {ProductForm} from '~/components/ProductForm';
import {redirectIfHandleIsLocalized} from '~/lib/redirect';
import {useState, useEffect, Suspense} from 'react';
import {RichText} from '@shopify/hydrogen';
import ArrowSvg from '../assets/arrow.svg'; // adjust path as needed
import {STYLE_MAP, STYLE_MAP_LENGTH} from '~/lib/styleMap';
import {AnimatePresence, motion} from 'framer-motion';
import {useTranslation} from '~/lib/useTranslation';
import {getCurrentLocale} from '~/lib/i18n';

export const meta: Route.MetaFunction = ({data, location}) => {
  const product = data?.product;
  const variant = product?.selectedOrFirstAvailableVariant;
  return buildSeoMeta({
    title: product?.seo?.title || `DECLIC | ${product?.title ?? ''}`,
    description: product?.seo?.description || product?.description,
    pathname: location.pathname,
    image: variant?.image?.url,
    jsonLd: product
      ? productJsonLd({
          name: product.title,
          description: product.seo?.description || product.description,
          url: pageUrl(location.pathname),
          image: variant?.image?.url,
          sku: variant?.sku,
          price: variant?.price?.amount,
          currency: variant?.price?.currencyCode,
          available: variant?.availableForSale,
          freeReturns: product.handle === 'premier-declic',
        })
      : undefined,
  });
};

export async function loader(args: Route.LoaderArgs) {
  const deferredData = loadDeferredData(args);
  const criticalData = await loadCriticalData(args);
  return {...deferredData, ...criticalData};
}

async function loadCriticalData({context, params, request}: Route.LoaderArgs) {
  const {handle} = params;
  const {storefront} = context;

  if (!handle) {
    throw new Error('Expected product handle to be defined');
  }

  const requestedOptions = await optionsFromVariantParam(
    storefront,
    request,
    getSelectedProductOptions(request).filter(
      (o) => !NON_OPTION_PARAMS.test(o.name),
    ),
  );
  const [{product: queriedProduct}] = await Promise.all([
    storefront.query(PRODUCT_QUERY, {
      variables: {handle, selectedOptions: requestedOptions},
    }),
  ]);

  if (!queriedProduct?.id) {
    await redirectOldBlackProduct(storefront, handle, request);
    throw new Response(null, {status: 404});
  }

  const product = completePartialSelection(queriedProduct, requestedOptions);

  redirectIfHandleIsLocalized(request, {handle, data: product});

  const recommendations = storefront
    .query(CYL_PRODUCTS_QUERY, {
      variables: {
        country: storefront.i18n.country,
        language: storefront.i18n.language,
      },
    })
    .then((d) =>
      (d.products?.nodes ?? []).filter((p: any) => p.id !== product.id),
    )
    .catch(() => []);

  return {
    product,
    recommendations,
  };
}

/**
 * Links to a product often carry only the colour (e.g. ?Color=Black).
 * The Storefront API needs every option to match a variant, otherwise it
 * falls back to the first available one (white). When the URL gives only
 * some options, use the first available variant that has those options.
 */
function completePartialSelection<
  P extends {
    options: Array<{
      name: string;
      optionValues: Array<{
        firstSelectableVariant?: {
          selectedOptions: Array<{name: string; value: string}>;
        } | null;
      }>;
    }>;
    selectedOrFirstAvailableVariant?: {
      selectedOptions: Array<{name: string; value: string}>;
    } | null;
  },
>(product: P, requested: Array<{name: string; value: string}>): P {
  const optionNames = new Set(
    product.options.map((o) => o.name.toLowerCase()),
  );
  const wanted = requested.filter((o) =>
    optionNames.has(o.name.toLowerCase()),
  );
  if (!wanted.length) return product;

  const matches = (
    variant?: {selectedOptions: Array<{name: string; value: string}>} | null,
  ) =>
    Boolean(variant) &&
    wanted.every((w) =>
      variant!.selectedOptions.some(
        (s) =>
          s.name.toLowerCase() === w.name.toLowerCase() &&
          s.value.toLowerCase() === w.value.toLowerCase(),
      ),
    );

  if (matches(product.selectedOrFirstAvailableVariant)) return product;

  const candidate = product.options
    .flatMap((o) => o.optionValues.map((v) => v.firstSelectableVariant))
    .find((v) => matches(v));

  return candidate
    ? ({...product, selectedOrFirstAvailableVariant: candidate} as P)
    : product;
}

/**
 * Google Shopping (and Shopify) link to a precise variant with
 * ?variant=<id>. Turn it into its options (colour, size) so the page opens
 * on that variant instead of the first one.
 */
// URL parameters that are never product options (Google Shopping, ads,
// tracking). They must not be sent to Shopify as colour or size.
const NON_OPTION_PARAMS =
  /^(country|currency|variant|gclid|gbraid|wbraid|srsltid|fbclid|_pos|_sid|_ss|utm_.*)$/i;

async function optionsFromVariantParam(
  storefront: Route.LoaderArgs['context']['storefront'],
  request: Request,
  options: Array<{name: string; value: string}>,
) {
  const variantId = new URL(request.url).searchParams.get('variant');
  if (!variantId || !/^\d+$/.test(variantId)) return options;
  const {node} = await storefront.query(VARIANT_OPTIONS_QUERY, {
    variables: {id: `gid://shopify/ProductVariant/${variantId}`},
  });
  const selected = (node as {selectedOptions?: Array<{name: string; value: string}>} | null)
    ?.selectedOptions;
  return selected?.length ? selected : options;
}

const VARIANT_OPTIONS_QUERY = `#graphql
  query VariantOptions(
    $id: ID!
    $country: CountryCode
    $language: LanguageCode
  ) @inContext(country: $country, language: $language) {
    node(id: $id) {
      ... on ProductVariant {
        selectedOptions {
          name
          value
        }
      }
    }
  }
` as const;

const BLACK_VALUES = new Set(['black', 'noir', 'nero', 'schwarz']);

/**
 * The black pieces used to be separate products ending in "-bk" (now
 * unpublished). Old links to them go to the current product ("-wh") with
 * black selected.
 */
async function redirectOldBlackProduct(
  storefront: Route.LoaderArgs['context']['storefront'],
  handle: string | undefined,
  request: Request,
) {
  if (!handle || !handle.endsWith('-bk')) return;
  const newHandle = handle.replace(/-bk$/, '-wh');
  const {product} = await storefront.query(OLD_BLACK_PRODUCT_QUERY, {
    variables: {handle: newHandle},
  });
  if (!product?.id) return;

  const colorOption = product.options.find((option) =>
    option.optionValues.some((v) => BLACK_VALUES.has(v.name.toLowerCase())),
  );
  const black = colorOption?.optionValues.find((v) =>
    BLACK_VALUES.has(v.name.toLowerCase()),
  );
  const prefix = new URL(request.url).pathname.split('/products/')[0];
  const query =
    colorOption && black
      ? `?${encodeURIComponent(colorOption.name)}=${encodeURIComponent(black.name)}`
      : '';
  throw redirect(`${prefix}/products/${newHandle}${query}`, 301);
}

const OLD_BLACK_PRODUCT_QUERY = `#graphql
  query OldBlackProduct(
    $handle: String!
    $country: CountryCode
    $language: LanguageCode
  ) @inContext(country: $country, language: $language) {
    product(handle: $handle) {
      id
      options {
        name
        optionValues {
          name
        }
      }
    }
  }
` as const;

function loadDeferredData({context, params}: Route.LoaderArgs) {
  return {};
}

export default function Product() {
  const {t} = useTranslation();
  const {pathname} = useLocation();
  const {pathPrefix} = getCurrentLocale(pathname);

  const {product, recommendations} = useLoaderData<typeof loader>();

  const selectedVariant = useOptimisticVariant(
    product.selectedOrFirstAvailableVariant,
    getAdjacentAndFirstAvailableVariants(product),
  );

  // Featured image state, synced to selected variant
  const [featuredImage, setFeaturedImage] = useState(selectedVariant?.image);

  useEffect(() => {
    setFeaturedImage(selectedVariant?.image);
  }, [selectedVariant]);

  useSelectedOptionInUrlParam(selectedVariant.selectedOptions);

  const productOptions = getProductOptions({
    ...product,
    selectedOrFirstAvailableVariant: selectedVariant,
  });

  const {title, descriptionHtml} = product;

  const [currentStyle, setCurrentStyle] = useState(5);

  const handleThumbnailClick = (image: typeof selectedVariant.image) => {
    setFeaturedImage(image);
    setCurrentStyle((s) => (s + 1) % STYLE_MAP_LENGTH);
  };

  // --- Information panels from metafield ---
  const informationPanels = product.informationPanels?.references?.nodes ?? [];

  return (
    <Reveal>
      <div className="w-full h-full p-4">
        {/* Back to shop */}
        <Link
          to={pathPrefix + '/pages/shop'}
          className="inline-flex items-center gap-2 mb-6 transition-transform duration-200 group"
        >
          <img
            src={ArrowSvg}
            alt="arrow"
            className="w-4 h-4 scale-x-[-1]
          transition-transform duration-200 ease-out
          group-hover:translate-x-[-5px]"
          />
          {t('product.backToShop')}
        </Link>

        <div className="grid grid-cols-6 lg:grid-cols-12 gap-4 h-auto lg:min-h-[80vh] lg:overflow-hidden">
          {/* Thumbnail Column */}
          <div className="row-start-2 col-span-6 flex flex-row overflow-x-auto gap-2 lg:row-start-1 lg:col-start-1 lg:col-span-1 lg:h-[80vh] lg:overflow-x-hidden lg:overflow-y-auto lg:flex-col">
            {product.media.edges.map((media) => (
              <button
                key={media.node.id}
                onClick={() => handleThumbnailClick(media.node.image)}
                className={`w-16 lg:w-full shrink-0 rounded-lg overflow-hidden group border-2 transition-all ${
                  featuredImage?.url === media.node.image.url
                    ? 'border-black'
                    : 'border-transparent hover:border-gray-300'
                }`}
              >
                <div className="aspect-[4/5] overflow-hidden">
                  <img
                    src={media.node.image.url}
                    alt={media.node.image.altText || ''}
                    className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-110"
                    loading="lazy"
                  />
                </div>
              </button>
            ))}
          </div>

          {/* Main Image Column */}
          <div className="row-start-1 col-span-6 md:col-span-4 md:col-start-2 lg:col-start-2 lg:col-span-5 aspect-[4/5] lg:aspect-auto lg:h-[80vh] min-h-0 relative">
            <div className="absolute inset-0 w-full h-full">
              <div
                className={`w-full h-full overflow-hidden ${STYLE_MAP[currentStyle]} bg-[#f9f9f9] transition-[border-radius] duration-700 ease-in-out`}
              >
                <AnimatePresence mode="wait">
                  <motion.div
                    key={featuredImage?.url ?? 'empty'}
                    className="w-full h-full"
                    initial={{opacity: 0}}
                    animate={{opacity: 1}}
                    exit={{opacity: 0}}
                    transition={{duration: 0.25, ease: 'easeInOut'}}
                  >
                    <ProductImage image={featuredImage} />
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </div>

          {/* Info Column */}
          <div className="row-start-3 col-span-6 md:col-span-4 lg:row-start-1 lg:col-span-4 md:col-start-2 lg:col-start-8 flex flex-col pt-4">
            <header className="mb-8">
              <h1 className="text-title">{title}</h1>
              <div
                className=""
                dangerouslySetInnerHTML={{__html: descriptionHtml}}
              />
            </header>

            {/* Price and Form Section */}
            <section className="space-y-8">
              <ProductForm
                productOptions={productOptions}
                selectedVariant={selectedVariant}
              />
            </section>

            {/* Information panels accordion (from information_panels metafield) */}
            {informationPanels.length > 0 && (
              <section className="mt-4 pt-4">
                <Accordion>
                  {informationPanels.map((panel: any, index: number) => {
                    const panelTitle =
                      panel.title?.value || `Panel ${index + 1}`;
                    const panelContent = panel.content?.value || '';

                    return (
                      <AccordionItem
                        key={panel.id ?? `${panelTitle}-${index}`}
                        title={panelTitle}
                        defaultOpen={false}
                      >
                        <RichText className="max-w-none" data={panelContent} />
                      </AccordionItem>
                    );
                  })}
                </Accordion>
              </section>
            )}

            {/* "Complete your look" Section */}
            <footer className="mt-4">
              <h3 className="mb-4">{t('product.completeYourLook')}</h3>
              <Suspense
                fallback={
                  <div className="grid grid-cols-4 gap-3">
                    {[0, 1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="aspect-square bg-gray-100 rounded-[30px] overflow-hidden"
                      >
                        <div className="w-full h-full bg-[#dcdcdc] animate-pulse" />
                      </div>
                    ))}
                  </div>
                }
              >
                <Await resolve={recommendations}>
                  {(recs: any[]) => {
                    const COLOR_NAMES = new Set(['color', 'couleur', 'colore', 'farbe']);
                    const BLACK_TERMS = new Set(['black', 'noir', 'nero', 'schwarz']);
                    const WHITE_TERMS = new Set(['white', 'blanc', 'bianco', 'weiss', 'weiß']);

                    const tiles = recs
                      .slice(0, 8)
                      .map((rec: any, i: number) => {
                        const variants = rec.variants?.nodes ?? [];
                        let blackImg = null,
                          whiteImg = null;
                        for (const v of variants) {
                          const colorOpt = v.selectedOptions?.find((o: any) =>
                            COLOR_NAMES.has(o.name?.toLowerCase() ?? ''),
                          );
                          const colorVal = colorOpt?.value?.toLowerCase() ?? '';
                          if (!blackImg && BLACK_TERMS.has(colorVal) && v.image)
                            blackImg = v.image;
                          if (!whiteImg && WHITE_TERMS.has(colorVal) && v.image)
                            whiteImg = v.image;
                        }
                        // Alternate: even index prefers black, odd prefers white
                        const img =
                          (i % 2 === 0
                            ? (blackImg ?? whiteImg)
                            : (whiteImg ?? blackImg)) ??
                          rec.featuredImage ??
                          variants[0]?.image ??
                          null;
                        return {rec, img};
                      })
                      .filter(({img}: any) => img !== null)
                      .slice(0, 4);

                    return tiles.length > 0 ? (
                      <div className="grid grid-cols-4 gap-3">
                        {tiles.map(({rec, img}: any) => (
                          <Link
                            key={rec.id}
                            to={`/products/${rec.handle}`}
                            prefetch="intent"
                            className="aspect-square overflow-hidden rounded-[30px] bg-[#f9f9f9] block hover:opacity-80 transition-opacity"
                          >
                            {img && (
                              <img
                                src={img.url}
                                alt={img.altText || rec.title}
                                className="w-full h-full object-cover"
                                loading="lazy"
                              />
                            )}
                          </Link>
                        ))}
                      </div>
                    ) : null;
                  }}
                </Await>
              </Suspense>
            </footer>
          </div>
        </div>

        <Analytics.ProductView
          data={{
            products: [
              {
                id: product.id,
                title: product.title,
                price: selectedVariant?.price.amount || '0',
                vendor: product.vendor,
                variantId: selectedVariant?.id || '',
                variantTitle: selectedVariant?.title || '',
                quantity: 1,
              },
            ],
          }}
        />
      </div>
    </Reveal>
  );
}
const PRODUCT_VARIANT_FRAGMENT = `#graphql
  fragment ProductVariant on ProductVariant {
    availableForSale
    compareAtPrice {
      amount
      currencyCode
    }
    id
    image {
      __typename
      id
      url
      altText
      width
      height
    }
    price {
      amount
      currencyCode
    }
    product {
      title
      handle
    }
    selectedOptions {
      name
      value
    }
    sku
    title
    unitPrice {
      amount
      currencyCode
    }
  }
` as const;

const PRODUCT_FRAGMENT = `#graphql
  fragment Product on Product {
  id
  title
  vendor
  handle
  descriptionHtml
  description
  encodedVariantExistence
  encodedVariantAvailability

  # NEW: product-level media gallery
  media(first: 20) {
    edges {
      node {
        __typename
        ... on MediaImage {
          id
          image {
            url
            altText
            width
            height
          }
        }
        ... on Video {
          id
          sources {
            url
            mimeType
          }
        }
        ... on Model3d {
          id
          sources {
            url
          }
        }
        ... on ExternalVideo {
          id
          embeddedUrl
        }
      }
    }
  }

  options {
    name
    optionValues {
      name
      firstSelectableVariant {
        ...ProductVariant
      }
      swatch {
        color
        image {
          previewImage {
            url
          }
        }
      }
    }
  }

  selectedOrFirstAvailableVariant(
    selectedOptions: $selectedOptions
    ignoreUnknownOptions: true
    caseInsensitiveMatch: true
  ) {
    ...ProductVariant
  }

  adjacentVariants(selectedOptions: $selectedOptions) {
    ...ProductVariant
  }

  seo {
    description
    title
  }

  # NEW: Information panels → list of $app:information_panel metaobjects
  informationPanels: metafield(namespace: "custom", key: "information_panels") {
    references(first: 20) {
      nodes {
        ... on Metaobject {
          type
          title: field(key: "title") {
            value
          }
          content: field(key: "content") {
            value
          }
        }
      }
    }
  }
}
  ${PRODUCT_VARIANT_FRAGMENT}
` as const;

const PRODUCT_QUERY = `#graphql
  query Product(
    $country: CountryCode
    $handle: String!
    $language: LanguageCode
    $selectedOptions: [SelectedOptionInput!]!
  ) @inContext(country: $country, language: $language) {
    product(handle: $handle) {
      ...Product
    }
  }
  ${PRODUCT_FRAGMENT}
` as const;

const CYL_PRODUCTS_QUERY = `#graphql
  query CYLProducts(
    $country: CountryCode
    $language: LanguageCode
  ) @inContext(country: $country, language: $language) {
    products(first: 20, sortKey: BEST_SELLING) {
      nodes {
        id
        title
        handle
        featuredImage {
          url
          altText
        }
        variants(first: 10) {
          nodes {
            id
            image {
              url
              altText
            }
            selectedOptions {
              name
              value
            }
          }
        }
      }
    }
  }
` as const;
