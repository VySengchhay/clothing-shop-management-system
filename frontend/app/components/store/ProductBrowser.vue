<script setup lang="ts">
import type { ProductCard, StoreFilters } from '~/types/api';
import type { FilterState } from './FilterBar.vue';

/**
 * Product list with filters, used by category pages and search. Filters live in the address
 * (?size=M&color=Black&price=15-30&stock=1&sort=price_asc), so a filtered page can be shared.
 */
const props = defineProps<{
  base: { category?: string; search?: string; onSale?: boolean };
  /** Sort when none is chosen (the sale page starts with the biggest discount). */
  defaultSort?: string;
}>();
const route = useRoute();
const api = useApi();
const PAGE_SIZE = 24;

const one = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const state = computed<FilterState>(() => ({
  size: one(route.query.size),
  color: one(route.query.color),
  price: one(route.query.price),
  sort: one(route.query.sort) ?? props.defaultSort ?? 'newest',
  inStock: route.query.stock === '1',
}));

function query(page: number) {
  const [min, max] = (state.value.price ?? '').split('-');
  return {
    ...props.base,
    size: state.value.size,
    color: state.value.color,
    minPrice: min && min !== '0' ? min : undefined,
    maxPrice: max || undefined,
    sort: state.value.sort,
    inStock: state.value.inStock || undefined,
    page,
    limit: PAGE_SIZE,
  };
}

const hasFilters = computed(
  () => !!(state.value.size || state.value.color || state.value.price || state.value.inStock),
);

const listKey = computed(() => `browse:${JSON.stringify([props.base, state.value])}`);
const { data, status, error, refresh } = await useAsyncData(listKey, () =>
  api.page<ProductCard>('/store/products', query(1)),
);
const { data: filters } = await useAsyncData(
  () => `filters:${JSON.stringify(props.base)}`,
  () => api.get<StoreFilters>('/store/products/filters', props.base).catch(() => null),
);

// "Show more" adds the next pages below, in the browser.
const more = ref<ProductCard[]>([]);
const page = ref(1);
const loadingMore = ref(false);
watch(listKey, () => {
  more.value = [];
  page.value = 1;
});
const products = computed(() => [...(data.value?.data ?? []), ...more.value]);
const total = computed(() => data.value?.meta.total ?? null);
const hasMore = computed(() => total.value !== null && products.value.length < total.value);

async function showMore() {
  loadingMore.value = true;
  try {
    const next = await api.page<ProductCard>('/store/products', query(page.value + 1));
    more.value.push(...next.data);
    page.value += 1;
  } finally {
    loadingMore.value = false;
  }
}

function change(patch: Partial<FilterState>) {
  const next = { ...state.value, ...patch };
  navigateTo(
    {
      query: {
        ...route.query,
        size: next.size,
        color: next.color,
        price: next.price,
        stock: next.inStock ? '1' : undefined,
        sort: next.sort === (props.defaultSort ?? 'newest') ? undefined : next.sort,
      },
    },
    { replace: true },
  );
}
</script>

<template>
  <div>
    <!-- Nothing at all to filter (an empty search): no filter bar, just the message below. -->
    <StoreFilterBar
      v-if="total !== 0 || hasFilters"
      :filters="filters ?? null"
      :state="state"
      :total="total"
      :discount-sort="!!base.onSale"
      @change="change"
    />

    <UAlert
      v-if="error"
      class="mt-6"
      color="error"
      variant="soft"
      :description="error.message"
      :actions="[{ label: 'Try again', onClick: () => refresh() }]"
    />
    <div v-else-if="status !== 'pending' && products.length === 0" class="py-16">
      <div v-if="hasFilters">
        <p class="text-[15px]">Nothing matches these filters.</p>
        <UButton
          class="mt-4"
          label="Clear filters"
          variant="outline"
          @click="change({ size: undefined, color: undefined, price: undefined, inStock: false })"
        />
      </div>
      <slot v-else name="empty">
        <p class="text-[15px]">Nothing here yet.</p>
      </slot>
    </div>
    <template v-else>
      <StoreProductGrid
        :products="products"
        class="mt-5 -mx-4 transition-opacity sm:mx-0"
        :class="status === 'pending' ? 'opacity-50' : ''"
      />
      <div v-if="hasMore" class="mt-10 flex justify-center">
        <UButton
          :label="`Show more (${total! - products.length} left)`"
          variant="outline"
          size="lg"
          :loading="loadingMore"
          @click="showMore"
        />
      </div>
    </template>
  </div>
</template>
