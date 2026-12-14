<script setup lang="ts">
import type { OrderListItem, Page } from '~/types/api';

definePageMeta({ middleware: 'auth' });
useHead({ title: 'Your orders' });
const api = useApi();

const orders = ref<OrderListItem[]>([]);
const meta = ref<Page<OrderListItem>['meta'] | null>(null);
const loading = ref(true);
const error = ref<string | null>(null);

async function load(page = 1) {
  loading.value = true;
  try {
    const res = await api.page<OrderListItem>('/me/orders', { page, limit: 10 });
    orders.value = page === 1 ? res.data : [...orders.value, ...res.data];
    meta.value = res.meta;
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    loading.value = false;
  }
}
onMounted(() => load());
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 pt-4 sm:px-6">
    <NuxtLink to="/account" class="text-sm text-muted hover:text-ink">Your account</NuxtLink>
    <h1 class="display mt-1 text-[56px] sm:text-[80px]">Orders</h1>

    <UAlert v-if="error" color="error" variant="soft" class="mt-6" :description="error" />
    <div v-else-if="loading && !orders.length" class="py-12 text-muted" role="status">
      Loading your orders…
    </div>
    <div v-else-if="!orders.length" class="py-10">
      <p class="text-[15px]">No orders yet.</p>
      <UButton to="/" label="Start shopping" size="lg" class="mt-5" />
    </div>

    <ul v-else class="mt-6 border-t border-line">
      <li v-for="order in orders" :key="order.id">
        <NuxtLink
          :to="`/account/orders/${order.id}`"
          class="flex items-center gap-4 border-b border-line py-4 hover:bg-[#f8f8f8]"
        >
          <div class="min-w-0 flex-1">
            <p class="font-medium">{{ order.orderNo }}</p>
            <p class="text-sm text-muted">
              {{ formatShopTime(order.createdAt) }}, {{ order.lines }}
              {{ order.lines === 1 ? 'item' : 'items' }}
            </p>
            <p
              class="mt-1 text-sm font-medium"
              :class="{
                'text-alert': ORDER_STATUS[order.status].tone === 'off' || order.pickupOverdue,
                'text-muted': ORDER_STATUS[order.status].tone === 'done',
              }"
            >
              {{
                order.pickupOverdue ? 'Please collect it soon' : ORDER_STATUS[order.status].label
              }}
            </p>
          </div>
          <span class="shrink-0 font-medium">{{ formatUSD(order.total) }}</span>
          <UIcon
            name="i-lucide-chevron-right"
            class="size-5 shrink-0 text-muted"
            aria-hidden="true"
          />
        </NuxtLink>
      </li>
    </ul>
    <div v-if="meta && orders.length < meta.total" class="mt-8 flex justify-center">
      <UButton
        label="Show older orders"
        variant="outline"
        :loading="loading"
        @click="load(meta.page + 1)"
      />
    </div>
  </div>
</template>
