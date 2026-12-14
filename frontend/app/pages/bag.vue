<script setup lang="ts">
const bag = useBagStore();
const auth = useAuthStore();
const toast = useToast();
useHead({ title: 'Your bag' });

interface Row {
  variantId: string;
  name: string;
  slug: string;
  size: string;
  color: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: string;
  listPrice: string | null;
  lineTotal: string;
  /** null: not known yet (guest bag) */
  available: number | null;
  status: 'OK' | 'NOT_ENOUGH_STOCK' | 'UNAVAILABLE';
}

/** One shape for the guest bag (this browser) and the account bag (server). */
const rows = computed<Row[]>(() =>
  bag.signedIn
    ? (bag.cart?.items ?? []).map((l) => ({
        variantId: l.variantId,
        name: l.productName,
        slug: l.slug,
        size: l.size,
        color: l.color,
        imageUrl: l.image?.url ?? null,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        listPrice: l.listPrice,
        lineTotal: l.lineTotal,
        available: l.available,
        status: l.status,
      }))
    : bag.guest.map((l) => ({
        variantId: l.variantId,
        name: l.productName,
        slug: l.slug,
        size: l.size,
        color: l.color,
        imageUrl: l.imageUrl,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        listPrice: l.listPrice ?? null,
        lineTotal: (Number(l.unitPrice) * l.quantity).toFixed(2),
        available: null,
        status: 'OK',
      })),
);
const subtotal = computed(() =>
  bag.signedIn
    ? (bag.cart?.subtotal ?? '0.00')
    : rows.value.reduce((s, r) => s + Number(r.lineTotal), 0).toFixed(2),
);
const problems = computed(() => rows.value.some((r) => r.status !== 'OK'));
/** Saved by sale prices on the lines that can be bought. */
const savings = computed(() =>
  rows.value
    .filter((r) => r.status === 'OK' && r.listPrice)
    .reduce((s, r) => s + (Number(r.listPrice) - Number(r.unitPrice)) * r.quantity, 0),
);

const busy = ref<string | null>(null);
async function change(row: Row, quantity: number) {
  busy.value = row.variantId;
  try {
    await bag.setQuantity({ variantId: row.variantId }, quantity);
  } catch (error) {
    toast.add({ title: 'Not changed', description: toApiError(error).message, color: 'error' });
  } finally {
    busy.value = null;
  }
}
const maxFor = (row: Row) => Math.min(20, row.available ?? 20);

onMounted(async () => {
  await auth.ready();
  if (bag.signedIn) await bag.loadCart().catch(() => undefined);
});
</script>

<template>
  <div class="mx-auto max-w-5xl px-4 pt-4 sm:px-6">
    <BackLink class="-ml-0.5" fallback="/" />
    <h1 class="display text-[64px] sm:text-[88px]">Bag</h1>

    <div v-if="!bag.loaded" class="py-16 text-muted" role="status">Loading your bag…</div>

    <div v-else-if="rows.length === 0" class="py-12">
      <p class="text-[15px]">Your bag is empty.</p>
      <UButton to="/" label="Start shopping" size="lg" class="mt-5" />
    </div>

    <div v-else class="mt-6 lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start lg:gap-10">
      <ul class="border-t border-line">
        <li v-for="row in rows" :key="row.variantId" class="flex gap-4 border-b border-line py-4">
          <NuxtLink
            :to="`/products/${row.slug}?color=${encodeURIComponent(row.color)}`"
            class="w-24 shrink-0 sm:w-28"
          >
            <div class="aspect-[4/5] bg-photo">
              <img
                v-if="row.imageUrl"
                :src="row.imageUrl"
                :alt="row.name"
                class="size-full object-cover"
              />
            </div>
          </NuxtLink>
          <div class="flex min-w-0 flex-1 flex-col">
            <div class="flex justify-between gap-3">
              <NuxtLink :to="`/products/${row.slug}`" class="font-medium hover:underline">{{
                row.name
              }}</NuxtLink>
              <span class="shrink-0 text-right font-medium">
                <span :class="row.listPrice ? 'text-alert' : ''">{{
                  formatUSD(row.lineTotal)
                }}</span>
                <s v-if="row.listPrice" class="block text-sm font-normal text-muted">{{
                  formatUSD(Number(row.listPrice) * row.quantity)
                }}</s>
              </span>
            </div>
            <p class="mt-0.5 text-sm text-muted">{{ row.color }}, {{ row.size }}</p>
            <p v-if="row.quantity > 1" class="text-sm text-muted">
              {{ formatUSD(row.unitPrice) }} each
            </p>

            <p v-if="row.status === 'UNAVAILABLE'" class="mt-2 text-sm text-alert">
              No longer available. Remove it to continue.
            </p>
            <p v-else-if="row.status === 'NOT_ENOUGH_STOCK'" class="mt-2 text-sm text-alert">
              Only {{ row.available }} left. Lower the quantity to continue.
            </p>

            <div class="mt-auto flex items-center justify-between pt-3">
              <div
                class="flex items-center border border-[#d9d9d9]"
                role="group"
                :aria-label="`Quantity of ${row.name}`"
              >
                <button
                  type="button"
                  class="grid size-10 place-items-center disabled:text-[#c4c4c4]"
                  :disabled="busy === row.variantId || row.quantity <= 1"
                  aria-label="One less"
                  @click="change(row, row.quantity - 1)"
                >
                  <UIcon name="i-lucide-minus" class="size-4" />
                </button>
                <span class="w-8 text-center tabular-nums" aria-live="polite">{{
                  row.quantity
                }}</span>
                <button
                  type="button"
                  class="grid size-10 place-items-center disabled:text-[#c4c4c4]"
                  :disabled="
                    busy === row.variantId ||
                    row.quantity >= maxFor(row) ||
                    row.status === 'UNAVAILABLE'
                  "
                  aria-label="One more"
                  @click="change(row, row.quantity + 1)"
                >
                  <UIcon name="i-lucide-plus" class="size-4" />
                </button>
              </div>
              <button
                type="button"
                class="text-sm underline underline-offset-4"
                :disabled="busy === row.variantId"
                @click="change(row, 0)"
              >
                Remove
              </button>
            </div>
          </div>
        </li>
      </ul>

      <aside class="mt-8 lg:sticky lg:top-20 lg:mt-0" aria-label="Summary">
        <dl class="space-y-2 text-[15px]">
          <div class="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{{ formatUSD(subtotal) }}</dd>
          </div>
          <div v-if="savings > 0" class="flex justify-between font-semibold text-alert">
            <dt>You save</dt>
            <dd>{{ formatUSD(savings) }}</dd>
          </div>
          <div class="flex justify-between text-muted">
            <dt>Pickup at the shop</dt>
            <dd>Free</dd>
          </div>
          <div class="flex justify-between border-t border-line pt-3 text-lg font-semibold">
            <dt>Total</dt>
            <dd>{{ formatUSD(subtotal) }}</dd>
          </div>
        </dl>
        <UButton
          v-if="bag.signedIn"
          to="/checkout"
          label="Check out"
          size="xl"
          block
          class="mt-5"
          :disabled="problems || !bag.cart?.canCheckout"
        />
        <UButton
          v-else
          to="/login?returnTo=/checkout"
          label="Sign in to check out"
          size="xl"
          block
          class="mt-5"
        />
        <p class="mt-3 text-sm text-muted">
          You pay with Bakong on the next page. Your items are held for 15 minutes while you pay.
        </p>
      </aside>
    </div>
  </div>
</template>
