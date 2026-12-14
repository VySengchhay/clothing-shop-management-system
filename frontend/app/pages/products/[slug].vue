<script setup lang="ts">
import type { ProductCard, ProductDetail } from '~/types/api';

const route = useRoute();
const api = useApi();
const bag = useBagStore();
const toast = useToast();
const config = useRuntimeConfig();
const slug = String(route.params.slug);

const { data: product } = await useAsyncData(`product:${slug}`, async () => {
  try {
    return await api.get<ProductDetail>(`/store/products/${slug}`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
});
if (!product.value) {
  throw createError({
    statusCode: 404,
    statusMessage: 'This product is not in the shop',
    fatal: true,
  });
}
const p = computed(() => product.value!);

// ── Colour and size ─────────────────────────────────────────
const firstInStock = p.value.colors.find((c) =>
  p.value.variants.some((v) => v.color === c && v.inStock),
);
const color = ref<string>(
  typeof route.query.color === 'string' && p.value.colors.includes(route.query.color)
    ? route.query.color
    : (firstInStock ?? p.value.colors[0] ?? ''),
);
const size = ref<string | null>(null);
const sizeError = ref(false);

const ofColor = computed(() => p.value.variants.filter((v) => v.color === color.value));
const sizes = computed(() =>
  p.value.sizes.map((s) => {
    const variant = ofColor.value.find((v) => v.size === s);
    return { size: s, variant, inStock: variant?.inStock ?? false };
  }),
);
const selected = computed(() => ofColor.value.find((v) => v.size === size.value) ?? null);
/** Price of the chosen size (or the colour's range); on sale also the price before. */
const price = computed(() => {
  const range = (values: string[]) => {
    const n = values.map(Number);
    return n.length ? { from: String(Math.min(...n)), to: String(Math.max(...n)) } : null;
  };
  if (selected.value)
    return {
      from: selected.value.price,
      to: selected.value.price,
      listFrom: selected.value.listPrice,
      listTo: selected.value.listPrice,
    };
  const now = range(ofColor.value.map((v) => v.price));
  const was = p.value.sale ? range(ofColor.value.map((v) => v.listPrice ?? v.price)) : null;
  return now ? { ...now, listFrom: was?.from ?? null, listTo: was?.to ?? null } : null;
});
const saleEnds = computed(() =>
  p.value.sale?.endsAt ? formatShopTime(p.value.sale.endsAt).split(',')[0] : null,
);
const colorInStock = computed(() => ofColor.value.some((v) => v.inStock));

function pickColor(value: string) {
  color.value = value;
  // Keep the size if this colour has it in stock.
  if (size.value && !ofColor.value.some((v) => v.size === size.value && v.inStock))
    size.value = null;
}
function pickSize(value: string) {
  size.value = value;
  sizeError.value = false;
}

// ── Pictures: the chosen colour's first ─────────────────────
const images = computed(() => {
  const forColor = (alt: string | null) =>
    alt?.toLowerCase().endsWith(`, ${color.value.toLowerCase()}`);
  const all = p.value.images.filter((i) => i.url);
  return [...all.filter((i) => forColor(i.alt)), ...all.filter((i) => !forColor(i.alt))];
});

// ── Add to bag ──────────────────────────────────────────────
const adding = ref(false);
async function addToBag() {
  if (!selected.value) {
    sizeError.value = true;
    return;
  }
  adding.value = true;
  try {
    await bag.add({
      variantId: selected.value.id,
      productName: p.value.name,
      slug: p.value.slug,
      size: selected.value.size,
      color: selected.value.color,
      unitPrice: selected.value.price,
      listPrice: selected.value.listPrice,
      imageUrl: images.value[0]?.thumbUrl ?? null,
    });
    toast.add({
      title: 'Added to your bag',
      description: `${p.value.name}, ${selected.value.color}, ${selected.value.size}`,
      actions: [{ label: 'View bag', to: '/bag', variant: 'outline' }],
    });
  } catch (error) {
    toast.add({ title: 'Not added', description: toApiError(error).message, color: 'error' });
  } finally {
    adding.value = false;
  }
}

// ── More from the same category ─────────────────────────────
const { data: related } = await useAsyncData(`related:${slug}`, () =>
  api
    .page<ProductCard>('/store/products', {
      category: p.value.category.slug,
      inStock: true,
      limit: 9,
    })
    .then((res) => res.data.filter((card) => card.id !== p.value.id).slice(0, 8))
    .catch(() => []),
);

// ── Page title, preview and product details for search engines ──
const lowest = Math.min(...p.value.variants.map((v) => Number(v.price)));
const highest = Math.max(...p.value.variants.map((v) => Number(v.price)));
useHead({
  title: `${p.value.name} · ${config.public.shopName}`,
  script: [
    {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: p.value.name,
        description: p.value.description ?? undefined,
        image: p.value.images.map((i) => i.url).filter(Boolean),
        sku: p.value.variants[0]?.sku,
        offers: {
          '@type': 'AggregateOffer',
          priceCurrency: 'USD',
          lowPrice: lowest.toFixed(2),
          highPrice: highest.toFixed(2),
          availability: p.value.inStock
            ? 'https://schema.org/InStock'
            : 'https://schema.org/OutOfStock',
        },
      }),
    },
  ],
});
useSeoMeta({
  description: p.value.description ?? `${p.value.name} at ${config.public.shopName}.`,
  ogTitle: p.value.name,
  ogImage: p.value.images[0]?.url ?? undefined,
});

// For "Recently viewed" on the home page.
const recent = useRecentlyViewed();
onMounted(() =>
  recent.remember({
    slug: p.value.slug,
    name: p.value.name,
    imageUrl: images.value[0]?.thumbUrl ?? null,
  }),
);
</script>

<template>
  <div class="mx-auto max-w-7xl sm:px-6">
    <BackLink :fallback="`/category/${p.category.slug}`" class="ml-3.5 mt-1 sm:ml-0" />
    <div class="lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:gap-10">
      <!-- Pictures: swipe on a phone, a column on a computer -->
      <section aria-label="Pictures" class="min-w-0">
        <div
          v-if="images.length"
          class="flex snap-x snap-mandatory gap-0.5 overflow-x-auto [scrollbar-width:none] lg:grid lg:grid-cols-2 lg:gap-2 lg:overflow-visible"
        >
          <div
            v-for="(image, i) in images"
            :key="image.id"
            class="aspect-[4/5] w-full shrink-0 snap-start bg-photo"
            :class="i === 0 ? 'lg:col-span-2' : ''"
          >
            <img
              :src="image.url!"
              :alt="image.alt ?? p.name"
              :loading="i === 0 ? 'eager' : 'lazy'"
              class="size-full object-cover"
            />
          </div>
        </div>
        <div v-else class="aspect-[4/5] bg-photo" />
        <p v-if="images.length > 1" class="mt-2 px-4 text-center text-xs text-muted lg:hidden">
          Swipe for {{ images.length - 1 }} more {{ images.length === 2 ? 'picture' : 'pictures' }}
        </p>
      </section>

      <section
        class="px-4 pt-5 sm:px-0 lg:sticky lg:top-20 lg:self-start lg:pt-0"
        aria-labelledby="product-name"
      >
        <nav aria-label="Breadcrumb" class="text-sm">
          <NuxtLink
            v-if="p.category.parent"
            :to="`/category/${p.category.parent.slug}`"
            class="text-muted hover:text-ink"
            >{{ p.category.parent.name }}</NuxtLink
          >
          <span v-if="p.category.parent" class="px-1.5 text-muted" aria-hidden="true">/</span>
          <NuxtLink :to="`/category/${p.category.slug}`" class="text-muted hover:text-ink">{{
            p.category.name
          }}</NuxtLink>
        </nav>
        <h1 id="product-name" class="mt-2 text-[26px] font-semibold leading-tight sm:text-3xl">
          {{ p.name }}
        </h1>
        <p v-if="price" class="display mt-2 text-[44px]">
          <StorePriceTag
            :from="price.from"
            :to="price.to"
            :list-from="price.listFrom"
            :list-to="price.listTo"
          />
        </p>
        <p v-if="p.sale" class="mt-1 text-[15px] font-semibold text-alert">
          {{ p.sale.percent }}% off{{ saleEnds ? ` until ${saleEnds}` : '' }}
        </p>

        <!-- Colour -->
        <fieldset class="mt-6">
          <legend class="text-sm">
            Colour: <span class="font-semibold">{{ color }}</span>
            <span v-if="!colorInStock" class="text-alert"> (sold out)</span>
          </legend>
          <div class="mt-2 flex flex-wrap gap-2">
            <button
              v-for="c in p.colors"
              :key="c"
              type="button"
              :aria-label="c"
              :aria-pressed="c === color"
              class="grid size-11 place-items-center rounded-full ring-offset-2"
              :class="c === color ? 'ring-2 ring-ink' : 'hover:ring-1 hover:ring-[#bdbdbd]'"
              @click="pickColor(c)"
            >
              <span
                class="size-8 rounded-full"
                :class="swatchNeedsOutline(c) ? 'ring-1 ring-line' : ''"
                :style="{ background: swatch(c) }"
              />
            </button>
          </div>
        </fieldset>

        <!-- Size -->
        <fieldset class="mt-6" :aria-describedby="sizeError ? 'size-error' : undefined">
          <legend class="text-sm">Size</legend>
          <div class="mt-2 grid grid-cols-4 gap-1.5 sm:grid-cols-5">
            <button
              v-for="option in sizes"
              :key="option.size"
              type="button"
              :disabled="!option.inStock"
              :aria-pressed="option.size === size"
              :aria-label="option.inStock ? option.size : `${option.size}, sold out`"
              class="h-12 border text-[15px] font-medium"
              :class="[
                option.size === size
                  ? 'border-ink bg-ink text-white'
                  : 'border-[#d9d9d9] hover:border-ink',
                !option.inStock
                  ? 'cursor-not-allowed border-line text-[#a3a3a3] line-through hover:border-line'
                  : '',
              ]"
              @click="pickSize(option.size)"
            >
              {{ option.size }}
            </button>
          </div>
          <p v-if="sizeError" id="size-error" class="mt-2 text-sm text-alert" role="alert">
            Choose a size first.
          </p>
          <p
            v-else-if="selected && selected.available <= 4"
            class="mt-2 text-sm"
            aria-live="polite"
          >
            Only {{ selected.available }} left in {{ selected.size }}.
          </p>
        </fieldset>

        <UButton
          class="mt-6"
          size="xl"
          block
          :loading="adding"
          :disabled="!colorInStock"
          :label="colorInStock ? 'Add to bag' : 'Sold out in this colour'"
          @click="addToBag"
        />

        <div class="mt-6 border-t border-line pt-4 text-sm leading-relaxed">
          <p v-if="p.description">{{ p.description }}</p>
          <ul class="mt-3 space-y-1 text-muted">
            <li>Pay with any Cambodian bank app (Bakong KHQR).</li>
            <li>Pick up at the shop, usually ready the same day.</li>
          </ul>
        </div>
      </section>
    </div>

    <section v-if="related?.length" class="mt-16" aria-labelledby="related-heading">
      <h2 id="related-heading" class="px-4 text-[15px] font-semibold sm:px-0">
        More in {{ p.category.name }}
      </h2>
      <div class="mt-3 grid grid-cols-2 gap-x-0.5 gap-y-6 sm:grid-cols-4 sm:gap-x-4">
        <StoreProductCard v-for="card in related" :key="card.id" :product="card" />
      </div>
    </section>
  </div>
</template>
