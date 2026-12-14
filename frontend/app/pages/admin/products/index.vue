<script setup lang="ts">
import type { AdminProductListItem } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'Products' });

const route = useRoute();
const api = useApi();
const { options: categoryOptions, load: loadCategories } = useAdminCategories();

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const search = ref(str(route.query.q));
const filters = computed(() => ({
  q: str(route.query.q),
  category: str(route.query.category),
  show: str(route.query.show) || 'all',
}));

const SHOW = [
  { label: 'All products', value: 'all' },
  { label: 'On sale', value: 'active' },
  { label: 'Hidden', value: 'hidden' },
  { label: 'Low stock', value: 'low' },
  { label: 'On sale', value: 'sale' },
];

const products = ref<AdminProductListItem[]>([]);
const total = ref(0);
const page = ref(1);
const loading = ref(false);
const error = ref<string | null>(null);

async function load(reset = true) {
  loading.value = true;
  error.value = null;
  if (reset) page.value = 1;
  try {
    const f = filters.value;
    const result = await api.page<AdminProductListItem>('/admin/products', {
      search: f.q,
      categoryId: f.category,
      isActive: f.show === 'active' ? true : f.show === 'hidden' ? false : undefined,
      lowStock: f.show === 'low' ? true : undefined,
      onSale: f.show === 'sale' ? true : undefined,
      page: page.value,
      limit: 40,
    });
    products.value = reset ? result.data : [...products.value, ...result.data];
    total.value = result.meta.total;
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    loading.value = false;
  }
}
watch(filters, () => load(), { immediate: true });
onMounted(loadCategories);

const setQuery = (patch: Record<string, string | undefined>) =>
  navigateTo({ query: { ...route.query, ...patch } }, { replace: true });
const categoryModel = computed({
  get: () => filters.value.category || 'all',
  set: (v: string) => setQuery({ category: v === 'all' ? undefined : v }),
});
const showModel = computed({
  get: () => filters.value.show,
  set: (v: string) => setQuery({ show: v === 'all' ? undefined : v }),
});
const categoryItems = computed(() => [
  { label: 'All categories', value: 'all' },
  ...categoryOptions.value,
]);
</script>

<template>
  <div class="px-5 py-7 sm:px-7">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <h1 class="display text-[44px]">Products</h1>
      <UButton to="/admin/products/new" label="New product" icon="i-lucide-plus" size="lg" />
    </div>

    <div class="mt-5 flex flex-wrap gap-2">
      <form
        role="search"
        class="min-w-60 flex-1 sm:max-w-sm"
        @submit.prevent="setQuery({ q: search.trim() || undefined })"
      >
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Name, SKU or barcode"
          aria-label="Search products"
          size="lg"
          class="w-full"
        />
      </form>
      <USelect
        v-model="categoryModel"
        :items="categoryItems"
        size="lg"
        class="w-56"
        aria-label="Category"
      />
      <USelect v-model="showModel" :items="SHOW" size="lg" class="w-40" aria-label="Show" />
    </div>

    <p class="mt-4 text-sm text-muted" aria-live="polite">
      {{
        loading && !products.length
          ? 'Loading…'
          : `${total} ${total === 1 ? 'product' : 'products'}`
      }}
    </p>

    <UAlert v-if="error" color="error" variant="soft" class="mt-4" :description="error" />
    <p v-else-if="!loading && !products.length" class="py-10 text-[15px] text-muted">
      No products match. Try another search or filter.
    </p>

    <div v-else class="mt-2 overflow-x-auto">
      <table class="w-full min-w-[720px] border-collapse text-[14px]">
        <thead>
          <tr class="text-left text-[12px] text-muted">
            <th class="h-9 w-14 font-medium"><span class="sr-only">Photo</span></th>
            <th class="h-9 pr-3 font-medium">Product</th>
            <th class="h-9 pr-3 font-medium">Category</th>
            <th class="h-9 pr-3 font-medium">Sizes and colours</th>
            <th class="h-9 pr-3 text-right font-medium">Price</th>
            <th class="h-9 pr-3 text-right font-medium">In stock</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="product in products"
            :key="product.id"
            class="cursor-pointer border-t border-[#ececec] hover:bg-[#f6f6f6]"
            @click="navigateTo(`/admin/products/${product.id}`)"
          >
            <td class="py-2">
              <div class="h-14 w-11 bg-photo">
                <img
                  v-if="product.image?.url"
                  :src="product.image.url"
                  alt=""
                  class="size-full object-cover"
                  loading="lazy"
                />
              </div>
            </td>
            <td class="pr-3">
              <NuxtLink
                :to="`/admin/products/${product.id}`"
                class="font-semibold hover:underline"
                @click.stop
              >
                {{ product.name }}
              </NuxtLink>
              <span v-if="!product.isActive" class="ml-2 text-[12px] text-muted">hidden</span>
            </td>
            <td class="pr-3">{{ product.category.name }}</td>
            <td class="pr-3 text-muted">
              {{ product.sizes.join(' ') }}<br />{{ product.colors.join(', ') }}
            </td>
            <td class="pr-3 text-right">
              {{ formatUSD(product.basePrice) }}
              <span
                v-if="product.discount?.active"
                class="block text-[12px] font-semibold text-alert"
                >−{{ product.discount.percent }}%</span
              >
              <span v-if="product.isFeatured" class="block text-[12px] text-muted"
                >on home page</span
              >
            </td>
            <td class="pr-3 text-right tabular-nums">
              {{ product.totalStock }}
              <span v-if="product.lowStockCount" class="block text-[12px] text-alert">
                {{ product.lowStockCount }} {{ product.lowStockCount === 1 ? 'size' : 'sizes' }} low
              </span>
            </td>
          </tr>
        </tbody>
      </table>
      <div v-if="products.length < total" class="mt-6 flex justify-center">
        <UButton
          label="Show more"
          variant="outline"
          :loading="loading"
          @click="
            page++;
            load(false);
          "
        />
      </div>
    </div>
  </div>
</template>
