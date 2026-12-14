<script setup lang="ts">
import type { ProductCard } from '~/types/api';

defineProps<{ products: ProductCard[] }>();
</script>

<template>
  <div
    class="grid grid-cols-2 gap-x-0.5 gap-y-6 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-10 lg:grid-cols-4"
  >
    <StoreProductCard
      v-for="(product, i) in products"
      :key="product.id"
      :product="product"
      :eager="i < 4"
    />
  </div>
</template>
