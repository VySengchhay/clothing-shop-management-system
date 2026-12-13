<script setup lang="ts">
import type { Category, ProductCard } from '~/types/api';

const api = useApi();
const config = useRuntimeConfig();
useHead({ title: config.public.shopName });
useSeoMeta({
  description:
    'Clothes for women, men and kids. Order online, pay with Bakong, pick up at the shop.',
});

const [{ data: categories }, { data: products }] = await Promise.all([
  useAsyncData('home-categories', () => api.get<Category[]>('/store/categories')),
  useAsyncData('home-products', () =>
    api.page<ProductCard>('/store/products', { sort: 'newest', inStock: true, limit: 36 }),
  ),
]);

// Women first: the order shoppers expect, whatever order the admin created them in.
const ORDER = ['women', 'men', 'kids'];
const topCategories = computed(() =>
  [...(categories.value ?? [])].sort(
    (a, b) => (ORDER.indexOf(a.slug) + 1 || 99) - (ORDER.indexOf(b.slug) + 1 || 99),
  ),
);
/** Newest first, but taking turns between categories, so the page is not all one kind. */
const mixed = computed(() => {
  const groups = new Map<string, ProductCard[]>();
  for (const product of products.value?.data ?? []) {
    const list = groups.get(product.category.slug) ?? [];
    list.push(product);
    groups.set(product.category.slug, list);
  }
  const lists = [...groups.values()];
  const result: ProductCard[] = [];
  for (let i = 0; result.length < 9 && lists.some((l) => l[i]); i++) {
    for (const list of lists) if (list[i] && result.length < 9) result.push(list[i]!);
  }
  return result;
});
const hero = computed(() => mixed.value[0] ?? null);
const latest = computed(() => mixed.value.slice(1));
</script>

<template>
  <div>
    <nav
      aria-label="Categories"
      class="mx-auto flex max-w-7xl gap-5 overflow-x-auto px-4 pb-4 pt-1 [scrollbar-width:none] sm:px-6"
    >
      <NuxtLink
        v-for="(category, i) in topCategories"
        :key="category.id"
        :to="`/category/${category.slug}`"
        class="display shrink-0 text-[58px] sm:text-[88px]"
        :class="i === 0 ? 'text-ink' : 'text-[#8c8c8c] hover:text-ink'"
        >{{ category.name }}</NuxtLink
      >
    </nav>

    <div class="mx-auto max-w-7xl sm:px-6">
      <NuxtLink
        v-if="hero"
        :to="`/products/${hero.slug}`"
        class="group block sm:grid sm:grid-cols-[3fr_2fr] sm:items-end sm:gap-8"
      >
        <div class="aspect-[4/5] overflow-hidden bg-photo sm:aspect-[5/4]">
          <img
            v-if="hero.image?.url"
            :src="hero.image.url"
            :alt="hero.image.alt ?? hero.name"
            class="size-full object-cover"
          />
        </div>
        <div class="flex items-baseline justify-between px-4 pt-3 sm:block sm:px-0">
          <p class="text-[15px] font-medium sm:text-xl">{{ hero.name }}</p>
          <p class="text-[15px] font-medium sm:mt-1 sm:text-xl">
            {{ priceRange(hero.priceFrom, hero.priceTo) }}
          </p>
          <p class="hidden text-muted sm:mt-2 sm:block">
            {{ hero.colors.length }} colours, sizes {{ hero.sizes[0] }} to {{ hero.sizes.at(-1) }}
          </p>
        </div>
      </NuxtLink>
    </div>

    <section class="mx-auto mt-12 max-w-7xl sm:px-6" aria-labelledby="new-heading">
      <div class="flex items-baseline justify-between px-4 sm:px-0">
        <h2 id="new-heading" class="text-[15px] font-semibold">New this week</h2>
        <NuxtLink to="/search?sort=newest" class="text-sm underline underline-offset-4"
          >See all</NuxtLink
        >
      </div>
      <div class="mt-3 grid grid-cols-2 gap-x-0.5 gap-y-5 sm:grid-cols-4 sm:gap-x-4 sm:gap-y-8">
        <StoreProductCard
          v-for="(product, i) in latest"
          :key="product.id"
          :product="product"
          :eager="i < 2"
        />
      </div>
    </section>
  </div>
</template>
