<script setup lang="ts">
import type { ProductCard } from '~/types/api';

/**
 * A row of products that scrolls sideways (snaps to each card), with arrow buttons on wide
 * screens. `ranked` puts a big 1, 2, 3… above each card (best sellers).
 */
const props = defineProps<{ products: ProductCard[]; ranked?: boolean; label: string }>();
const track = ref<HTMLElement | null>(null);
const atStart = ref(true);
const atEnd = ref(false);

function update() {
  const el = track.value;
  if (!el) return;
  atStart.value = el.scrollLeft < 8;
  atEnd.value = el.scrollLeft + el.clientWidth >= el.scrollWidth - 8;
}
function go(direction: -1 | 1) {
  const el = track.value;
  if (!el) return;
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: reduce ? 'auto' : 'smooth' });
}
onMounted(update);
watch(
  () => props.products.length,
  () => nextTick(update),
);
</script>

<template>
  <div>
    <div v-if="!(atStart && atEnd)" class="mb-3 hidden justify-end gap-1 sm:flex">
      <UButton
        icon="i-lucide-arrow-left"
        variant="outline"
        size="lg"
        aria-label="Scroll back"
        :disabled="atStart"
        @click="go(-1)"
      />
      <UButton
        icon="i-lucide-arrow-right"
        variant="outline"
        size="lg"
        aria-label="Scroll on"
        :disabled="atEnd"
        @click="go(1)"
      />
    </div>
    <ol
      ref="track"
      class="flex snap-x snap-mandatory scroll-px-4 gap-x-3 overflow-x-auto scroll-smooth px-4 pb-2 sm:scroll-px-0 [scrollbar-width:none] sm:gap-x-4 sm:px-0 [&::-webkit-scrollbar]:hidden"
      :aria-label="label"
      @scroll.passive="update"
    >
      <li
        v-for="(product, i) in products"
        :key="product.id"
        class="w-[62%] shrink-0 snap-start sm:w-[calc((100%-3rem)/4)]"
      >
        <p
          v-if="ranked"
          class="display mb-1 text-[56px] leading-none tabular-nums"
          aria-hidden="true"
        >
          {{ String(i + 1).padStart(2, '0') }}
        </p>
        <StoreProductCard :product="product" class="[&_p]:!px-0" />
      </li>
    </ol>
  </div>
</template>
