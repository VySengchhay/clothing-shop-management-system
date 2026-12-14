<script setup lang="ts">
import type { AdminOrderListItem, OrderCounts } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'Orders' });

const route = useRoute();
const api = useApi();
const toast = useToast();

type Tab = 'prepare' | 'ready' | 'overdue' | 'issues' | 'all';
const TABS: {
  value: Tab;
  label: string;
  count?: keyof OrderCounts;
  query: Record<string, string>;
}[] = [
  {
    value: 'prepare',
    label: 'To prepare',
    count: 'toPrepare',
    query: { channel: 'ONLINE', status: 'PAID' },
  },
  {
    value: 'ready',
    label: 'Ready for pickup',
    count: 'readyForPickup',
    query: { channel: 'ONLINE', status: 'READY_FOR_PICKUP' },
  },
  { value: 'overdue', label: 'Not collected', count: 'overdue', query: { overdue: 'true' } },
  { value: 'issues', label: 'Needs attention', count: 'issues', query: { issue: 'ANY' } },
  { value: 'all', label: 'All orders', query: {} },
];

const tab = computed<Tab>(() =>
  TABS.some((t) => t.value === route.query.tab) ? (route.query.tab as Tab) : 'prepare',
);
const search = ref(typeof route.query.q === 'string' ? route.query.q : '');
const q = computed(() => (typeof route.query.q === 'string' ? route.query.q : ''));
const selectedId = computed(() =>
  typeof route.query.order === 'string' ? route.query.order : null,
);
const foundCode = ref<string | null>(null);

const orders = ref<AdminOrderListItem[]>([]);
const total = ref(0);
const counts = ref<OrderCounts | null>(null);
const loading = ref(false);
const page = ref(1);
const error = ref<string | null>(null);

async function load(reset = true) {
  loading.value = true;
  error.value = null;
  if (reset) page.value = 1;
  try {
    const definition = TABS.find((t) => t.value === tab.value)!;
    // A search looks through all orders, whatever the tab.
    const filter = q.value ? { search: q.value } : definition.query;
    const [list, c] = await Promise.all([
      api.page<AdminOrderListItem>('/admin/orders', { ...filter, page: page.value, limit: 30 }),
      api.get<OrderCounts>('/admin/orders/counts'),
    ]);
    orders.value = reset ? list.data : [...orders.value, ...list.data];
    total.value = list.meta.total;
    counts.value = c;
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    loading.value = false;
  }
}
watch([tab, q], () => load(), { immediate: true });

const setQuery = (patch: Record<string, string | undefined>) =>
  navigateTo({ query: { ...route.query, ...patch } }, { replace: true });
const open = (id: string) => {
  foundCode.value = null;
  setQuery({ order: id });
};
const close = () => {
  foundCode.value = null;
  setQuery({ order: undefined });
};
function submitSearch() {
  setQuery({ q: search.value.trim() || undefined, order: undefined });
}

// ── Hand over: the code the customer shows → their order ────
const code = ref('');
const checking = ref(false);
async function checkCode() {
  const value = code.value.trim();
  if (value.length < 4) return;
  checking.value = true;
  try {
    const order = await api.get<{ id: string; status: string }>(
      `/admin/orders/pickup/${encodeURIComponent(value)}`,
    );
    foundCode.value = value;
    await setQuery({ order: order.id });
    foundCode.value = value;
    code.value = '';
  } catch (e) {
    const err = toApiError(e);
    toast.add({
      title: err.code === 'PICKUP_CODE_NOT_FOUND' ? 'No order has this code' : 'Not found',
      description:
        err.code === 'PICKUP_CODE_NOT_FOUND'
          ? 'Check the code on the customer’s phone.'
          : err.message,
      color: 'error',
    });
  } finally {
    checking.value = false;
  }
}

const panelOpen = computed({
  get: () => !!selectedId.value,
  set: (value: boolean) => {
    if (!value) close();
  },
});
</script>

<template>
  <div class="px-5 py-7 sm:px-7">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <h1 class="display text-[44px]">Orders</h1>
      <form class="flex items-end gap-2" @submit.prevent="checkCode">
        <UFormField label="Hand over an order" name="code">
          <UInput
            v-model="code"
            placeholder="Pickup code"
            autocomplete="off"
            autocapitalize="characters"
            size="lg"
            class="w-44"
            :ui="{
              base: 'font-bold tracking-[0.1em] uppercase placeholder:font-normal placeholder:tracking-normal placeholder:normal-case',
            }"
          />
        </UFormField>
        <UButton type="submit" label="Check" size="lg" variant="outline" :loading="checking" />
      </form>
    </div>

    <form role="search" class="mt-5 max-w-md" @submit.prevent="submitSearch">
      <UInput
        v-model="search"
        icon="i-lucide-search"
        placeholder="Order number, name or phone"
        aria-label="Search orders"
        size="lg"
        class="w-full"
      />
    </form>

    <nav
      v-if="!q"
      aria-label="Order lists"
      class="mt-5 flex gap-6 overflow-x-auto border-b border-line"
    >
      <NuxtLink
        v-for="t in TABS"
        :key="t.value"
        :to="{ query: { tab: t.value } }"
        replace
        class="-mb-px shrink-0 border-b-2 pb-3 text-[15px]"
        :class="[
          tab === t.value
            ? 'border-ink font-semibold'
            : 'border-transparent text-muted hover:text-ink',
          t.value === 'issues' && counts?.issues ? 'text-alert' : '',
        ]"
        :aria-current="tab === t.value ? 'page' : undefined"
      >
        {{ t.label
        }}<span
          v-if="t.count && counts"
          class="ml-1.5 tabular-nums"
          :class="tab === t.value ? '' : 'text-[#9a9a9a]'"
          >{{ counts[t.count] }}</span
        >
      </NuxtLink>
    </nav>
    <p v-else class="mt-5 text-sm">
      Results for “{{ q }}”
      <button
        type="button"
        class="ml-2 underline underline-offset-4"
        @click="
          search = '';
          setQuery({ q: undefined });
        "
      >
        Clear
      </button>
    </p>

    <UAlert v-if="error" color="error" variant="soft" class="mt-6" :description="error" />
    <p v-else-if="!loading && !orders.length" class="py-12 text-[15px] text-muted">
      {{
        q
          ? 'No orders match.'
          : tab === 'prepare'
            ? 'Nothing to prepare. All caught up.'
            : 'No orders here.'
      }}
    </p>

    <div v-else class="mt-2 overflow-x-auto">
      <table class="w-full min-w-[640px] border-collapse text-[14px]">
        <thead>
          <tr class="text-left text-[12px] text-muted">
            <th class="h-9 pr-3 font-medium">Order</th>
            <th class="h-9 pr-3 font-medium">Customer</th>
            <th class="h-9 pr-3 font-medium">Status</th>
            <th class="h-9 pr-3 text-right font-medium">Total</th>
            <th class="h-9 font-medium">When</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="order in orders"
            :key="order.id"
            class="cursor-pointer border-t border-[#ececec] hover:bg-[#f6f6f6]"
            :class="order.id === selectedId ? 'bg-[#f2f2f2]' : ''"
            @click="open(order.id)"
          >
            <td class="h-12 pr-3">
              <button
                type="button"
                class="font-semibold hover:underline"
                @click.stop="open(order.id)"
              >
                {{ order.orderNo }}
              </button>
              <span v-if="order.channel === 'POS'" class="ml-2 text-[12px] text-muted"
                >counter</span
              >
            </td>
            <td class="pr-3">{{ order.customer?.name ?? '—' }}</td>
            <td
              class="pr-3"
              :class="{
                'text-alert': order.issue || ['alert'].includes(staffStatus(order).tone),
                'text-muted': ['done', 'off'].includes(staffStatus(order).tone),
              }"
            >
              {{ order.issue ? ISSUE_LABEL[order.issue].title : staffStatus(order).label }}
            </td>
            <td class="pr-3 text-right">{{ formatUSD(order.total) }}</td>
            <td class="text-muted">{{ formatShopTime(order.paidAt ?? order.createdAt) }}</td>
          </tr>
        </tbody>
      </table>
      <div v-if="orders.length < total" class="mt-6 flex justify-center">
        <UButton
          label="Show more"
          variant="outline"
          :loading="loading"
          @click="
            page++;
            load(false);
          "
        />
      </div>
    </div>

    <USlideover
      v-model:open="panelOpen"
      side="right"
      :ui="{ content: 'max-w-md' }"
      title="Order"
      description="Order details"
    >
      <template #content>
        <div class="relative h-full">
          <UButton
            icon="i-lucide-x"
            variant="ghost"
            aria-label="Close"
            class="absolute right-3 top-3 z-10"
            @click="close"
          />
          <AdminOrderPanel
            v-if="selectedId"
            :order-id="selectedId"
            :code="foundCode"
            @changed="load()"
          />
        </div>
      </template>
    </USlideover>
  </div>
</template>
