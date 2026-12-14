<script setup lang="ts">
import type { Order } from '~/types/api';

definePageMeta({ middleware: 'auth' });
const route = useRoute();
const api = useApi();
const toast = useToast();
const id = String(route.params.id);

const order = ref<Order | null>(null);
const error = ref<string | null>(null);
async function load() {
  try {
    order.value = await api.get<Order>(`/me/orders/${id}`);
  } catch (e) {
    const err = toApiError(e);
    error.value = err.status === 404 ? 'This order does not exist.' : err.message;
  }
}
onMounted(load);
useHead({ title: () => (order.value ? `Order ${order.value.orderNo}` : 'Order') });

/** The pickup journey: three steps, each done or not. */
const steps = computed(() => {
  const o = order.value;
  if (!o) return [];
  return [
    { label: 'Paid', at: o.paidAt, done: !!o.paidAt },
    { label: 'Ready at the shop', at: o.readyAt, done: !!o.readyAt || o.status === 'PICKED_UP' },
    { label: 'Picked up', at: o.pickedUpAt, done: o.status === 'PICKED_UP' },
  ];
});

const cancelling = ref(false);
async function cancel() {
  cancelling.value = true;
  try {
    await api.post(`/me/orders/${id}/cancel`);
    await load();
  } catch (e) {
    toast.add({ title: 'Not cancelled', description: toApiError(e).message, color: 'error' });
  } finally {
    cancelling.value = false;
  }
}
</script>

<template>
  <div class="mx-auto max-w-3xl px-4 pt-4 sm:px-6">
    <BackLink class="-ml-0.5" fallback="/account/orders" />

    <UAlert v-if="error" color="error" variant="soft" class="mt-6" :description="error" />
    <div v-else-if="!order" class="py-12 text-muted" role="status">Loading the order…</div>

    <template v-else>
      <h1 class="mt-1 text-2xl font-semibold sm:text-3xl">{{ order.orderNo }}</h1>
      <p class="text-sm text-muted">Ordered {{ formatShopTime(order.createdAt) }}</p>

      <!-- Waiting at the shop: the code first -->
      <section
        v-if="isWaitingAtShop(order.status) && order.pickupCode"
        class="mt-6 bg-[#f4f4f4] p-5"
        aria-labelledby="code-heading"
      >
        <h2 id="code-heading" class="text-sm">Show this code at the shop</h2>
        <p class="display mt-2 text-[64px] tracking-[0.06em]">{{ spacedCode(order.pickupCode) }}</p>
        <p
          class="mt-2 text-sm"
          :class="order.pickupOverdue ? 'font-semibold text-alert' : 'text-muted'"
        >
          {{
            order.status === 'READY_FOR_PICKUP'
              ? 'Your order is ready.'
              : 'We are preparing your order.'
          }}
          Please collect it by {{ formatShopTime(order.pickupDueAt).split(',')[0] }}.
        </p>
      </section>

      <section v-else-if="order.status === 'PENDING_PAYMENT'" class="mt-6 border border-line p-5">
        <p class="font-semibold">Waiting for payment</p>
        <p class="mt-1 text-sm text-muted">
          Pay before the time runs out, or the items go back on the shelf.
        </p>
        <div class="mt-4 flex flex-wrap gap-2">
          <UButton :to="`/checkout/pay/${order.id}`" label="Pay now" />
          <UButton label="Cancel order" variant="ghost" :loading="cancelling" @click="cancel" />
        </div>
      </section>

      <p
        v-else
        class="mt-6 font-medium"
        :class="ORDER_STATUS[order.status].tone === 'off' ? 'text-alert' : ''"
      >
        {{ ORDER_STATUS[order.status].label }}
      </p>

      <ol v-if="order.paidAt" class="mt-8 grid grid-cols-3 gap-2 text-sm" aria-label="Progress">
        <li v-for="step in steps" :key="step.label" :aria-current="step.done ? undefined : 'step'">
          <span class="block h-1" :class="step.done ? 'bg-ink' : 'bg-line'" />
          <span class="mt-2 block" :class="step.done ? 'font-semibold' : 'text-muted'">{{
            step.label
          }}</span>
          <span v-if="step.done && step.at" class="block text-xs text-muted">{{
            formatShopTime(step.at)
          }}</span>
        </li>
      </ol>

      <h2 class="mt-10 text-[15px] font-semibold">Items</h2>
      <ul class="mt-2 border-t border-line">
        <li
          v-for="item in order.items"
          :key="item.id"
          class="flex justify-between gap-3 border-b border-line py-3 text-[15px]"
        >
          <span>
            {{ item.productName }}<br />
            <span class="text-sm text-muted"
              >{{ item.color }}, {{ item.size
              }}<template v-if="item.quantity > 1">, × {{ item.quantity }}</template></span
            >
          </span>
          <span class="shrink-0">{{ formatUSD(item.lineTotal) }}</span>
        </li>
      </ul>
      <p v-if="Number(order.savings) > 0" class="mt-3 flex justify-between text-[15px] text-alert">
        <span>You saved</span><span>{{ formatUSD(order.savings) }}</span>
      </p>
      <p class="mt-3 flex justify-between text-lg font-semibold">
        <span>Total</span><span>{{ formatUSD(order.total) }}</span>
      </p>
      <p v-if="order.paidAt" class="mt-1 text-sm text-muted">
        Paid with Bakong, {{ formatShopTime(order.paidAt) }}
      </p>

      <UButton
        v-if="order.paidAt && order.status !== 'EXPIRED'"
        :to="`/account/orders/${order.id}/receipt`"
        label="Receipt"
        icon="i-lucide-receipt"
        variant="outline"
        class="mt-6"
      />
    </template>
  </div>
</template>
