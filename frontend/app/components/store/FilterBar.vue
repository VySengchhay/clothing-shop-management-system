<script setup lang="ts">
import type { StoreFilters } from '~/types/api';

export interface FilterState {
  size?: string;
  color?: string;
  price?: string;
  sort: string;
  inStock: boolean;
}

const props = defineProps<{
  filters: StoreFilters | null;
  state: FilterState;
  total: number | null;
  /** Offer "Biggest discount" (on the sale page). */
  discountSort?: boolean;
}>();
const emit = defineEmits<{ change: [patch: Partial<FilterState>] }>();

/** Price bands: fixed and easy to read, shown only when the range has products in them. */
const PRICE_BANDS = [
  { value: '0-15', label: 'Under $15', min: 0, max: 15 },
  { value: '15-30', label: '$15 to $30', min: 15, max: 30 },
  { value: '30-50', label: '$30 to $50', min: 30, max: 50 },
  { value: '50-', label: '$50 and over', min: 50, max: Infinity },
];
const priceBands = computed(() => {
  const min = Number(props.filters?.price.min ?? 0);
  const max = Number(props.filters?.price.max ?? 0);
  return PRICE_BANDS.filter((band) => band.max >= min && band.min <= max);
});

const SORTS = computed(() => [
  ...(props.discountSort ? [{ label: 'Biggest discount', value: 'discount' }] : []),
  { label: 'Newest', value: 'newest' },
  { label: 'Price, low to high', value: 'price_asc' },
  { label: 'Price, high to low', value: 'price_desc' },
  { label: 'Name', value: 'name' },
]);

const priceLabel = computed(() => PRICE_BANDS.find((b) => b.value === props.state.price)?.label);
const hasFilters = computed(
  () => props.state.size || props.state.color || props.state.price || props.state.inStock,
);
const pick = (key: 'size' | 'color' | 'price', value: string) =>
  emit('change', { [key]: props.state[key] === value ? undefined : value });
</script>

<template>
  <div class="flex flex-col gap-3">
    <div class="flex flex-wrap items-center gap-2">
      <UPopover v-if="filters?.sizes.length">
        <UButton
          :label="state.size ? `Size ${state.size}` : 'Size'"
          :variant="state.size ? 'solid' : 'outline'"
          trailing-icon="i-lucide-chevron-down"
          size="md"
        />
        <template #content>
          <div class="grid max-w-72 grid-cols-4 gap-1.5 p-3">
            <UButton
              v-for="size in filters.sizes"
              :key="size"
              :label="size"
              :variant="state.size === size ? 'solid' : 'outline'"
              :aria-pressed="state.size === size"
              block
              @click="pick('size', size)"
            />
          </div>
        </template>
      </UPopover>

      <UPopover v-if="filters?.colors.length">
        <UButton
          :label="state.color ?? 'Colour'"
          :variant="state.color ? 'solid' : 'outline'"
          trailing-icon="i-lucide-chevron-down"
          size="md"
        />
        <template #content>
          <div class="flex max-w-80 flex-col p-1.5">
            <button
              v-for="color in filters.colors"
              :key="color"
              type="button"
              class="flex h-10 items-center gap-3 px-2.5 text-left text-sm hover:bg-[#f2f2f2]"
              :class="state.color === color ? 'font-semibold' : ''"
              :aria-pressed="state.color === color"
              @click="pick('color', color)"
            >
              <span
                class="size-4 rounded-full"
                :class="swatchNeedsOutline(color) ? 'ring-1 ring-line' : ''"
                :style="{ background: swatch(color) }"
              />
              {{ color }}
              <UIcon v-if="state.color === color" name="i-lucide-check" class="ml-auto size-4" />
            </button>
          </div>
        </template>
      </UPopover>

      <UPopover v-if="priceBands.length > 1">
        <UButton
          :label="priceLabel ?? 'Price'"
          :variant="state.price ? 'solid' : 'outline'"
          trailing-icon="i-lucide-chevron-down"
          size="md"
        />
        <template #content>
          <div class="flex flex-col p-1.5">
            <button
              v-for="band in priceBands"
              :key="band.value"
              type="button"
              class="flex h-10 items-center gap-3 px-2.5 text-left text-sm hover:bg-[#f2f2f2]"
              :class="state.price === band.value ? 'font-semibold' : ''"
              :aria-pressed="state.price === band.value"
              @click="pick('price', band.value)"
            >
              {{ band.label }}
              <UIcon
                v-if="state.price === band.value"
                name="i-lucide-check"
                class="ml-auto size-4"
              />
            </button>
          </div>
        </template>
      </UPopover>

      <UCheckbox
        :model-value="state.inStock"
        label="In stock only"
        class="px-1"
        @update:model-value="emit('change', { inStock: Boolean($event) })"
      />

      <USelect
        :model-value="state.sort"
        :items="SORTS"
        aria-label="Sort"
        class="ml-auto w-48"
        @update:model-value="emit('change', { sort: String($event) })"
      />
    </div>

    <div class="flex min-h-6 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span v-if="total !== null" class="text-muted" aria-live="polite"
        >{{ total }} {{ total === 1 ? 'item' : 'items' }}</span
      >
      <button
        v-if="hasFilters"
        type="button"
        class="underline underline-offset-4"
        @click="
          emit('change', { size: undefined, color: undefined, price: undefined, inStock: false })
        "
      >
        Clear filters
      </button>
    </div>
  </div>
</template>
