<script setup lang="ts">
import type {
  AdminOrder,
  AdminProduct,
  AdminProductListItem,
  Customer,
  ScanResult,
} from '~/types/api';

definePageMeta({ layout: 'admin', middleware: 'staff' });
useHead({ title: 'Counter sale' });

const api = useApi();
const toast = useToast();
const pos = usePosStore();

// ── Find items: scan a barcode/SKU, or search by name ───────
const query = ref('');
const input = ref<{ inputRef?: HTMLInputElement } | null>(null);
const results = ref<AdminProductListItem[]>([]);
const searching = ref(false);
const picking = ref<AdminProduct | null>(null);
const focusScan = () => nextTick(() => input.value?.inputRef?.focus());

let timer: ReturnType<typeof setTimeout> | undefined;
watch(query, (value) => {
  clearTimeout(timer);
  if (value.trim().length < 2) {
    results.value = [];
    return;
  }
  timer = setTimeout(() => search(value.trim()), 250);
});

async function search(text: string) {
  searching.value = true;
  try {
    results.value = (
      await api.page<AdminProductListItem>('/admin/products', {
        search: text,
        isActive: true,
        limit: 12,
      })
    ).data;
  } finally {
    searching.value = false;
  }
}

/** Enter: a scanner types the code and presses Enter. Try it as a barcode/SKU first. */
async function scan() {
  const code = query.value.trim();
  if (!code) return;
  try {
    const item = await api.get<ScanResult>('/admin/pos/scan', { code });
    if (!item.forSale) {
      toast.add({ title: `${item.productName} is not for sale`, color: 'warning' });
    } else {
      addLine({
        variantId: item.variantId,
        productName: item.productName,
        sku: item.sku,
        size: item.size,
        color: item.color,
        unitPrice: item.price,
        listPrice: item.listPrice,
        stock: item.stockQuantity,
      });
    }
    // Clear only if nothing new was typed or scanned meanwhile.
    if (query.value.trim() === code) {
      query.value = '';
      results.value = [];
    }
  } catch (e) {
    // Not a code: the typed words search by name (results show below).
    if (toApiError(e).status !== 404)
      toast.add({ title: 'Scan failed', description: toApiError(e).message, color: 'error' });
    else if (results.value.length === 1) await pick(results.value[0]!);
  }
}

async function pick(product: AdminProductListItem) {
  picking.value = await api.get<AdminProduct>(`/admin/products/${product.id}`);
}

const pickingColors = computed(() => [
  ...new Set(picking.value?.variants.filter((v) => v.isActive).map((v) => v.color) ?? []),
]);
const variantsOf = (color: string) =>
  (picking.value?.variants ?? [])
    .filter((v) => v.isActive && v.color === color)
    .sort((a, b) => compareSizes(a.size, b.size));

function addLine(line: Parameters<typeof pos.add>[0]) {
  const inSale = pos.lines.find((l) => l.variantId === line.variantId)?.quantity ?? 0;
  if (!pos.add(line)) {
    toast.add({
      title: line.stock < 1 ? 'Out of stock' : `Only ${line.stock} on the shelf`,
      description: `${line.productName}, ${line.color}, ${line.size}${inSale ? ` (${inSale} already in this sale)` : ''}`,
      color: 'warning',
    });
  }
  focusScan();
}

// ── Customer (optional) ─────────────────────────────────────
const phone = ref('');
const newName = ref('');
const lookingUp = ref(false);
const askName = ref(false);
async function lookup() {
  if (!phone.value.trim()) return;
  lookingUp.value = true;
  try {
    pos.customer = await api.get<Customer>('/admin/customers/lookup', {
      phone: phone.value.trim(),
    });
    pos.newCustomer = null;
    askName.value = false;
  } catch (e) {
    const err = toApiError(e);
    if (err.status === 404) askName.value = true;
    else toast.add({ title: 'Check the phone number', description: err.message, color: 'error' });
  } finally {
    lookingUp.value = false;
  }
}
function useNewCustomer() {
  if (!newName.value.trim()) return;
  pos.newCustomer = { name: newName.value.trim(), phone: phone.value.trim() };
  pos.customer = null;
  askName.value = false;
}
function clearCustomer() {
  pos.customer = null;
  pos.newCustomer = null;
  phone.value = '';
  newName.value = '';
  askName.value = false;
}

// ── Cash and change ─────────────────────────────────────────
const cash = ref<number | null>(null);
const quickCash = computed(() => {
  const t = pos.total;
  if (!t) return [];
  const options = new Set([
    Math.ceil(t * 100) / 100,
    Math.ceil(t / 5) * 5,
    Math.ceil(t / 10) * 10,
    Math.ceil(t / 20) * 20,
    Math.ceil(t / 50) * 50,
    100,
  ]);
  return [...options]
    .filter((v) => v >= t)
    .sort((a, b) => a - b)
    .slice(0, 5);
});
const change = computed(() =>
  cash.value !== null && cash.value >= pos.total ? cash.value - pos.total : null,
);
const canSell = computed(() => pos.lines.length > 0 && change.value !== null);

const selling = ref(false);
const done = ref<AdminOrder | null>(null);
async function sell() {
  if (!canSell.value) return;
  selling.value = true;
  try {
    done.value = await api.post<AdminOrder>(
      '/admin/pos/sales',
      {
        items: pos.lines.map((l) => ({ variantId: l.variantId, quantity: l.quantity })),
        ...(pos.customer ? { customerId: pos.customer.id } : {}),
        ...(pos.newCustomer
          ? {
              newCustomer: {
                name: pos.newCustomer.name,
                phone: pos.newCustomer.phone || undefined,
              },
            }
          : {}),
        payment: { method: 'CASH', cashReceived: cash.value!.toFixed(2) },
      },
      { headers: { 'Idempotency-Key': pos.saleKey } },
    );
  } catch (e) {
    const err = toApiError(e);
    if (err.code === 'INSUFFICIENT_STOCK' || err.code === 'ITEM_NOT_AVAILABLE')
      pos.saleKey = crypto.randomUUID();
    toast.add({ title: 'Sale not saved', description: err.message, color: 'error' });
  } finally {
    selling.value = false;
  }
}
function newSale() {
  pos.reset();
  done.value = null;
  cash.value = null;
  picking.value = null;
  query.value = '';
  results.value = [];
  clearCustomer();
  focusScan();
}
onMounted(focusScan);
</script>

<template>
  <div class="flex min-h-dvh flex-wrap">
    <!-- Left: find items -->
    <section class="min-w-0 flex-[999_1_480px] px-5 py-7 sm:px-7" aria-labelledby="pos-heading">
      <h1 id="pos-heading" class="display text-[44px]">Counter sale</h1>
      <form class="mt-5" role="search" @submit.prevent="scan">
        <UInput
          ref="input"
          v-model="query"
          icon="i-lucide-scan-barcode"
          size="xl"
          class="w-full"
          placeholder="Scan a barcode, or type a SKU or name"
          aria-label="Scan or search"
          autocomplete="off"
          :loading="searching"
        />
      </form>

      <!-- Choose colour and size of the picked product -->
      <div v-if="picking" class="mt-6 border border-line p-5">
        <div class="flex items-start justify-between gap-4">
          <div>
            <p class="text-lg font-semibold">{{ picking.name }}</p>
            <p class="text-sm text-muted">{{ picking.category.name }}</p>
          </div>
          <UButton
            icon="i-lucide-x"
            variant="ghost"
            aria-label="Close"
            @click="
              picking = null;
              focusScan();
            "
          />
        </div>
        <div v-for="color in pickingColors" :key="color" class="mt-4">
          <p class="flex items-center gap-2 text-sm">
            <span
              class="size-3.5 rounded-full"
              :class="swatchNeedsOutline(color) ? 'ring-1 ring-line' : ''"
              :style="{ background: swatch(color) }"
            />
            {{ color }}
          </p>
          <div class="mt-2 flex flex-wrap gap-1.5">
            <button
              v-for="v in variantsOf(color)"
              :key="v.id"
              type="button"
              :disabled="v.stockQuantity < 1"
              class="flex h-14 min-w-16 flex-col items-center justify-center border border-[#d9d9d9] px-3 hover:border-ink disabled:cursor-not-allowed disabled:border-line disabled:text-[#a3a3a3]"
              :aria-label="`${color} ${v.size}, ${v.stockQuantity} left, ${formatUSD(v.salePrice ?? v.price)}`"
              @click="
                addLine({
                  variantId: v.id,
                  productName: picking!.name,
                  sku: v.sku,
                  size: v.size,
                  color: v.color,
                  unitPrice: v.salePrice ?? v.price,
                  listPrice: v.salePrice ? v.price : null,
                  stock: v.stockQuantity,
                })
              "
            >
              <span class="font-semibold">{{ v.size }}</span>
              <span
                class="text-[11px]"
                :class="v.isLowStock && v.stockQuantity ? 'text-alert' : 'text-muted'"
                >{{ v.stockQuantity }} left</span
              >
            </button>
          </div>
        </div>
      </div>

      <ul
        v-else-if="results.length"
        class="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4"
      >
        <li v-for="product in results" :key="product.id">
          <button type="button" class="block w-full text-left" @click="pick(product)">
            <div class="aspect-[4/5] bg-photo">
              <img
                v-if="product.image?.url"
                :src="product.image.url"
                :alt="product.name"
                class="size-full object-cover"
              />
            </div>
            <p class="mt-1.5 text-[13px] leading-snug">{{ product.name }}</p>
            <p class="text-[13px] text-muted">
              {{ formatUSD(product.basePrice) }}, {{ product.totalStock }} in stock
            </p>
          </button>
        </li>
      </ul>
      <p v-else-if="query.trim().length >= 2 && !searching" class="mt-6 text-muted">
        Nothing found for “{{ query }}”.
      </p>
      <p v-else class="mt-6 max-w-md text-[15px] text-muted">
        Scan the item's barcode, or type a SKU or a few letters of its name. Pressing Enter with a
        scanner adds the item at once.
      </p>
    </section>

    <!-- Right: the sale -->
    <aside
      class="flex w-full flex-col border-t border-line bg-[#fafafa] px-5 py-7 sm:px-7 lg:min-h-dvh lg:w-[400px] lg:border-l lg:border-t-0"
      aria-label="This sale"
    >
      <template v-if="done">
        <p class="text-sm text-muted">{{ done.orderNo }}</p>
        <p class="display mt-2 text-[44px]">Sale saved</p>
        <p class="mt-6 text-sm">Give change</p>
        <p class="display text-[72px]">{{ formatUSD(done.payments[0]?.change ?? '0') }}</p>
        <div class="mt-8 flex flex-col gap-2.5">
          <UButton
            :to="`/admin/orders/${done.id}/receipt?print=1`"
            target="_blank"
            label="Print receipt"
            icon="i-lucide-printer"
            size="xl"
            block
            variant="outline"
          />
          <UButton label="New sale" size="xl" block @click="newSale" />
        </div>
      </template>

      <template v-else>
        <h2 class="text-[15px] font-semibold">
          This sale<template v-if="pos.itemCount"
            >, {{ pos.itemCount }} {{ pos.itemCount === 1 ? 'item' : 'items' }}</template
          >
        </h2>
        <ul v-if="pos.lines.length" class="mt-3 border-t border-line">
          <li v-for="line in pos.lines" :key="line.variantId" class="border-b border-line py-3">
            <div class="flex justify-between gap-3">
              <span class="min-w-0"
                >{{ line.productName }}<br /><span class="text-sm text-muted"
                  >{{ line.color }}, {{ line.size }}</span
                ></span
              >
              <span class="shrink-0 text-right">
                {{ formatUSD(Number(line.unitPrice) * line.quantity) }}
                <s v-if="line.listPrice" class="block text-[13px] text-muted">{{
                  formatUSD(Number(line.listPrice) * line.quantity)
                }}</s>
              </span>
            </div>
            <div class="mt-2 flex items-center justify-between">
              <div
                class="flex items-center border border-[#d9d9d9] bg-white"
                role="group"
                :aria-label="`Quantity of ${line.productName}`"
              >
                <button
                  type="button"
                  class="grid size-9 place-items-center"
                  aria-label="One less"
                  @click="pos.setQuantity(line.variantId, line.quantity - 1)"
                >
                  <UIcon name="i-lucide-minus" class="size-4" />
                </button>
                <span class="w-7 text-center tabular-nums">{{ line.quantity }}</span>
                <button
                  type="button"
                  class="grid size-9 place-items-center disabled:text-[#c4c4c4]"
                  :disabled="line.quantity >= line.stock"
                  aria-label="One more"
                  @click="pos.setQuantity(line.variantId, line.quantity + 1)"
                >
                  <UIcon name="i-lucide-plus" class="size-4" />
                </button>
              </div>
              <button
                type="button"
                class="text-sm underline underline-offset-4"
                @click="pos.setQuantity(line.variantId, 0)"
              >
                Remove
              </button>
            </div>
          </li>
        </ul>
        <p v-else class="mt-3 text-sm text-muted">Nothing yet. Scan or search on the left.</p>

        <!-- Customer -->
        <div class="mt-6">
          <p class="text-[13px] font-semibold">Customer (optional)</p>
          <div
            v-if="pos.customer || pos.newCustomer"
            class="mt-2 flex items-center justify-between bg-white p-3 text-sm"
          >
            <span>
              {{ pos.customer?.name ?? pos.newCustomer?.name }}
              <span class="text-muted"
                ><br />{{
                  pos.customer ? `${pos.customer.orderCount} orders before` : 'New customer'
                }}</span
              >
            </span>
            <button type="button" class="underline underline-offset-4" @click="clearCustomer">
              Change
            </button>
          </div>
          <form v-else class="mt-2 flex gap-2" @submit.prevent="lookup">
            <UInput
              v-model="phone"
              type="tel"
              inputmode="tel"
              placeholder="Phone, e.g. 012 345 678"
              aria-label="Customer phone"
              class="flex-1"
            />
            <UButton type="submit" label="Find" variant="outline" :loading="lookingUp" />
          </form>
          <form v-if="askName" class="mt-2 flex gap-2" @submit.prevent="useNewCustomer">
            <UInput
              v-model="newName"
              placeholder="New customer's name"
              aria-label="New customer's name"
              class="flex-1"
            />
            <UButton type="submit" label="Add" />
          </form>
        </div>

        <div class="mt-auto pt-8">
          <p class="flex items-baseline justify-between">
            <span class="text-[15px] font-semibold">Total</span>
            <span class="display text-[56px]">{{ formatUSD(pos.total) }}</span>
          </p>
          <UFormField label="Cash received" class="mt-3" name="cash">
            <NumberField
              money
              v-model="cash"
              :min="0"
              size="xl"
              class="w-full"
              :disabled="!pos.lines.length"
            />
          </UFormField>
          <div v-if="quickCash.length" class="mt-2 flex flex-wrap gap-1.5">
            <UButton
              v-for="amount in quickCash"
              :key="amount"
              :label="formatUSD(amount)"
              variant="outline"
              size="sm"
              @click="cash = amount"
            />
          </div>
          <p class="mt-4 flex items-baseline justify-between" aria-live="polite">
            <span class="text-[15px]">Change</span>
            <span class="text-[28px] font-bold tabular-nums">{{
              change === null ? '—' : formatUSD(change)
            }}</span>
          </p>
          <UButton
            label="Complete sale"
            size="xl"
            block
            class="mt-4"
            :disabled="!canSell"
            :loading="selling"
            @click="sell"
          />
          <button
            v-if="pos.lines.length"
            type="button"
            class="mt-3 w-full text-center text-sm underline underline-offset-4"
            @click="newSale"
          >
            Clear sale
          </button>
        </div>
      </template>
    </aside>
  </div>
</template>
