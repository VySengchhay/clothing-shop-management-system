<script setup lang="ts">
import type { ProductCard } from '~/types/api';

defineProps<{ product: ProductCard; eager?: boolean }>();
</script>

<template>
  <NuxtLink :to="`/products/${product.slug}`" class="group block">
    <div class="relative aspect-[4/5] overflow-hidden bg-photo">
      <img
        v-if="product.image?.url"
        :src="product.image.url"
        :alt="product.image.alt ?? product.name"
        :loading="eager ? 'eager' : 'lazy'"
        decoding="async"
        class="size-full object-cover transition-transform duration-500 group-hover:scale-[1.02]"
      />
    </div>
    <p class="mt-2 px-3 text-[13px] leading-snug sm:px-0">{{ product.name }}</p>
    <p class="mt-0.5 px-3 text-[13px] text-muted sm:px-0">
      <template v-if="product.inStock">{{
        priceRange(product.priceFrom, product.priceTo)
      }}</template>
      <template v-else>Sold out</template>
    </p>
  </NuxtLink>
</template>
