<script setup lang="ts">
import type { AdminOrder, AuditEntry } from '~/types/api';

/**
 * One order for staff: what to give, to whom, what was paid, and the next action.
 * `code` is set when the order was found by its pickup code (ready to hand over).
 */
const props = defineProps<{ orderId: string; code?: string | null }>();
const emit = defineEmits<{ changed: [] }>();

const api = useApi();
const auth = useAuthStore();
const toast = useToast();

const order = ref<AdminOrder | null>(null);
const history = ref<AuditEntry[]>([]);
const error = ref<string | null>(null);
const working = ref<string | null>(null);
const pickupCode = ref(props.code ?? '');
const issueNote = ref('');

async function load() {
  error.value = null;
  try {
    [order.value, history.value] = await Promise.all([
      api.get<AdminOrder>(`/admin/orders/${props.orderId}`),
      api.get<AuditEntry[]>(`/admin/orders/${props.orderId}/history`),
    ]);
  } catch (e) {
    error.value = toApiError(e).message;
  }
}
watch(() => props.orderId, load, { immediate: true });
watch(
  () => props.code,
  (code) => (pickupCode.value = code ?? ''),
);

const canMarkReady = computed(
  () => order.value?.channel === 'ONLINE' && order.value.status === 'PAID',
);
const canHandOver = computed(
  () =>
    order.value?.channel === 'ONLINE' &&
    (order.value.status === 'PAID' || order.value.status === 'READY_FOR_PICKUP'),
);
const payment = computed(() => order.value?.payments.find((p) => p.status === 'PAID') ?? null);

async function act(name: string, run: () => Promise<unknown>, done: string) {
  working.value = name;
  try {
    await run();
    toast.add({ title: done, color: 'success' });
    await load();
    emit('changed');
  } catch (e) {
    const err = toApiError(e);
    toast.add({ title: 'Not done', description: err.message, color: 'error' });
  } finally {
    working.value = null;
  }
}

const markReady = () =>
  act('ready', () => api.post(`/admin/orders/${props.orderId}/ready`), 'Marked as ready');
const handOver = () =>
  act('pickup', () => api.post('/admin/orders/pickup', { code: pickupCode.value }), 'Handed over');
const resolveIssue = () =>
  act(
    'issue',
    () => api.post(`/admin/orders/${props.orderId}/resolve-issue`, { note: issueNote.value }),
    'Issue resolved',
  );
</script>

<template>
  <div class="flex h-full flex-col overflow-y-auto">
    <p v-if="error" class="p-6 text-alert">{{ error }}</p>
    <div v-else-if="!order" class="p-6 text-muted" role="status">Loading the order…</div>

    <template v-else>
      <div class="border-b border-line p-6">
        <p class="text-[13px] text-muted">
          <template v-if="order.channel === 'POS'"
            >Counter sale, {{ formatShopTime(order.createdAt) }}</template
          >
          <template v-else-if="payment"
            >Paid with Bakong, {{ formatShopTime(order.paidAt) }}</template
          >
          <template v-else>Online order, {{ formatShopTime(order.createdAt) }}</template>
        </p>
        <h2 class="mt-1 text-[22px] font-bold">{{ order.orderNo }}</h2>
        <p
          class="mt-1 text-sm font-semibold"
          :class="{
            'text-alert': ['alert', 'off'].includes(staffStatus(order).tone),
            'text-muted': staffStatus(order).tone === 'done',
          }"
        >
          {{ staffStatus(order).label }}
          <template v-if="order.pickupDueAt && order.status !== 'PICKED_UP'">
            , collect by {{ formatShopTime(order.pickupDueAt).split(',')[0] }}</template
          >
        </p>
        <p v-if="order.customer" class="mt-3">
          {{ order.customer.name
          }}<template v-if="order.customer.phoneDisplay"
            >, {{ order.customer.phoneDisplay }}</template
          >
        </p>
        <p v-if="order.note" class="mt-2 bg-[#f6f6f6] p-2.5 text-sm">“{{ order.note }}”</p>
      </div>

      <div v-if="order.issue" class="border-b border-line bg-[#fdf0ee] p-6">
        <p class="font-semibold text-alert">{{ ISSUE_LABEL[order.issue].title }}</p>
        <p class="mt-1 text-sm">{{ ISSUE_LABEL[order.issue].todo }}</p>
        <form v-if="auth.isAdmin" class="mt-3 flex flex-col gap-2" @submit.prevent="resolveIssue">
          <UTextarea
            v-model="issueNote"
            :rows="2"
            placeholder="What you did, e.g. Refunded $25.00 by Bakong on 14 Dec"
            aria-label="What was done"
          />
          <UButton
            type="submit"
            label="Mark resolved"
            :disabled="issueNote.trim().length < 3"
            :loading="working === 'issue'"
            class="self-start"
          />
        </form>
        <p v-else class="mt-2 text-sm text-muted">An admin marks it resolved.</p>
      </div>

      <div class="p-6">
        <ul class="border-t border-line">
          <li
            v-for="item in order.items"
            :key="item.id"
            class="flex justify-between gap-3 border-b border-line py-3"
          >
            <span>
              {{ item.productName }}<br />
              <span class="text-sm text-muted"
                >{{ item.color }}, {{ item.size }}, {{ item.quantity }} pc, {{ item.sku }}</span
              >
            </span>
            <span class="shrink-0">{{ formatUSD(item.lineTotal) }}</span>
          </li>
        </ul>
        <p class="mt-3 flex justify-between font-bold">
          <span>Total</span><span>{{ formatUSD(order.total) }}</span>
        </p>
        <p v-if="payment?.cashReceived" class="mt-1 flex justify-between text-sm text-muted">
          <span>Cash {{ formatUSD(payment.cashReceived) }}, change</span
          ><span>{{ formatUSD(payment.change) }}</span>
        </p>

        <div class="mt-6 flex flex-col gap-3">
          <UButton
            v-if="canMarkReady"
            label="Mark as ready"
            size="lg"
            block
            :loading="working === 'ready'"
            @click="markReady"
          />
          <form v-if="canHandOver" class="border-t border-line pt-4" @submit.prevent="handOver">
            <label for="panel-code" class="font-semibold">Hand over</label>
            <p class="mt-0.5 text-sm text-muted">Type the 6-letter code the customer shows.</p>
            <div class="mt-2 flex gap-2">
              <UInput
                id="panel-code"
                v-model="pickupCode"
                size="xl"
                autocomplete="off"
                autocapitalize="characters"
                class="flex-1"
                :ui="{
                  base: 'text-xl font-bold tracking-[0.12em] uppercase placeholder:font-normal placeholder:tracking-normal placeholder:normal-case',
                }"
              />
              <UButton
                type="submit"
                label="Hand over"
                size="xl"
                :disabled="pickupCode.trim().length < 4"
                :loading="working === 'pickup'"
              />
            </div>
          </form>
          <UButton
            v-if="order.paidAt && order.status !== 'EXPIRED'"
            :to="`/admin/orders/${order.id}/receipt?print=1`"
            target="_blank"
            label="Print receipt"
            icon="i-lucide-printer"
            variant="outline"
            block
          />
        </div>

        <h3 class="mt-8 text-[13px] font-semibold">History</h3>
        <ol class="mt-2 space-y-2 text-sm">
          <li v-for="entry in history" :key="entry.id" class="flex gap-3">
            <span class="w-28 shrink-0 text-muted"
              >{{ formatShopTime(entry.createdAt).replace(/^\d+ \w+ \d+, /, '') }}<br />{{
                formatShopTime(entry.createdAt).split(',')[0]
              }}</span
            >
            <span
              >{{ historyLabel(entry.action, entry.after)
              }}<span v-if="entry.user" class="text-muted">, {{ entry.user.name }}</span></span
            >
          </li>
          <li v-if="!history.length" class="text-muted">Nothing recorded yet.</li>
        </ol>
      </div>
    </template>
  </div>
</template>
