<script setup lang="ts">
import type { ProductCard, StoreHome } from '~/types/api';

/** The pages behind "See all" on the home page: new arrivals, sale, best sellers. */
const route = useRoute();
const api = useApi();
const config = useRuntimeConfig();

const SECTIONS = {
  new: { title: 'New arrivals', line: 'The latest pieces, newest first.' },
  sale: { title: 'Sale', line: 'Marked down for now. Prices go back up when the sale ends.' },
  'best-sellers': { title: 'Best sellers', line: 'What people bought most in the last 30 days.' },
} as const;
type Section = keyof typeof SECTIONS;

const section = computed(() => String(route.params.section) as Section);
if (!(section.value in SECTIONS)) {
  throw createError({ statusCode: 404, statusMessage: 'Page not found', fatal: true });
}
const info = computed(() => SECTIONS[section.value]);
useHead({ title: () => `${info.value.title} · ${config.public.shopName}` });
useSeoMeta({ description: () => info.value.line });

// Sale: "Up to 30% off, ends 1 Jan" from the same cached answer as the home page.
const { data: home } = await useAsyncData('home', () => api.get<StoreHome>('/store/home'), {
  immediate: section.value === 'sale',
});
const saleLine = computed(() => {
  const sale = home.value?.sale;
  if (section.value !== 'sale' || !sale) return null;
  const ends = sale.endsAt ? `, ends ${formatShopTime(sale.endsAt).split(',')[0]}` : '';
  return `Up to ${sale.upToPercent}% off${ends}.`;
});

const { data: best, status } = await useAsyncData(
  'best-sellers-page',
  () => api.get<ProductCard[]>('/store/products/best-sellers', { limit: 24 }),
  { immediate: section.value === 'best-sellers' },
);
</script>

<template>
  <div class="mx-auto max-w-7xl px-4 sm:px-6">
    <BackLink fallback="/" class="-ml-0.5 mt-1" />
    <h1 class="display text-[64px] sm:text-[104px]" :class="section === 'sale' ? 'text-alert' : ''">
      {{ info.title }}
    </h1>
    <p class="mt-1 max-w-xl text-[15px] text-muted">{{ saleLine ?? info.line }}</p>

    <StoreProductBrowser v-if="section === 'new'" :base="{}" class="mt-6" />
    <StoreProductBrowser
      v-else-if="section === 'sale'"
      :base="{ onSale: true }"
      default-sort="discount"
      class="mt-6"
    />
    <template v-else>
      <p v-if="status === 'pending'" class="py-12 text-muted" role="status">Loading…</p>
      <p v-else-if="!best?.length" class="py-12 text-[15px]">Nothing sold yet this month.</p>
      <ol
        v-else
        class="-mx-4 mt-8 grid grid-cols-2 gap-x-0.5 gap-y-6 sm:mx-0 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-10 lg:grid-cols-4"
      >
        <li v-for="(product, i) in best" :key="product.id" class="relative">
          <span
            class="display pointer-events-none absolute -top-3 right-3 z-[1] text-[56px] text-white mix-blend-difference sm:right-2"
          >
            {{ i + 1 }}
          </span>
          <StoreProductCard :product="product" :eager="i < 4" />
        </li>
      </ol>
    </template>
  </div>
</template>
