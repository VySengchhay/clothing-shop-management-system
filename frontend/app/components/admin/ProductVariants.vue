<script setup lang="ts">
import type { AdminProduct, AdminVariant } from '~/types/api';

/**
 * Every size and colour of a product: its own price, barcode, low-stock level,
 * whether it is on sale, and its stock (changed through the stock dialog).
 */
const props = defineProps<{ product: AdminProduct }>();
const emit = defineEmits<{ changed: [] }>();

const api = useApi();
const auth = useAuthStore();
const toast = useToast();

const variants = ref<AdminVariant[]>([]);
watch(
  () => props.product.variants,
  (v) => (variants.value = v.map((x) => ({ ...x }))),
  { immediate: true, deep: true },
);

const colors = computed(() => [...new Set(variants.value.map((v) => v.color))]);
const rowsOf = (color: string) =>
  variants.value.filter((v) => v.color === color).sort((a, b) => compareSizes(a.size, b.size));

// ── Inline edits: saved when the field loses focus ─────────
const saving = ref<string | null>(null);
async function save(variant: AdminVariant, patch: Record<string, unknown>, label: string) {
  saving.value = variant.id;
  try {
    const updated = await api.patch<AdminVariant>(`/admin/variants/${variant.id}`, patch);
    Object.assign(variant, updated);
    toast.add({ title: `${variant.color} ${variant.size}: ${label}`, color: 'success' });
    emit('changed');
  } catch (e) {
    const err = toApiError(e);
    toast.add({
      title: 'Not saved',
      description: err.code === 'DUPLICATE' ? duplicateMessage(err) : err.message,
      color: 'error',
    });
    const original = props.product.variants.find((v) => v.id === variant.id);
    if (original) Object.assign(variant, original);
  } finally {
    saving.value = null;
  }
}

function savePrice(variant: AdminVariant, event: Event) {
  const text = (event.target as HTMLInputElement).value.trim().replace(/^\$/, '');
  const current = variant.priceOverride;
  if (!text) {
    if (current !== null)
      save(variant, { price: null }, `back to ${formatUSD(props.product.basePrice)}`);
    return;
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    toast.add({ title: 'Type a price like 12.50', color: 'error' });
    (event.target as HTMLInputElement).value = current ?? '';
    return;
  }
  const price = value.toFixed(2);
  if (price !== current) save(variant, { price }, `price ${formatUSD(price)}`);
}
function saveBarcode(variant: AdminVariant, event: Event) {
  const value = (event.target as HTMLInputElement).value.trim();
  if (value !== (variant.barcode ?? ''))
    save(variant, { barcode: value || null }, value ? 'barcode saved' : 'barcode removed');
}
function saveThreshold(variant: AdminVariant, event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  if (!Number.isInteger(value) || value < 0) {
    (event.target as HTMLInputElement).value = String(variant.lowStockThreshold);
    return;
  }
  if (value !== variant.lowStockThreshold)
    save(variant, { lowStockThreshold: value }, `low at ${value}`);
}
const toggleActive = (variant: AdminVariant) =>
  save(variant, { isActive: !variant.isActive }, variant.isActive ? 'hidden' : 'on sale');

// ── Stock ───────────────────────────────────────────────────
const stockFor = ref<{ id: string; label: string; sku: string; stockQuantity: number } | null>(
  null,
);
const openStock = (v: AdminVariant) =>
  (stockFor.value = {
    id: v.id,
    label: `${props.product.name}, ${v.color}, ${v.size}`,
    sku: v.sku,
    stockQuantity: v.stockQuantity,
  });
function stockSaved(id: string, after: number) {
  const v = variants.value.find((x) => x.id === id);
  if (v) {
    v.stockQuantity = after;
    v.isLowStock = after <= v.lowStockThreshold;
  }
  stockFor.value = null;
  emit('changed');
}

// ── Add a size or colour ────────────────────────────────────
const adding = ref(false);
const draft = reactive({ color: '', size: '', stock: null as number | null });
const addError = ref<string | null>(null);
async function add() {
  if (!draft.color.trim() || !draft.size.trim()) return;
  adding.value = true;
  addError.value = null;
  try {
    await api.post(`/admin/products/${props.product.id}/variants`, {
      color: draft.color,
      size: draft.size,
      initialStock: draft.stock ?? 0,
    });
    toast.add({
      title: `Added ${draft.color.trim()}, ${draft.size.trim().toUpperCase()}`,
      color: 'success',
    });
    draft.size = '';
    draft.stock = null;
    emit('changed');
  } catch (e) {
    const err = toApiError(e);
    addError.value = err.code === 'DUPLICATE' ? duplicateMessage(err) : err.message;
  } finally {
    adding.value = false;
  }
}

// ── Delete (admins; only items never sold) ─────────────────
const toDelete = ref<AdminVariant | null>(null);
const deleting = ref(false);
async function confirmDelete() {
  if (!toDelete.value) return;
  deleting.value = true;
  try {
    await api.del(`/admin/variants/${toDelete.value.id}`);
    toast.add({
      title: `Deleted ${toDelete.value.color}, ${toDelete.value.size}`,
      color: 'success',
    });
    toDelete.value = null;
    emit('changed');
  } catch (e) {
    const err = toApiError(e);
    toast.add({
      title: 'Not deleted',
      description:
        err.code === 'VARIANT_HAS_SALES'
          ? 'It has been sold before, so it stays in the records. Untick "On sale" to hide it instead.'
          : err.message,
      color: 'error',
    });
    toDelete.value = null;
  } finally {
    deleting.value = false;
  }
}
</script>

<template>
  <div>
    <div v-for="color in colors" :key="color" class="mb-8">
      <h3 class="flex items-center gap-2 text-[15px] font-semibold">
        <span
          class="size-3.5 rounded-full"
          :class="swatchNeedsOutline(color) ? 'ring-1 ring-line' : ''"
          :style="{ background: swatch(color) }"
        />
        {{ color }}
      </h3>
      <div class="mt-2 overflow-x-auto">
        <table class="w-full min-w-[760px] border-collapse text-[14px]">
          <thead>
            <tr class="text-left text-[12px] text-muted">
              <th class="h-8 w-16 font-medium">Size</th>
              <th class="h-8 pr-3 font-medium">SKU</th>
              <th class="h-8 w-28 pr-3 font-medium">Price</th>
              <th class="h-8 w-40 pr-3 font-medium">Barcode</th>
              <th class="h-8 w-20 pr-3 font-medium">Low at</th>
              <th class="h-8 w-36 pr-3 font-medium">In stock</th>
              <th class="h-8 w-20 font-medium">On sale</th>
              <th v-if="auth.isAdmin" class="h-8 w-10"><span class="sr-only">Delete</span></th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="v in rowsOf(color)"
              :key="v.id"
              class="border-t border-[#ececec]"
              :class="[!v.isActive ? 'text-muted' : '', saving === v.id ? 'opacity-60' : '']"
            >
              <td class="h-12 font-semibold">{{ v.size }}</td>
              <td class="pr-3 text-muted">{{ v.sku }}</td>
              <td class="pr-3">
                <UInput
                  :model-value="v.priceOverride ?? ''"
                  :placeholder="formatUSD(product.basePrice)"
                  inputmode="decimal"
                  :aria-label="`${color} ${v.size} price`"
                  size="sm"
                  class="w-24"
                  @change="savePrice(v, $event)"
                  @keydown.enter="($event.target as HTMLInputElement).blur()"
                />
              </td>
              <td class="pr-3">
                <UInput
                  :model-value="v.barcode ?? ''"
                  placeholder="Scan to add"
                  :aria-label="`${color} ${v.size} barcode`"
                  size="sm"
                  class="w-36"
                  @change="saveBarcode(v, $event)"
                  @keydown.enter.prevent="($event.target as HTMLInputElement).blur()"
                />
              </td>
              <td class="pr-3">
                <UInput
                  :model-value="String(v.lowStockThreshold)"
                  inputmode="numeric"
                  :aria-label="`${color} ${v.size} low-stock level`"
                  size="sm"
                  class="w-16"
                  @change="saveThreshold(v, $event)"
                  @keydown.enter="($event.target as HTMLInputElement).blur()"
                />
              </td>
              <td class="pr-3">
                <span
                  class="inline-block w-10 tabular-nums"
                  :class="v.isLowStock ? 'font-semibold text-alert' : ''"
                  >{{ v.stockQuantity }}</span
                >
                <button
                  type="button"
                  class="text-[13px] underline underline-offset-4"
                  @click="openStock(v)"
                >
                  Change
                </button>
              </td>
              <td>
                <UCheckbox
                  :model-value="v.isActive"
                  :aria-label="`${color} ${v.size} on sale`"
                  @update:model-value="toggleActive(v)"
                />
              </td>
              <td v-if="auth.isAdmin">
                <UButton
                  icon="i-lucide-trash-2"
                  variant="ghost"
                  size="sm"
                  :aria-label="`Delete ${color} ${v.size}`"
                  @click="toDelete = v"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p v-if="!variants.length" class="mb-6 text-muted">No sizes yet. Add the first one below.</p>

    <form class="border-t border-line pt-5" @submit.prevent="add">
      <h3 class="text-[15px] font-semibold">Add a size or colour</h3>
      <div class="mt-3 flex flex-wrap items-end gap-2">
        <UFormField label="Colour" name="new-color">
          <UInput
            v-model="draft.color"
            list="product-colors"
            placeholder="e.g. Navy"
            class="w-40"
            maxlength="30"
          />
          <datalist id="product-colors">
            <option v-for="c in colors" :key="c" :value="c" />
          </datalist>
        </UFormField>
        <UFormField label="Size" name="new-size">
          <UInput
            v-model="draft.size"
            list="common-sizes"
            placeholder="e.g. 2XL"
            class="w-28"
            maxlength="10"
          />
          <datalist id="common-sizes">
            <option v-for="s in COMMON_SIZES" :key="s" :value="s" />
          </datalist>
        </UFormField>
        <UFormField label="In stock" name="new-stock">
          <NumberField v-model="draft.stock" :min="0" placeholder="0" class="w-28" />
        </UFormField>
        <UButton
          type="submit"
          label="Add"
          :disabled="!draft.color.trim() || !draft.size.trim()"
          :loading="adding"
        />
      </div>
      <p v-if="addError" class="mt-2 text-sm text-alert">{{ addError }}</p>
    </form>

    <AdminStockDialog :variant="stockFor" @done="stockSaved" @close="stockFor = null" />

    <UModal
      :open="!!toDelete"
      :title="toDelete ? `Delete ${toDelete.color}, ${toDelete.size}?` : ''"
      description="Only items that were never sold can be deleted. This cannot be undone."
      @update:open="
        (v: boolean) => {
          if (!v) toDelete = null;
        }
      "
    >
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton label="Keep it" variant="ghost" @click="toDelete = null" />
          <UButton label="Delete" color="error" :loading="deleting" @click="confirmDelete" />
        </div>
      </template>
    </UModal>
  </div>
</template>
