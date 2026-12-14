<script setup lang="ts">
import type { AdminProduct, StockMovement } from '~/types/api';
import type { ProductFields } from '~/components/admin/ProductDetailsFields.vue';

definePageMeta({ layout: 'admin', middleware: 'staff' });

const route = useRoute();
const api = useApi();
const auth = useAuthStore();
const toast = useToast();
const id = computed(() => String(route.params.id));

const product = ref<AdminProduct | null>(null);
const history = ref<StockMovement[]>([]);
const error = ref<string | null>(null);
const details = ref<ProductFields>({
  name: '',
  categoryId: '',
  basePrice: null,
  description: '',
  isActive: true,
});
const saved = ref<ProductFields | null>(null);

useHead({ title: () => product.value?.name ?? 'Product' });

const toFields = (p: AdminProduct): ProductFields => ({
  name: p.name,
  categoryId: p.category.id,
  basePrice: Number(p.basePrice),
  description: p.description ?? '',
  isActive: p.isActive,
});

async function load(resetForm = true) {
  try {
    const [p, h] = await Promise.all([
      api.get<AdminProduct>(`/admin/products/${id.value}`),
      api.page<StockMovement>('/admin/inventory/movements', { productId: id.value, limit: 8 }),
    ]);
    product.value = p;
    history.value = h.data;
    if (resetForm) {
      details.value = toFields(p);
      saved.value = toFields(p);
    }
  } catch (e) {
    const err = toApiError(e);
    error.value = err.status === 404 ? 'This product does not exist or was deleted.' : err.message;
  }
}
watch(id, () => load(), { immediate: true });

const dirty = computed(() => JSON.stringify(details.value) !== JSON.stringify(saved.value));
const canSave = computed(
  () =>
    dirty.value &&
    details.value.name.trim() &&
    details.value.categoryId &&
    (details.value.basePrice ?? 0) > 0,
);
const savingDetails = ref(false);
async function saveDetails() {
  if (!canSave.value || !saved.value) return;
  const d = details.value;
  const before = saved.value;
  const patch: Record<string, unknown> = {};
  if (d.name.trim() !== before.name) patch.name = d.name.trim();
  if (d.categoryId !== before.categoryId) patch.categoryId = d.categoryId;
  if (d.basePrice !== before.basePrice) patch.basePrice = d.basePrice!.toFixed(2);
  if (d.description.trim() !== before.description) patch.description = d.description.trim() || null;
  if (d.isActive !== before.isActive) patch.isActive = d.isActive;
  savingDetails.value = true;
  try {
    await api.patch(`/admin/products/${id.value}`, patch);
    toast.add({ title: 'Saved', color: 'success' });
    await load();
  } catch (e) {
    const err = toApiError(e);
    toast.add({
      title: 'Not saved',
      description: err.code === 'DUPLICATE' ? duplicateMessage(err) : err.message,
      color: 'error',
    });
  } finally {
    savingDetails.value = false;
  }
}

const deleteOpen = ref(false);
const deleting = ref(false);
async function deleteProduct() {
  deleting.value = true;
  try {
    await api.del(`/admin/products/${id.value}`);
    toast.add({ title: `${product.value?.name} deleted`, color: 'success' });
    await navigateTo('/admin/products');
  } catch (e) {
    toast.add({ title: 'Not deleted', description: toApiError(e).message, color: 'error' });
  } finally {
    deleting.value = false;
    deleteOpen.value = false;
  }
}

onMounted(() => {
  if (route.hash === '#photos')
    setTimeout(() => document.getElementById('photos')?.scrollIntoView(), 400);
});
</script>

<template>
  <div class="max-w-5xl px-5 py-7 sm:px-7">
    <BackLink fallback="/admin/products" label="Products" class="-ml-0.5" />

    <p v-if="error" class="mt-6 text-[15px]">{{ error }}</p>
    <p v-else-if="!product" class="mt-6 text-muted" role="status">Loading the product…</p>

    <template v-else>
      <div class="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 class="display text-[44px] leading-none">{{ product.name }}</h1>
          <p class="mt-2 text-sm text-muted">
            {{ product.isActive ? 'On sale' : 'Hidden from shoppers' }}, {{ product.totalStock }} in
            stock<span v-if="product.lowStockCount"
              >, <span class="text-alert">{{ product.lowStockCount }} low</span></span
            >
          </p>
        </div>
        <UButton
          v-if="product.isActive"
          :to="`/products/${product.slug}`"
          target="_blank"
          label="View in store"
          icon="i-lucide-external-link"
          variant="ghost"
        />
      </div>

      <section class="mt-10" aria-labelledby="details-h">
        <h2 id="details-h" class="mb-4 text-[20px] font-semibold">Details</h2>
        <form novalidate @submit.prevent="saveDetails">
          <AdminProductDetailsFields v-model="details" />
          <div class="mt-5 flex items-center gap-3">
            <UButton
              type="submit"
              label="Save changes"
              :disabled="!canSave"
              :loading="savingDetails"
            />
            <UButton v-if="dirty" label="Undo" variant="ghost" @click="details = { ...saved! }" />
          </div>
        </form>
      </section>

      <section class="mt-14" aria-labelledby="sale-h">
        <h2 id="sale-h" class="mb-1 text-[20px] font-semibold">Sale</h2>
        <AdminProductSale :product="product" @changed="(p) => (product = p)" />
      </section>

      <section id="photos" class="mt-14 scroll-mt-6" aria-labelledby="photos-h">
        <h2 id="photos-h" class="mb-1 text-[20px] font-semibold">Photos</h2>
        <AdminProductPhotos :product-id="product.id" />
      </section>

      <section class="mt-14" aria-labelledby="variants-h">
        <h2 id="variants-h" class="text-[20px] font-semibold">Sizes and colours</h2>
        <p class="mb-5 mt-1 text-sm text-muted">
          Changes save when you leave a field. Leave Price empty to use
          {{ formatUSD(product.basePrice) }}.
        </p>
        <AdminProductVariants :product="product" @changed="load(false)" />
      </section>

      <section class="mt-14" aria-labelledby="history-h">
        <div class="flex items-baseline justify-between">
          <h2 id="history-h" class="text-[20px] font-semibold">Stock history</h2>
          <NuxtLink
            :to="`/admin/stock?tab=history&product=${product.id}`"
            class="text-sm underline underline-offset-4"
            >See all</NuxtLink
          >
        </div>
        <AdminMovementList :movements="history" class="mt-3" compact />
      </section>

      <section v-if="auth.isAdmin" class="mt-14 border-t border-line pt-6">
        <UButton
          label="Delete product"
          color="error"
          variant="outline"
          @click="deleteOpen = true"
        />
        <p class="mt-2 text-sm text-muted">
          It disappears from the store and staff lists. Past orders keep it.
        </p>
        <UModal
          v-model:open="deleteOpen"
          :title="`Delete ${product.name}?`"
          description="Shoppers can no longer see or buy it. Past orders and reports keep it."
        >
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton label="Keep it" variant="ghost" @click="deleteOpen = false" />
              <UButton
                label="Delete product"
                color="error"
                :loading="deleting"
                @click="deleteProduct"
              />
            </div>
          </template>
        </UModal>
      </section>
    </template>
  </div>
</template>
