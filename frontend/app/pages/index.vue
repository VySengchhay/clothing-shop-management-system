<script setup lang="ts">
import type { StoreHome } from '~/types/api';

const api = useApi();
const config = useRuntimeConfig();
useHead({ title: config.public.shopName });
useSeoMeta({
  description:
    'Clothes for women, men and kids. Order online, pay with Bakong, pick up at the shop.',
});

const [{ data: categories }, { data: home }] = await Promise.all([
  useCategories(),
  useAsyncData('home', () => api.get<StoreHome>('/store/home')),
]);

const topCategories = computed(() => categories.value ?? []);
const hero = computed(() => home.value?.featured ?? null);
const sale = computed(() => home.value?.sale ?? null);
const shop = computed(() => home.value?.shop ?? null);
const tiles = computed(() => (home.value?.categories ?? []).slice(0, 4));

const saleEnds = computed(() =>
  sale.value?.endsAt ? formatShopTime(sale.value.endsAt).split(',')[0] : null,
);

const MARQUEE = [
  'New pieces every week',
  'Pay with Bakong',
  'Collect at the shop',
  'Sizes XS to 2XL',
];

const STEPS = [
  {
    title: 'Choose and pay',
    text: 'Add what you like to your bag and pay by scanning the Bakong QR code.',
  },
  {
    title: 'Get your code',
    text: 'A 6-letter pickup code appears as soon as you pay. It is also in your orders.',
  },
  { title: 'Collect it', text: 'Show the code at the shop. We keep your order for 7 days.' },
];

const recent = useRecentlyViewed();
onMounted(recent.load);
const recentItems = computed(() => recent.items.value.filter((p) => p.slug !== hero.value?.slug));
</script>

<template>
  <div>
    <!-- One line of news: the sale when there is one, otherwise how buying works -->
    <NuxtLink
      v-if="sale"
      to="/shop/sale"
      class="block bg-ink px-4 py-2.5 text-center text-[13px] font-medium text-white hover:underline"
    >
      Sale: up to {{ sale.upToPercent }}% off{{ saleEnds ? ` until ${saleEnds}` : '' }}. Shop the
      sale
    </NuxtLink>
    <p v-else class="bg-ink px-4 py-2.5 text-center text-[13px] text-white">
      Order online, pay with Bakong, collect at our shop in Phnom Penh.
    </p>

    <nav
      aria-label="Categories"
      class="mx-auto flex max-w-7xl gap-5 overflow-x-auto px-4 pb-4 pt-3 [scrollbar-width:none] sm:px-6"
    >
      <NuxtLink
        v-for="(category, i) in topCategories"
        :key="category.id"
        :to="`/category/${category.slug}`"
        class="display shrink-0 text-[58px] transition-colors duration-200 sm:text-[88px]"
        :class="i === 0 ? 'text-ink' : 'text-[#8c8c8c] hover:text-ink'"
        >{{ category.name }}</NuxtLink
      >
    </nav>

    <!-- Featured product: the page's one entrance animation -->
    <div class="mx-auto max-w-7xl sm:px-6">
      <NuxtLink
        v-if="hero"
        :to="`/products/${hero.slug}`"
        class="group block sm:grid sm:grid-cols-[3fr_2fr] sm:items-end sm:gap-8"
      >
        <div class="hero-photo relative aspect-[4/5] overflow-hidden bg-photo sm:aspect-[5/4]">
          <img
            v-if="hero.image?.url"
            :src="hero.image.url"
            :alt="hero.image.alt ?? hero.name"
            fetchpriority="high"
            class="hero-img size-full object-cover"
          />
          <span
            v-if="hero.sale"
            class="absolute left-0 top-0 bg-alert px-3 py-1.5 text-[15px] font-semibold text-white"
            >−{{ hero.sale.percent }}%</span
          >
        </div>
        <div class="hero-text flex items-baseline justify-between px-4 pt-3 sm:block sm:px-0">
          <p class="text-[15px] font-medium sm:text-2xl">{{ hero.name }}</p>
          <p class="text-[15px] font-medium sm:mt-1 sm:text-2xl">
            <StorePriceTag
              :from="hero.priceFrom"
              :to="hero.priceTo"
              :list-from="hero.sale?.listFrom"
              :list-to="hero.sale?.listTo"
            />
          </p>
          <p class="hidden text-muted sm:mt-2 sm:block">
            {{ hero.colors.length }} {{ hero.colors.length === 1 ? 'colour' : 'colours' }}, sizes
            {{ hero.sizes[0] }} to {{ hero.sizes.at(-1) }}
          </p>
          <span
            class="mt-6 hidden items-center gap-1.5 text-[15px] font-semibold underline decoration-1 underline-offset-[6px] group-hover:decoration-2 sm:inline-flex"
          >
            Shop now
            <UIcon
              name="i-lucide-arrow-right"
              class="size-4 transition-transform duration-200 group-hover:translate-x-1"
              aria-hidden="true"
            />
          </span>
        </div>
      </NuxtLink>
    </div>

    <!-- New arrivals -->
    <section
      v-if="home?.newArrivals.length"
      class="mx-auto mt-16 max-w-7xl sm:mt-24 sm:px-6"
      aria-labelledby="new-h"
    >
      <HomeSectionHead id="new-h" title="New in" to="/shop/new" />
      <div class="mt-4 grid grid-cols-2 gap-x-0.5 gap-y-6 sm:grid-cols-4 sm:gap-x-4 sm:gap-y-10">
        <StoreProductCard
          v-for="product in home.newArrivals"
          :key="product.id"
          :product="product"
        />
      </div>
    </section>

    <!-- Sale: the loud part -->
    <section v-if="sale && home?.onSale.length" class="mt-16 sm:mt-24" aria-label="Sale">
      <HomeSaleBand
        :up-to-percent="sale.upToPercent"
        :ends-at="sale.endsAt"
        :products="sale.products"
      />
      <div class="mx-auto mt-6 max-w-7xl sm:px-6">
        <HomeProductRail :products="home.onSale" label="On sale" />
      </div>
    </section>

    <div class="mt-16 sm:mt-24">
      <HomeMarquee :items="MARQUEE" />
    </div>

    <!-- Best sellers -->
    <section
      v-if="home?.bestSellers.length"
      class="mx-auto mt-16 max-w-7xl sm:mt-24 sm:px-6"
      aria-labelledby="best-h"
    >
      <HomeSectionHead id="best-h" title="Best sellers" to="/shop/best-sellers" />
      <p class="mt-1 px-4 text-[15px] text-muted sm:px-0">Most bought in the last 30 days.</p>
      <div class="mt-6">
        <HomeProductRail :products="home.bestSellers" ranked label="Best sellers" />
      </div>
    </section>

    <!-- Shop by category -->
    <section
      v-if="tiles.length"
      class="mx-auto mt-16 max-w-7xl sm:mt-24 sm:px-6"
      aria-labelledby="cat-h"
    >
      <HomeSectionHead id="cat-h" title="Shop by category" />
      <ul class="mt-4 grid grid-cols-2 gap-0.5 sm:gap-4 lg:grid-cols-4">
        <li v-for="tile in tiles" :key="tile.id">
          <NuxtLink :to="`/category/${tile.slug}`" class="group block">
            <div class="aspect-[3/4] overflow-hidden bg-photo">
              <img
                v-if="tile.image?.url"
                :src="tile.image.url"
                :alt="''"
                loading="lazy"
                class="size-full object-cover transition-transform duration-700 ease-out group-hover:scale-[1.04]"
              />
            </div>
            <p class="flex items-baseline justify-between px-3 pt-2 sm:px-0">
              <span class="display text-[32px] sm:text-[44px]">{{ tile.name }}</span>
              <span class="text-sm text-muted">{{ tile.productCount }} styles</span>
            </p>
          </NuxtLink>
        </li>
      </ul>
    </section>

    <!-- How pickup works: a real sequence, so numbered -->
    <section class="mx-auto mt-16 max-w-7xl px-4 sm:mt-24 sm:px-6" aria-labelledby="pickup-h">
      <div class="border-t border-ink pt-8">
        <h2 id="pickup-h" class="display text-[44px] sm:text-[64px]">How pickup works</h2>
        <ol class="mt-8 grid gap-8 sm:grid-cols-3 sm:gap-10">
          <li v-for="(step, i) in STEPS" :key="step.title">
            <p class="display text-[64px] leading-none text-[#c4c4c4]" aria-hidden="true">
              {{ i + 1 }}
            </p>
            <h3 class="mt-2 text-lg font-semibold">{{ step.title }}</h3>
            <p class="mt-1 max-w-xs text-[15px] leading-relaxed text-muted">{{ step.text }}</p>
          </li>
        </ol>
        <dl
          v-if="shop?.address || shop?.hours || shop?.phone"
          class="mt-10 grid gap-4 bg-[#f4f4f4] p-6 text-[15px] sm:grid-cols-3"
        >
          <div v-if="shop?.address">
            <dt class="text-sm text-muted">The shop</dt>
            <dd class="mt-0.5 font-medium">{{ shop?.address }}</dd>
          </div>
          <div v-if="shop?.hours">
            <dt class="text-sm text-muted">Open</dt>
            <dd class="mt-0.5 font-medium">{{ shop?.hours }}</dd>
          </div>
          <div v-if="shop?.phone">
            <dt class="text-sm text-muted">Phone</dt>
            <dd class="mt-0.5 font-medium">
              <a :href="`tel:${shop.phone.replace(/\s/g, '')}`" class="hover:underline">{{
                shop.phone
              }}</a>
            </dd>
          </div>
        </dl>
      </div>
    </section>

    <!-- Recently viewed: only in this browser -->
    <ClientOnly>
      <section
        v-if="recentItems.length >= 2"
        class="mx-auto mt-16 max-w-7xl sm:mt-24 sm:px-6"
        aria-labelledby="recent-h"
      >
        <h2 id="recent-h" class="px-4 text-[20px] font-semibold sm:px-0">Recently viewed</h2>
        <ul class="mt-4 flex gap-3 overflow-x-auto px-4 [scrollbar-width:none] sm:px-0">
          <li v-for="item in recentItems" :key="item.slug" class="w-32 shrink-0 sm:w-40">
            <NuxtLink :to="`/products/${item.slug}`" class="group block">
              <div class="aspect-[4/5] overflow-hidden bg-photo">
                <img
                  v-if="item.imageUrl"
                  :src="item.imageUrl"
                  :alt="''"
                  loading="lazy"
                  class="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]"
                />
              </div>
              <p class="mt-1.5 text-[13px] leading-snug group-hover:underline">{{ item.name }}</p>
            </NuxtLink>
          </li>
        </ul>
      </section>
    </ClientOnly>
  </div>
</template>

<style scoped>
/* The photo opens upwards, then the name and price follow. Once, on load. */
.hero-photo {
  animation: reveal 1.1s cubic-bezier(0.2, 0.7, 0.2, 1) both;
}
.hero-img {
  animation: settle 1.6s cubic-bezier(0.2, 0.7, 0.2, 1) backwards;
  transition: transform 0.7s ease-out;
}
.group:hover .hero-img {
  transform: scale(1.03);
}
.hero-text {
  animation: rise 0.8s cubic-bezier(0.2, 0.7, 0.2, 1) 0.45s both;
}
@keyframes reveal {
  from {
    clip-path: inset(100% 0 0 0);
  }
  to {
    clip-path: inset(0 0 0 0);
  }
}
@keyframes settle {
  from {
    transform: scale(1.12);
  }
  to {
    transform: scale(1);
  }
}
@keyframes rise {
  from {
    opacity: 0;
    transform: translateY(16px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .hero-photo,
  .hero-img,
  .hero-text {
    animation: none;
  }
}
</style>
