<script setup lang="ts">
import type { BakongQr, Order, PaymentStatus } from '~/types/api';

definePageMeta({ middleware: 'auth' });
useHead({ title: 'Pay with Bakong' });

const route = useRoute();
const api = useApi();
const bag = useBagStore();
const toast = useToast();
const id = String(route.params.id);

const qr = ref<BakongQr | null>(null);
const status = ref<PaymentStatus | null>(null);
const loadError = ref<string | null>(null);
const card = ref<{ save: () => Promise<void> } | null>(null);

const state = computed<'loading' | 'pay' | 'paid' | 'expired' | 'cancelled' | 'error'>(() => {
  if (loadError.value) return 'error';
  const s = status.value?.orderStatus;
  if (!s) return 'loading';
  if (s === 'PENDING_PAYMENT') return qr.value ? 'pay' : 'loading';
  if (s === 'EXPIRED') return 'expired';
  if (s === 'CANCELLED') return 'cancelled';
  return 'paid';
});

const {
  label: timeLeft,
  expired,
  secondsLeft,
} = useCountdown(() => qr.value?.expiresAt ?? status.value?.expiresAt);
const progress = computed(() => Math.min(100, (secondsLeft.value / (15 * 60)) * 100));

async function loadStatus() {
  status.value = await api.get<PaymentStatus>(`/me/orders/${id}/payment`);
}

async function start() {
  try {
    await loadStatus();
    if (status.value?.orderStatus === 'PENDING_PAYMENT') {
      qr.value = await api.post<BakongQr>(`/me/orders/${id}/pay/bakong`);
    }
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'ORDER_EXPIRED') await loadStatus().catch(() => undefined);
    else loadError.value = err.status === 404 ? 'This order does not exist.' : err.message;
  }
}

// Check for the payment every 3 seconds while the page is open and visible.
let timer: ReturnType<typeof setInterval> | undefined;
async function poll() {
  if (state.value !== 'pay' || document.hidden) return;
  try {
    await loadStatus();
  } catch {
    // a missed check is fine: the next one comes in 3 seconds
  }
}
onMounted(async () => {
  await start();
  timer = setInterval(poll, 3000);
  document.addEventListener('visibilitychange', poll);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  document.removeEventListener('visibilitychange', poll);
});
// Time is up on the screen: ask the server (it marks the order expired).
watch(expired, (now) => now && state.value === 'pay' && setTimeout(poll, 1500));

// ── Actions ─────────────────────────────────────────────────
const confirmCancel = ref(false);
const working = ref(false);
async function cancel() {
  working.value = true;
  try {
    await api.post(`/me/orders/${id}/cancel`);
    await loadStatus();
  } catch (e) {
    toast.add({ title: 'Not cancelled', description: toApiError(e).message, color: 'error' });
  } finally {
    working.value = false;
    confirmCancel.value = false;
  }
}

/** The bag was emptied at checkout: put this order's items back after it expired or was cancelled. */
async function putBack() {
  working.value = true;
  try {
    const order = await api.get<Order>(`/me/orders/${id}`);
    await api.post('/me/cart/merge', {
      items: order.items.map((item) => ({ variantId: item.variantId, quantity: item.quantity })),
    });
    await bag.loadCart();
    await navigateTo('/bag');
  } catch (e) {
    toast.add({ title: 'Not added back', description: toApiError(e).message, color: 'error' });
  } finally {
    working.value = false;
  }
}

async function mockPay() {
  working.value = true;
  try {
    await api.post(`/me/orders/${id}/payment/mock-pay`);
    await loadStatus();
  } finally {
    working.value = false;
  }
}

async function saveQr() {
  await card.value?.save();
}
</script>

<template>
  <div class="mx-auto max-w-md px-4 pb-6 pt-2 sm:px-6">
    <BackLink class="-ml-0.5" fallback="/account/orders" label="Your orders" direct />
    <div v-if="state === 'loading'" class="py-24 text-center text-muted" role="status">
      Preparing your payment…
    </div>

    <div v-else-if="state === 'error'" class="py-16">
      <p class="text-[15px]">{{ loadError }}</p>
      <UButton to="/account/orders" label="Your orders" class="mt-5" />
    </div>

    <!-- Waiting for the payment -->
    <section v-else-if="state === 'pay' && qr" aria-labelledby="pay-heading">
      <p class="text-[13px] text-muted">Order {{ qr.orderNo }}</p>
      <h1 id="pay-heading" class="sr-only">Pay with Bakong</h1>
      <p class="display mt-1 text-[64px]">{{ formatUSD(qr.amount) }}</p>

      <StoreKhqrCard
        ref="card"
        :qr="qr.qr"
        :merchant-name="qr.merchantName"
        :amount="qr.amount"
        class="mt-5"
      />

      <div class="mt-5 flex items-baseline justify-between">
        <span class="text-[15px] font-semibold">Pay within</span>
        <span class="text-[28px] font-bold tabular-nums" aria-live="off">{{ timeLeft }}</span>
      </div>
      <div class="mt-2 h-0.5 bg-line" aria-hidden="true">
        <div
          class="h-0.5 bg-ink transition-[width] duration-1000 ease-linear"
          :style="{ width: `${progress}%` }"
        />
      </div>

      <p class="mt-4 text-sm leading-relaxed">
        Scan with ABA, ACLEDA, Wing or any bank app in Cambodia. This page changes by itself when
        the payment arrives.
      </p>
      <p class="sr-only" aria-live="polite">Waiting for your payment.</p>

      <div class="mt-6 flex flex-col gap-2.5">
        <UButton
          label="Save QR to photos"
          size="xl"
          block
          icon="i-lucide-download"
          @click="saveQr"
        />
        <template v-if="!confirmCancel">
          <UButton
            label="Cancel order"
            variant="ghost"
            size="lg"
            block
            @click="confirmCancel = true"
          />
        </template>
        <div v-else class="border border-line p-3 text-sm">
          <p>Cancel this order? Your items go back on the shelf.</p>
          <div class="mt-3 flex gap-2">
            <UButton label="Yes, cancel" color="error" :loading="working" @click="cancel" />
            <UButton label="Keep it" variant="outline" @click="confirmCancel = false" />
          </div>
        </div>
      </div>

      <div v-if="qr.mode === 'mock'" class="mt-8 border border-dashed border-[#b3b3b3] p-4 text-sm">
        <p class="font-semibold">Test mode</p>
        <p class="mt-1 text-muted">
          Payments are simulated: no real money moves. Use this to try the next step.
        </p>
        <UButton
          label="Simulate payment"
          variant="outline"
          class="mt-3"
          :loading="working"
          @click="mockPay"
        />
      </div>
    </section>

    <!-- Paid: the pickup code -->
    <section v-else-if="state === 'paid' && status" aria-labelledby="paid-heading" class="pt-6">
      <UIcon name="i-lucide-circle-check" class="size-10" aria-hidden="true" />
      <h1 id="paid-heading" class="display mt-3 text-[64px]">Paid</h1>
      <p class="mt-2 text-[15px]">Thank you. Show this code at the shop to collect your order:</p>
      <p class="display mt-6 text-center text-[72px] tracking-[0.06em]" aria-label="Pickup code">
        {{ status.pickupCode ? spacedCode(status.pickupCode) : '…' }}
      </p>
      <p class="mt-4 text-center text-sm text-muted">Order {{ status.orderNo }}</p>
      <div class="mt-8 flex flex-col gap-2.5">
        <UButton :to="`/account/orders/${id}`" label="See your order" size="xl" block />
        <UButton to="/" label="Continue shopping" variant="ghost" size="lg" block />
      </div>
    </section>

    <!-- Not paid -->
    <section v-else aria-labelledby="off-heading" class="pt-6">
      <h1 id="off-heading" class="display text-[56px]">
        {{ state === 'expired' ? 'Time ran out' : 'Order cancelled' }}
      </h1>
      <p class="mt-3 text-[15px] leading-relaxed">
        {{
          state === 'expired'
            ? 'The order was not paid within 15 minutes, so the items went back on the shelf. If you paid just now, the money is safe: the shop will see it.'
            : 'Nothing was charged.'
        }}
      </p>
      <div class="mt-8 flex flex-col gap-2.5">
        <UButton
          label="Put the items back in my bag"
          size="xl"
          block
          :loading="working"
          @click="putBack"
        />
        <UButton to="/" label="Continue shopping" variant="ghost" size="lg" block />
      </div>
    </section>
  </div>
</template>
