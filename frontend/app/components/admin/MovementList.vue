<script setup lang="ts">
import type { StockMovement } from '~/types/api';

/** Stock history rows. `compact` leaves out the product name (on a product's own page). */
defineProps<{ movements: StockMovement[]; compact?: boolean }>();
</script>

<template>
  <div class="overflow-x-auto">
    <p v-if="!movements.length" class="py-4 text-muted">No stock changes yet.</p>
    <table v-else class="w-full min-w-[640px] border-collapse text-[14px]">
      <thead>
        <tr class="text-left text-[12px] text-muted">
          <th class="h-8 pr-3 font-medium">When</th>
          <th class="h-8 pr-3 font-medium">{{ compact ? 'Item' : 'Product' }}</th>
          <th class="h-8 pr-3 font-medium">What</th>
          <th class="h-8 pr-3 text-right font-medium">Change</th>
          <th class="h-8 pr-3 text-right font-medium">After</th>
          <th class="h-8 font-medium">By</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="m in movements" :key="m.id" class="border-t border-[#ececec] align-top">
          <td class="py-2.5 pr-3 text-muted">{{ formatShopTime(m.createdAt) }}</td>
          <td class="py-2.5 pr-3">
            <NuxtLink
              v-if="!compact"
              :to="`/admin/products/${m.product.id}`"
              class="hover:underline"
              >{{ m.product.name }}</NuxtLink
            >
            <span :class="compact ? '' : 'block text-muted'"
              >{{ m.variant.color }}, {{ m.variant.size }}</span
            >
          </td>
          <td class="py-2.5 pr-3">
            {{ MOVEMENT_LABEL[m.type] }}
            <NuxtLink
              v-if="m.order"
              :to="`/admin/orders?tab=all&order=${m.order.id}`"
              class="text-muted underline underline-offset-4"
              >{{ m.order.orderNo }}</NuxtLink
            >
            <span v-else-if="m.reason" class="block text-muted">{{ reasonLabel(m.reason) }}</span>
          </td>
          <td
            class="py-2.5 pr-3 text-right font-semibold tabular-nums"
            :class="m.quantity < 0 ? '' : 'text-[#1f6f3a]'"
          >
            {{ signed(m.quantity) }}
          </td>
          <td class="py-2.5 pr-3 text-right tabular-nums">{{ m.stockAfter }}</td>
          <td class="py-2.5 text-muted">{{ m.user?.name ?? 'System' }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
