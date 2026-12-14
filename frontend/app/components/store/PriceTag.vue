<script setup lang="ts">
/**
 * A price, or a price range. On sale: the sale price in red and the old price struck through
 * (screen readers hear "now $20.00, was $25.00").
 */
const props = defineProps<{
  from: string;
  to?: string;
  listFrom?: string | null;
  listTo?: string | null;
}>();
const now = computed(() => priceRange(props.from, props.to ?? props.from));
const was = computed(() =>
  props.listFrom ? priceRange(props.listFrom, props.listTo ?? props.listFrom) : null,
);
</script>

<template>
  <span v-if="was" class="inline-flex flex-wrap items-baseline gap-x-1.5">
    <span class="sr-only">Now</span>
    <span class="font-semibold text-alert">{{ now }}</span>
    <span class="sr-only">, was</span>
    <s class="text-muted">{{ was }}</s>
  </span>
  <span v-else>{{ now }}</span>
</template>
