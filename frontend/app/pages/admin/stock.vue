<script setup lang="ts">
import type {
  InventorySummary,
  LowStockItem,
  MovementType,
  ScanResult,
  StockMovement,
} from '~/types/api';

definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'Stock' });

const route = useRoute();
const api = useApi();
const toast = useToast();

type Tab = 'low' | 'receive' | 'history';
const TABS: { value: Tab; label: string }[] = [
  { value: 'low', label: 'Running low' },
  { value: 'receive', label: 'Receive goods' },
  { value: 'history', label: 'History' },
];
const tab = computed<Tab>(() =>
  TABS.some((t) => t.value === route.query.tab) ? (route.query.tab as Tab) : 'low',
);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

const summary = ref<InventorySummary | null>(null);
const loadSummary = async () =>
  (summary.value = await api.get<InventorySummary>('/admin/inventory/summary'));
onMounted(loadSummary);

// ── Running low ─────────────────────────────────────────────
const lowSearch = ref(str(route.query.q));
const onlyOut = computed(() => route.query.out === '1');
const low = ref<LowStockItem[]>([]);
const lowTotal = ref(0);
const lowPage = ref(1);
const loadingLow = ref(false);
async function loadLow(reset = true) {
  loadingLow.value = true;
  if (reset) lowPage.value = 1;
  try {
    const r = await api.page<LowStockItem>('/admin/inventory/low-stock', {
      search: str(route.query.q),
      outOfStock: onlyOut.value || undefined,
      page: lowPage.value,
      limit: 50,
    });
    low.value = reset ? r.data : [...low.value, ...r.data];
    lowTotal.value = r.meta.total;
  } finally {
    loadingLow.value = false;
  }
}

const stockFor = ref<{ id: string; label: string; sku: string; stockQuantity: number } | null>(
  null,
);
function stockSaved(id: string, after: number) {
  const row = low.value.find((r) => r.id === id);
  if (row) {
    row.stockQuantity = after;
    row.outOfStock = after === 0;
  }
  stockFor.value = null;
  loadSummary();
}

// ── Receive goods: several items in one go ─────────────────
interface ReceiveLine {
  variantId: string;
  label: string;
  sku: string;
  stock: number;
  quantity: number | null;
}
const lines = ref<ReceiveLine[]>([]);
const code = ref('');
const note = ref('');
const finding = ref(false);
const receiving = ref(false);
const codeInput = ref<{ inputRef?: HTMLInputElement } | null>(null);
/** Scans are handled one after another, so a fast scanner never adds a line twice. */
let queue = Promise.resolve();
function addByCode() {
  const value = code.value.trim();
  if (!value) return;
  code.value = '';
  queue = queue.then(() => lookup(value));
}
async function lookup(value: string) {
  finding.value = true;
  try {
    const item = await api.get<ScanResult>('/admin/pos/scan', { code: value });
    const existing = lines.value.find((l) => l.variantId === item.variantId);
    if (existing) existing.quantity = (existing.quantity ?? 0) + 1;
    else
      lines.value.push({
        variantId: item.variantId,
        label: `${item.productName}, ${item.color}, ${item.size}`,
        sku: item.sku,
        stock: item.stockQuantity,
        quantity: 1,
      });
  } catch (e) {
    const err = toApiError(e);
    toast.add({
      title: err.status === 404 ? `No item with code “${value}”` : 'Not found',
      description:
        err.status === 404
          ? 'Use the SKU or barcode of one size and colour, e.g. JKT-010-BLAC-M.'
          : err.message,
      color: 'error',
    });
  } finally {
    finding.value = false;
    nextTick(() => codeInput.value?.inputRef?.focus());
  }
}
const receiveCount = computed(() => lines.value.reduce((n, l) => n + (l.quantity ?? 0), 0));
const canReceive = computed(
  () => lines.value.length > 0 && lines.value.every((l) => (l.quantity ?? 0) > 0),
);
async function receive() {
  if (!canReceive.value) return;
  receiving.value = true;
  try {
    await api.post('/admin/inventory/stock-in', {
      items: lines.value.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
      note: note.value.trim() || undefined,
    });
    toast.add({ title: `Received ${receiveCount.value} items`, color: 'success' });
    lines.value = [];
    note.value = '';
    loadSummary();
  } catch (e) {
    toast.add({ title: 'Not saved', description: toApiError(e).message, color: 'error' });
  } finally {
    receiving.value = false;
  }
}

// ── History ─────────────────────────────────────────────────
const TYPES = [
  { label: 'All changes', value: 'all' },
  { label: 'Received', value: 'IN' },
  { label: 'Sold', value: 'SALE' },
  { label: 'Corrected', value: 'ADJUST' },
];
const typeModel = computed({
  get: () => str(route.query.type) || 'all',
  set: (v: string) => setQuery({ type: v === 'all' ? undefined : v }),
});
const movements = ref<StockMovement[]>([]);
const movTotal = ref(0);
const movPage = ref(1);
const loadingMov = ref(false);
const productFilter = computed(() => str(route.query.product));
async function loadHistory(reset = true) {
  loadingMov.value = true;
  if (reset) movPage.value = 1;
  try {
    const r = await api.page<StockMovement>('/admin/inventory/movements', {
      type: (str(route.query.type) as MovementType) || undefined,
      productId: productFilter.value || undefined,
      page: movPage.value,
      limit: 50,
    });
    movements.value = reset ? r.data : [...movements.value, ...r.data];
    movTotal.value = r.meta.total;
  } finally {
    loadingMov.value = false;
  }
}

watch(
  () => [tab.value, route.query.q, route.query.out, route.query.type, route.query.product],
  () => {
    if (tab.value === 'low') loadLow();
    else if (tab.value === 'history') loadHistory();
    else nextTick(() => codeInput.value?.inputRef?.focus());
  },
  { immediate: true },
);

const setQuery = (patch: Record<string, string | undefined>) =>
  navigateTo({ query: { ...route.query, ...patch } }, { replace: true });
</script>

<template>
  <div class="px-5 py-7 sm:px-7">
    <h1 class="display text-[44px]">Stock</h1>

    <dl v-if="summary" class="mt-5 grid max-w-3xl grid-cols-2 gap-px bg-line sm:grid-cols-4">
      <div class="bg-white py-3 pr-4">
        <dt class="text-[13px] text-muted">Pieces in the shop</dt>
        <dd class="text-[28px] font-bold tabular-nums">
          {{ summary.units.toLocaleString('en-US') }}
        </dd>
      </div>
      <div class="bg-white px-4 py-3">
        <dt class="text-[13px] text-muted">Running low</dt>
        <dd class="text-[28px] font-bold tabular-nums">{{ summary.lowStock }}</dd>
      </div>
      <div class="bg-white px-4 py-3">
        <dt class="text-[13px] text-muted">Sold out</dt>
        <dd
          class="text-[28px] font-bold tabular-nums"
          :class="summary.outOfStock ? 'text-alert' : ''"
        >
          {{ summary.outOfStock }}
        </dd>
      </div>
      <div class="bg-white px-4 py-3">
        <dt class="text-[13px] text-muted">Value at shop prices</dt>
        <dd class="text-[28px] font-bold tabular-nums">{{ formatUSD(summary.retailValue) }}</dd>
      </div>
    </dl>

    <nav aria-label="Stock views" class="mt-7 flex gap-6 border-b border-line">
      <NuxtLink
        v-for="t in TABS"
        :key="t.value"
        :to="{ query: { tab: t.value } }"
        replace
        class="-mb-px border-b-2 pb-3 text-[15px]"
        :class="
          tab === t.value
            ? 'border-ink font-semibold'
            : 'border-transparent text-muted hover:text-ink'
        "
        :aria-current="tab === t.value ? 'page' : undefined"
        >{{ t.label }}</NuxtLink
      >
    </nav>

    <!-- Running low -->
    <section v-if="tab === 'low'" class="mt-5" aria-label="Running low">
      <div class="flex flex-wrap items-center gap-4">
        <form
          role="search"
          class="w-full sm:w-80"
          @submit.prevent="setQuery({ q: lowSearch.trim() || undefined })"
        >
          <UInput
            v-model="lowSearch"
            icon="i-lucide-search"
            placeholder="Product name or SKU"
            aria-label="Search"
            size="lg"
            class="w-full"
          />
        </form>
        <UCheckbox
          :model-value="onlyOut"
          label="Sold out only"
          @update:model-value="(v) => setQuery({ out: v ? '1' : undefined })"
        />
      </div>
      <p class="mt-4 text-sm text-muted">
        {{ lowTotal }} {{ lowTotal === 1 ? 'item is' : 'items are' }} at or below their low-stock
        level. Fewest first.
      </p>
      <div class="mt-2 overflow-x-auto">
        <table class="w-full min-w-[640px] border-collapse text-[14px]">
          <thead>
            <tr class="text-left text-[12px] text-muted">
              <th class="h-9 pr-3 font-medium">Product</th>
              <th class="h-9 pr-3 font-medium">Colour and size</th>
              <th class="h-9 pr-3 font-medium">SKU</th>
              <th class="h-9 pr-3 text-right font-medium">In stock</th>
              <th class="h-9 pr-3 text-right font-medium">Low at</th>
              <th class="h-9"><span class="sr-only">Change</span></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in low" :key="row.id" class="border-t border-[#ececec]">
              <td class="h-12 pr-3">
                <NuxtLink :to="`/admin/products/${row.product.id}`" class="hover:underline">{{
                  row.product.name
                }}</NuxtLink>
                <span v-if="!row.product.isActive" class="ml-2 text-[12px] text-muted">hidden</span>
              </td>
              <td class="pr-3">{{ row.color }}, {{ row.size }}</td>
              <td class="pr-3 text-muted">{{ row.sku }}</td>
              <td
                class="pr-3 text-right font-semibold tabular-nums"
                :class="row.outOfStock ? 'text-alert' : ''"
              >
                {{ row.outOfStock ? 'Sold out' : row.stockQuantity }}
              </td>
              <td class="pr-3 text-right tabular-nums text-muted">{{ row.lowStockThreshold }}</td>
              <td class="text-right">
                <UButton
                  label="Change"
                  variant="outline"
                  size="sm"
                  @click="
                    stockFor = {
                      id: row.id,
                      label: `${row.product.name}, ${row.color}, ${row.size}`,
                      sku: row.sku,
                      stockQuantity: row.stockQuantity,
                    }
                  "
                />
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!loadingLow && !low.length" class="py-8 text-muted">Nothing is running low.</p>
        <div v-if="low.length < lowTotal" class="mt-6 flex justify-center">
          <UButton
            label="Show more"
            variant="outline"
            :loading="loadingLow"
            @click="
              lowPage++;
              loadLow(false);
            "
          />
        </div>
      </div>
    </section>

    <!-- Receive goods -->
    <section v-else-if="tab === 'receive'" class="mt-5 max-w-3xl" aria-label="Receive goods">
      <p class="text-[15px]">Scan each item, or type its SKU, then check the numbers and save.</p>
      <form class="mt-4 flex gap-2" @submit.prevent="addByCode">
        <UInput
          ref="codeInput"
          v-model="code"
          icon="i-lucide-scan-barcode"
          placeholder="Barcode or SKU"
          aria-label="Barcode or SKU"
          size="xl"
          class="flex-1"
          autocomplete="off"
        />
        <UButton type="submit" label="Add" size="xl" variant="outline" :loading="finding" />
      </form>

      <ul v-if="lines.length" class="mt-5 border-t border-line">
        <li
          v-for="line in lines"
          :key="line.variantId"
          class="flex items-center gap-3 border-b border-line py-3"
        >
          <span class="min-w-0 flex-1">
            {{ line.label }}
            <span class="block text-sm text-muted"
              >{{ line.sku }}, {{ line.stock }} in stock now</span
            >
          </span>
          <NumberField
            v-model="line.quantity"
            :min="1"
            :aria-label="`How many ${line.label}`"
            class="w-32"
          />
          <UButton
            icon="i-lucide-x"
            variant="ghost"
            :aria-label="`Remove ${line.label}`"
            @click="lines = lines.filter((l) => l !== line)"
          />
        </li>
      </ul>

      <div v-if="lines.length" class="mt-5 flex flex-wrap items-end gap-3">
        <UFormField label="Supplier or invoice (optional)" name="note" class="min-w-60 flex-1">
          <UInput
            v-model="note"
            size="lg"
            class="w-full"
            maxlength="150"
            placeholder="e.g. INV-2026-0042"
          />
        </UFormField>
        <UButton
          :label="`Receive ${receiveCount} ${receiveCount === 1 ? 'item' : 'items'}`"
          size="lg"
          :disabled="!canReceive"
          :loading="receiving"
          @click="receive"
        />
      </div>
    </section>

    <!-- History -->
    <section v-else class="mt-5" aria-label="Stock history">
      <div class="flex flex-wrap items-center gap-3">
        <USelect
          v-model="typeModel"
          :items="TYPES"
          size="lg"
          class="w-44"
          aria-label="Type of change"
        />
        <p v-if="productFilter" class="text-sm">
          One product only.
          <button
            type="button"
            class="underline underline-offset-4"
            @click="setQuery({ product: undefined })"
          >
            Show all products
          </button>
        </p>
      </div>
      <AdminMovementList :movements="movements" class="mt-4" />
      <div v-if="movements.length < movTotal" class="mt-6 flex justify-center">
        <UButton
          label="Show more"
          variant="outline"
          :loading="loadingMov"
          @click="
            movPage++;
            loadHistory(false);
          "
        />
      </div>
    </section>

    <AdminStockDialog :variant="stockFor" @done="stockSaved" @close="stockFor = null" />
  </div>
</template>
