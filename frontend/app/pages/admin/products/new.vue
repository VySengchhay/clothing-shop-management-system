<script setup lang="ts">
import type { AdminProduct } from '~/types/api';
import type { ProductFields } from '~/components/admin/ProductDetailsFields.vue';

definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'New product' });

const api = useApi();
const toast = useToast();

const details = ref<ProductFields>({
  name: '',
  categoryId: '',
  basePrice: null,
  description: '',
  isActive: true,
});

// Sizes × colours → one item each, with its opening stock.
const sizes = ref<string[]>(['S', 'M', 'L', 'XL']);
const extraSize = ref('');
const allSizes = computed(() => [...new Set([...COMMON_SIZES, ...sizes.value])]);
const colors = ref<string[]>([]);
const newColor = ref('');
const stock = reactive<Record<string, number | null>>({});
const key = (color: string, size: string) => `${color}|${size}`;

const orderedSizes = computed(() => [...sizes.value].sort(compareSizes));

function toggleSize(size: string) {
  sizes.value = sizes.value.includes(size)
    ? sizes.value.filter((s) => s !== size)
    : [...sizes.value, size];
}
function addSize() {
  const size = extraSize.value.trim().toUpperCase();
  if (size && !sizes.value.includes(size)) sizes.value.push(size);
  extraSize.value = '';
}
function addColor() {
  const color = newColor.value
    .trim()
    .split(/\s+/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
  if (color && !colors.value.includes(color)) colors.value.push(color);
  newColor.value = '';
}

const problems = computed(() => {
  const list: string[] = [];
  if (!details.value.name.trim()) list.push('a name');
  if (!details.value.categoryId) list.push('a category');
  if (details.value.basePrice === null || details.value.basePrice <= 0) list.push('a price');
  if (!sizes.value.length) list.push('at least one size');
  if (!colors.value.length) list.push('at least one colour');
  return list;
});

const saving = ref(false);
const error = ref<string | null>(null);
async function create() {
  if (problems.value.length) return;
  saving.value = true;
  error.value = null;
  try {
    const product = await api.post<AdminProduct>('/admin/products', {
      name: details.value.name.trim(),
      categoryId: details.value.categoryId,
      basePrice: details.value.basePrice!.toFixed(2),
      description: details.value.description.trim() || undefined,
      isActive: details.value.isActive,
      variants: colors.value.flatMap((color) =>
        orderedSizes.value.map((size) => ({
          color,
          size,
          initialStock: stock[key(color, size)] ?? 0,
        })),
      ),
    });
    toast.add({
      title: `${product.name} created`,
      description: 'Now add its photos.',
      color: 'success',
    });
    await navigateTo(`/admin/products/${product.id}#photos`);
  } catch (e) {
    const err = toApiError(e);
    error.value = err.code === 'DUPLICATE' ? duplicateMessage(err) : err.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="max-w-4xl px-5 py-7 sm:px-7">
    <BackLink fallback="/admin/products" label="Products" class="-ml-0.5" />
    <h1 class="display mt-1 text-[44px]">New product</h1>

    <form class="mt-6 flex flex-col gap-10" novalidate @submit.prevent="create">
      <section aria-labelledby="details-h">
        <h2 id="details-h" class="mb-4 text-[17px] font-semibold">Details</h2>
        <AdminProductDetailsFields v-model="details" />
      </section>

      <section aria-labelledby="sizes-h">
        <h2 id="sizes-h" class="text-[17px] font-semibold">Sizes</h2>
        <div class="mt-3 flex flex-wrap items-center gap-1.5">
          <button
            v-for="size in allSizes"
            :key="size"
            type="button"
            class="h-11 min-w-14 border px-3 text-[15px]"
            :class="
              sizes.includes(size)
                ? 'border-ink bg-ink font-semibold text-white'
                : 'border-[#d9d9d9] hover:border-ink'
            "
            :aria-pressed="sizes.includes(size)"
            @click="toggleSize(size)"
          >
            {{ size }}
          </button>
          <div class="flex gap-1.5">
            <UInput
              v-model="extraSize"
              placeholder="Other, e.g. 30 or 6Y"
              aria-label="Other size"
              size="lg"
              @keydown.enter.prevent="addSize"
              class="w-44"
              maxlength="10"
            />
            <UButton
              label="Add"
              variant="outline"
              size="lg"
              :disabled="!extraSize.trim()"
              @click="addSize"
            />
          </div>
        </div>
      </section>

      <section aria-labelledby="colors-h">
        <h2 id="colors-h" class="text-[17px] font-semibold">Colours</h2>
        <div class="mt-3 flex flex-wrap items-center gap-1.5">
          <span
            v-for="color in colors"
            :key="color"
            class="flex h-11 items-center gap-2 border border-[#d9d9d9] pl-3 pr-1"
          >
            <span
              class="size-3.5 rounded-full"
              :class="swatchNeedsOutline(color) ? 'ring-1 ring-line' : ''"
              :style="{ background: swatch(color) }"
            />
            {{ color }}
            <UButton
              icon="i-lucide-x"
              variant="ghost"
              size="sm"
              :aria-label="`Remove ${color}`"
              @click="colors = colors.filter((c) => c !== color)"
            />
          </span>
          <div class="flex gap-1.5">
            <UInput
              v-model="newColor"
              placeholder="e.g. Navy"
              aria-label="Colour"
              size="lg"
              @keydown.enter.prevent="addColor"
              class="w-44"
              maxlength="30"
            />
            <UButton
              label="Add colour"
              variant="outline"
              size="lg"
              :disabled="!newColor.trim()"
              @click="addColor"
            />
          </div>
        </div>
      </section>

      <section v-if="colors.length && sizes.length" aria-labelledby="stock-h">
        <h2 id="stock-h" class="text-[17px] font-semibold">Stock on hand</h2>
        <p class="mt-1 text-sm text-muted">How many of each you have now. Leave empty for 0.</p>
        <div class="mt-3 overflow-x-auto">
          <table class="border-collapse text-[14px]">
            <thead>
              <tr>
                <th class="h-9 pr-4 text-left font-medium text-muted">
                  <span class="sr-only">Colour</span>
                </th>
                <th v-for="size in orderedSizes" :key="size" class="h-9 w-20 px-1 font-semibold">
                  {{ size }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="color in colors" :key="color" class="border-t border-[#ececec]">
                <th class="pr-4 text-left font-normal">{{ color }}</th>
                <td v-for="size in orderedSizes" :key="size" class="px-1 py-1.5">
                  <NumberField
                    v-model="stock[key(color, size)]"
                    :min="0"
                    placeholder="0"
                    :aria-label="`${color} ${size} in stock`"
                    class="w-20"
                    :ui="{ base: 'text-center' }"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <div class="border-t border-line pt-6">
        <p v-if="error" class="mb-3 text-alert">{{ error }}</p>
        <p v-else-if="problems.length" class="mb-3 text-sm text-muted">
          Still needed: {{ problems.join(', ') }}.
        </p>
        <UButton
          type="submit"
          :label="
            colors.length && sizes.length
              ? `Create product with ${colors.length * sizes.length} items`
              : 'Create product'
          "
          size="xl"
          :disabled="problems.length > 0"
          :loading="saving"
        />
      </div>
    </form>
  </div>
</template>
