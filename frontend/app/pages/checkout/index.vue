<script setup lang="ts">
import type { MyCustomer, Order } from '~/types/api';

definePageMeta({ middleware: 'auth' });
useHead({ title: 'Checkout' });

const api = useApi();
const bag = useBagStore();
const toast = useToast();

const customer = ref<MyCustomer | null>(null);
const phone = ref('');
const note = ref('');
interface CheckoutProblem {
  message: string;
  field?: 'phone';
  action?: { label: string; to: string };
}
const error = ref<CheckoutProblem | null>(null);
const placing = ref(false);
/** One key per attempt: pressing twice (or a retry after a lost answer) never makes two orders. */
let attemptKey = crypto.randomUUID();

onMounted(async () => {
  await Promise.all([
    bag.sync(),
    api.get<MyCustomer>('/me/customer').then((c) => (customer.value = c)),
  ]).catch(() => undefined);
  if (customer.value?.phoneDisplay) phone.value = customer.value.phoneDisplay;
  if (!bag.cart?.items.length) await navigateTo('/bag', { replace: true });
});

const needsPhone = computed(() => !customer.value?.phone);
const items = computed(() => bag.cart?.items ?? []);

async function placeOrder() {
  error.value = null;
  if (needsPhone.value && !phone.value.trim()) {
    error.value = {
      message: 'Add a phone number so the shop can call you when your order is ready.',
      field: 'phone',
    };
    return;
  }
  placing.value = true;
  try {
    const order = await api.post<Order>(
      '/me/checkout',
      { phone: phone.value.trim() || undefined, note: note.value.trim() || undefined },
      { headers: { 'Idempotency-Key': attemptKey } },
    );
    bag.clearLocal();
    await navigateTo(`/checkout/pay/${order.id}`, { replace: true });
  } catch (e) {
    const err = toApiError(e);
    attemptKey = crypto.randomUUID();
    const map: Record<string, CheckoutProblem> = {
      PHONE_REQUIRED: { message: err.message, field: 'phone' },
      PHONE_IN_USE: {
        message:
          'This phone number belongs to another customer. Use another number, or ask the shop.',
        field: 'phone',
      },
      VALIDATION_ERROR: {
        message: 'Check the phone number: a Cambodian number like 012 345 678.',
        field: 'phone',
      },
      INSUFFICIENT_STOCK: {
        message: err.message,
        action: { label: 'Back to your bag', to: '/bag' },
      },
      ITEM_NOT_AVAILABLE: {
        message: err.message,
        action: { label: 'Back to your bag', to: '/bag' },
      },
      CART_EMPTY: { message: 'Your bag is empty.', action: { label: 'Start shopping', to: '/' } },
      TOO_MANY_PENDING_ORDERS: {
        message: 'You already have orders waiting for payment. Pay or cancel one of them first.',
        action: { label: 'Your orders', to: '/account/orders' },
      },
    };
    error.value = map[err.code] ?? { message: err.message };
    if (err.code === 'INSUFFICIENT_STOCK' || err.code === 'ITEM_NOT_AVAILABLE')
      await bag.loadCart().catch(() => undefined);
  } finally {
    placing.value = false;
  }
}
const savings = computed(() =>
  (bag.cart?.items ?? []).reduce(
    (sum, l) => sum + (l.listPrice ? (Number(l.listPrice) - Number(l.unitPrice)) * l.quantity : 0),
    0,
  ),
);
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
    <BackLink class="-ml-0.5" fallback="/bag" label="Back to bag" />
    <h1 class="display text-[56px] sm:text-[80px]">Checkout</h1>

    <div class="mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-10">
      <form class="space-y-8" novalidate @submit.prevent="placeOrder">
        <section aria-labelledby="pickup-heading">
          <h2 id="pickup-heading" class="text-[15px] font-semibold">Pickup</h2>
          <p class="mt-1 text-[15px] leading-relaxed">
            Collect your order at the shop in Phnom Penh. We show your pickup code as soon as you
            pay.
          </p>
          <UFormField
            label="Phone number"
            :description="
              needsPhone
                ? 'The shop calls this number when your order is ready.'
                : 'The shop calls this number when your order is ready. Change it if you like.'
            "
            :error="error?.field === 'phone' ? error.message : undefined"
            class="mt-4"
            name="phone"
          >
            <UInput
              v-model="phone"
              type="tel"
              inputmode="tel"
              autocomplete="tel"
              placeholder="012 345 678"
              size="xl"
              class="w-full sm:max-w-xs"
            />
          </UFormField>
          <UFormField label="Note for the shop (optional)" class="mt-4" name="note">
            <UTextarea
              v-model="note"
              :rows="2"
              :maxlength="500"
              placeholder="For example: I will come after 5 pm"
              class="w-full"
            />
          </UFormField>
        </section>

        <section aria-labelledby="payment-heading">
          <h2 id="payment-heading" class="text-[15px] font-semibold">Payment</h2>
          <p class="mt-1 text-[15px] leading-relaxed">
            Bakong KHQR: scan with ABA, ACLEDA, Wing or any bank app in Cambodia. Your items are
            held for 15 minutes while you pay.
          </p>
        </section>

        <UAlert
          v-if="error && !error.field"
          color="error"
          variant="soft"
          :description="error.message"
          :actions="
            error.action
              ? [{ label: error.action.label, to: error.action.to, variant: 'outline' }]
              : undefined
          "
        />

        <UButton
          type="submit"
          size="xl"
          block
          :loading="placing"
          label="Pay with Bakong"
          class="lg:hidden"
        />
      </form>

      <aside class="mt-10 lg:sticky lg:top-20 lg:mt-0" aria-label="Order summary">
        <h2 class="text-[15px] font-semibold">Your order</h2>
        <ul class="mt-3 border-t border-line">
          <li
            v-for="item in items"
            :key="item.variantId"
            class="flex justify-between gap-3 border-b border-line py-3 text-sm"
          >
            <span>
              {{ item.productName }}<br />
              <span class="text-muted"
                >{{ item.color }}, {{ item.size
                }}<template v-if="item.quantity > 1">, × {{ item.quantity }}</template></span
              >
            </span>
            <span class="shrink-0">{{ formatUSD(item.lineTotal) }}</span>
          </li>
        </ul>
        <p
          v-if="savings > 0"
          class="mt-3 flex justify-between text-[15px] font-semibold text-alert"
        >
          <span>You save</span><span>{{ formatUSD(savings) }}</span>
        </p>
        <p class="mt-3 flex justify-between text-lg font-semibold">
          <span>Total</span><span>{{ formatUSD(bag.cart?.subtotal ?? '0') }}</span>
        </p>
        <UButton
          size="xl"
          block
          :loading="placing"
          label="Pay with Bakong"
          class="mt-5 hidden lg:flex"
          @click="placeOrder"
        />
      </aside>
    </div>
  </div>
</template>
