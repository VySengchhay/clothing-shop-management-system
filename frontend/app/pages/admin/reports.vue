<script setup lang="ts">
import type { InventoryReport, SalesReport, TopProduct } from '~/types/api';

definePageMeta({ layout: 'admin', middleware: ['staff', 'admin'] });
useHead({ title: 'Reports' });

const route = useRoute();
const api = useApi();

// ── Dates are the shop's days (Phnom Penh) ──────────────────
const shopDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Phnom_Penh' });
const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const today = shopDay(new Date());
const monthStart = `${today.slice(0, 8)}01`;
const lastMonthEnd = addDays(monthStart, -1);
const PRESETS = [
  { label: 'Today', from: today, to: today },
  { label: 'Last 7 days', from: addDays(today, -6), to: today },
  { label: 'This month', from: monthStart, to: today },
  { label: 'Last month', from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  { label: 'Last 30 days', from: addDays(today, -29), to: today },
];

const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const from = computed(() => (isDay(route.query.from) ? route.query.from : addDays(today, -29)));
const to = computed(() => (isDay(route.query.to) ? route.query.to : today));
const activePreset = computed(
  () => PRESETS.find((p) => p.from === from.value && p.to === to.value)?.label,
);
const custom = reactive({ from: from.value, to: to.value });
watch([from, to], ([f, t]) => Object.assign(custom, { from: f, to: t }));

const setRange = (f: string, t: string) =>
  navigateTo({ query: { ...route.query, from: f, to: t } }, { replace: true });
function applyCustom() {
  if (!isDay(custom.from) || !isDay(custom.to)) return;
  if (custom.from > custom.to) setRange(custom.to, custom.from);
  else setRange(custom.from, custom.to);
}

const niceDay = (day: string, year = false) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    day: 'numeric',
    month: 'short',
    ...(year ? { year: 'numeric' } : {}),
  });
const rangeText = computed(() =>
  from.value === to.value
    ? niceDay(from.value, true)
    : `${niceDay(from.value)} to ${niceDay(to.value, true)}`,
);

// ── Data ────────────────────────────────────────────────────
const sales = ref<SalesReport | null>(null);
const top = ref<TopProduct[]>([]);
const topBy = ref<'quantity' | 'revenue'>('quantity');
const stock = ref<InventoryReport | null>(null);
const loading = ref(false);
const error = ref<string | null>(null);

async function loadSales() {
  loading.value = true;
  error.value = null;
  try {
    const range = { from: from.value, to: to.value };
    const [s, t] = await Promise.all([
      api.get<SalesReport>('/admin/reports/sales', range),
      api.get<{ products: TopProduct[] }>('/admin/reports/top-products', {
        ...range,
        limit: 10,
        sortBy: topBy.value,
      }),
    ]);
    sales.value = s;
    top.value = t.products;
  } catch (e) {
    error.value = toApiError(e).message;
  } finally {
    loading.value = false;
  }
}
watch([from, to, topBy], loadSales, { immediate: true });
onMounted(async () => (stock.value = await api.get<InventoryReport>('/admin/reports/inventory')));

const share = (part: string, whole: string) =>
  Number(whole) ? Math.round((Number(part) / Number(whole)) * 100) : 0;

function downloadCsv() {
  if (!sales.value) return;
  const lines = [
    'Day,Orders,Items,Counter (USD),Online (USD),Total (USD)',
    ...sales.value.days.map((d) =>
      [d.day, d.orders, d.items, d.byChannel?.POS ?? '', d.byChannel?.ONLINE ?? '', d.revenue].join(
        ',',
      ),
    ),
  ];
  const url = URL.createObjectURL(new Blob([`${lines.join('\n')}\n`], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), {
    href: url,
    download: `sales-${from.value}-to-${to.value}.csv`,
  });
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div class="px-5 py-7 sm:px-7">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="display text-[44px]">Reports</h1>
        <p class="text-[15px] text-muted">
          {{ rangeText }}. Paid orders, by the day they were paid.
        </p>
      </div>
      <UButton
        label="Download CSV"
        icon="i-lucide-download"
        variant="outline"
        :disabled="!sales"
        @click="downloadCsv"
      />
    </div>

    <!-- Filters: one row, above everything they change -->
    <div class="mt-6 flex flex-wrap items-end gap-2">
      <div class="flex flex-wrap border border-[#d9d9d9]" role="group" aria-label="Period">
        <button
          v-for="p in PRESETS"
          :key="p.label"
          type="button"
          class="h-10 px-3.5 text-[14px]"
          :class="
            activePreset === p.label ? 'bg-ink font-semibold text-white' : 'hover:bg-[#f4f4f4]'
          "
          :aria-pressed="activePreset === p.label"
          @click="setRange(p.from, p.to)"
        >
          {{ p.label }}
        </button>
      </div>
      <form class="flex items-end gap-2" @submit.prevent="applyCustom">
        <UFormField label="From" name="from">
          <UInput v-model="custom.from" type="date" :max="today" size="lg" />
        </UFormField>
        <UFormField label="To" name="to">
          <UInput v-model="custom.to" type="date" :max="today" size="lg" />
        </UFormField>
        <UButton type="submit" label="Show" variant="outline" size="lg" />
      </form>
    </div>

    <UAlert v-if="error" color="error" variant="soft" class="mt-6" :description="error" />

    <template v-if="sales">
      <dl
        class="mt-8 grid grid-cols-2 gap-px bg-line sm:grid-cols-4"
        :class="loading ? 'opacity-60' : ''"
        aria-live="polite"
      >
        <div class="bg-white py-3 pr-4">
          <dt class="text-[13px] text-muted">Sales</dt>
          <dd class="display text-[44px] leading-tight">{{ formatUSD(sales.totals.revenue) }}</dd>
        </div>
        <div class="bg-white px-4 py-3">
          <dt class="text-[13px] text-muted">Orders</dt>
          <dd class="text-[28px] font-bold tabular-nums">{{ sales.totals.orders }}</dd>
        </div>
        <div class="bg-white px-4 py-3">
          <dt class="text-[13px] text-muted">Pieces sold</dt>
          <dd class="text-[28px] font-bold tabular-nums">{{ sales.totals.items }}</dd>
        </div>
        <div class="bg-white px-4 py-3">
          <dt class="text-[13px] text-muted">Average order</dt>
          <dd class="text-[28px] font-bold tabular-nums">
            {{ formatUSD(sales.totals.averageOrder) }}
          </dd>
        </div>
      </dl>

      <div class="mt-4 grid max-w-2xl grid-cols-2 gap-6 text-[15px]">
        <p>
          <span class="flex items-center gap-2 text-muted"
            ><span class="size-3 rounded-[3px] bg-[#257de0]" />Counter, paid in cash</span
          >
          <strong class="tabular-nums">{{ formatUSD(sales.byChannel.POS.revenue) }}</strong>
          from {{ sales.byChannel.POS.orders }} sales ({{
            share(sales.byChannel.POS.revenue, sales.totals.revenue)
          }}%)
        </p>
        <p>
          <span class="flex items-center gap-2 text-muted"
            ><span class="size-3 rounded-[3px] bg-[#f47230]" />Online, paid by Bakong</span
          >
          <strong class="tabular-nums">{{ formatUSD(sales.byChannel.ONLINE.revenue) }}</strong>
          from {{ sales.byChannel.ONLINE.orders }} orders ({{
            share(sales.byChannel.ONLINE.revenue, sales.totals.revenue)
          }}%)
        </p>
      </div>

      <section class="mt-10" aria-labelledby="days-h">
        <h2 id="days-h" class="text-[20px] font-semibold">Sales per day</h2>
        <AdminSalesChart :days="sales.days" class="mt-3" />
      </section>

      <section class="mt-14" aria-labelledby="top-h">
        <div class="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="top-h" class="text-[20px] font-semibold">Best sellers</h2>
          <div class="flex border border-[#d9d9d9] text-[14px]" role="group" aria-label="Rank by">
            <button
              v-for="o in [
                { v: 'quantity', l: 'Pieces sold' },
                { v: 'revenue', l: 'Sales' },
              ] as const"
              :key="o.v"
              type="button"
              class="h-9 px-3"
              :class="topBy === o.v ? 'bg-ink font-semibold text-white' : 'hover:bg-[#f4f4f4]'"
              :aria-pressed="topBy === o.v"
              @click="topBy = o.v"
            >
              {{ o.l }}
            </button>
          </div>
        </div>
        <p v-if="!top.length" class="mt-4 text-muted">Nothing sold in this period.</p>
        <ol v-else class="mt-3 border-t border-line">
          <li
            v-for="p in top"
            :key="p.productId"
            class="flex items-center gap-4 border-b border-line py-2.5 text-[15px]"
          >
            <span class="w-6 text-right text-muted tabular-nums">{{ p.rank }}</span>
            <span class="min-w-0 flex-1">
              <NuxtLink
                :to="`/admin/products/${p.productId}`"
                class="font-semibold hover:underline"
                >{{ p.name }}</NuxtLink
              >
              <span class="ml-2 text-sm text-muted">{{ p.category }}</span>
            </span>
            <span
              class="w-24 text-right tabular-nums"
              :class="topBy === 'quantity' ? 'font-semibold' : 'text-muted'"
              >{{ p.quantity }} pcs</span
            >
            <span
              class="w-24 text-right tabular-nums"
              :class="topBy === 'revenue' ? 'font-semibold' : 'text-muted'"
              >{{ formatUSD(p.revenue) }}</span
            >
          </li>
        </ol>
      </section>
    </template>

    <section v-if="stock" class="mt-14" aria-labelledby="stock-h">
      <h2 id="stock-h" class="text-[20px] font-semibold">Stock by category</h2>
      <p class="mt-1 text-sm text-muted">Right now, whatever the dates above.</p>
      <div class="mt-3 overflow-x-auto">
        <table class="w-full min-w-[640px] border-collapse text-[14px]">
          <thead>
            <tr class="text-left text-[12px] text-muted">
              <th class="h-9 pr-3 font-medium">Category</th>
              <th class="h-9 pr-3 text-right font-medium">Products</th>
              <th class="h-9 pr-3 text-right font-medium">Pieces</th>
              <th class="h-9 pr-3 text-right font-medium">Running low</th>
              <th class="h-9 pr-3 text-right font-medium">Sold out</th>
              <th class="h-9 text-right font-medium">Value at shop prices</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="c in stock.categories.filter((c) => c.products > 0)"
              :key="c.categoryId"
              class="border-t border-[#ececec]"
            >
              <td class="h-10 pr-3">{{ c.name }}</td>
              <td class="pr-3 text-right tabular-nums">{{ c.products }}</td>
              <td class="pr-3 text-right tabular-nums">{{ c.units.toLocaleString('en-US') }}</td>
              <td class="pr-3 text-right tabular-nums">{{ c.lowStock }}</td>
              <td class="pr-3 text-right tabular-nums" :class="c.outOfStock ? 'text-alert' : ''">
                {{ c.outOfStock }}
              </td>
              <td class="text-right tabular-nums">{{ formatUSD(c.retailValue) }}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="border-t-2 border-ink font-semibold">
              <td class="h-10 pr-3">All</td>
              <td class="pr-3 text-right tabular-nums">
                {{ stock.categories.reduce((n, c) => n + c.products, 0) }}
              </td>
              <td class="pr-3 text-right tabular-nums">
                {{ stock.units.toLocaleString('en-US') }}
              </td>
              <td class="pr-3 text-right tabular-nums">{{ stock.lowStock }}</td>
              <td class="pr-3 text-right tabular-nums">{{ stock.outOfStock }}</td>
              <td class="text-right tabular-nums">{{ formatUSD(stock.retailValue) }}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  </div>
</template>
