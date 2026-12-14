<script setup lang="ts">
import type { AdminProduct } from '~/types/api';

/**
 * Put a product on sale: percent off every size and colour, with an optional start and end
 * (shop time, Phnom Penh). It starts and ends by itself. Also "Show on the home page".
 */
const props = defineProps<{ product: AdminProduct }>();
const emit = defineEmits<{ changed: [AdminProduct] }>();

const api = useApi();
const toast = useToast();

/** ISO → "2026-12-20T09:00" in Phnom Penh time, for <input type="datetime-local">. */
const toLocal = (iso: string | null) =>
  iso ? new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 16) : '';
/** "2026-12-20T09:00" (Phnom Penh) → ISO with offset. */
const toIso = (local: string) => (local ? `${local}:00+07:00` : null);

const percent = ref<number | null>(props.product.discount?.percent ?? null);
const startsAt = ref(toLocal(props.product.discount?.startsAt ?? null));
const endsAt = ref(toLocal(props.product.discount?.endsAt ?? null));
watch(
  () => props.product.discount,
  (d) => {
    percent.value = d?.percent ?? null;
    startsAt.value = toLocal(d?.startsAt ?? null);
    endsAt.value = toLocal(d?.endsAt ?? null);
  },
);

const status = computed(() => {
  const d = props.product.discount;
  if (!d) return { text: 'Not on sale. Shoppers pay the normal price.', tone: 'muted' as const };
  const when = (iso: string) => formatShopTime(iso);
  if (d.active)
    return {
      text: `On sale now: ${d.percent}% off${d.endsAt ? `, ends ${when(d.endsAt)}` : ', until you end it'}.`,
      tone: 'on' as const,
    };
  if (d.startsAt && new Date(d.startsAt) > new Date())
    return { text: `${d.percent}% off starts ${when(d.startsAt)}.`, tone: 'muted' as const };
  return {
    text: `The ${d.percent}% sale has ended. Prices are back to normal.`,
    tone: 'muted' as const,
  };
});

/** What a $X item will cost: same rounding as the server (half up, at least $0.01). */
const preview = computed(() => {
  const p = percent.value;
  if (!p || p < 1 || p > 90) return null;
  const list = Number(props.product.basePrice);
  const sale = Math.max(0.01, Math.round(((list * (100 - p)) / 100) * 100 + 1e-9) / 100);
  return { list, sale };
});

const problem = computed(() => {
  if (percent.value === null) return 'Type how many percent off.';
  if (!Number.isInteger(percent.value) || percent.value < 1 || percent.value > 90)
    return 'Use a whole number from 1 to 90.';
  if (startsAt.value && endsAt.value && endsAt.value <= startsAt.value)
    return 'The end must be after the start.';
  if (endsAt.value && new Date(toIso(endsAt.value)!) <= new Date())
    return 'The end is already in the past.';
  return null;
});

const saving = ref<'set' | 'end' | 'featured' | null>(null);
async function save() {
  if (problem.value) return;
  saving.value = 'set';
  try {
    const updated = await api.put<AdminProduct>(`/admin/products/${props.product.id}/sale`, {
      percent: percent.value,
      startsAt: toIso(startsAt.value),
      endsAt: toIso(endsAt.value),
    });
    toast.add({
      title: updated.discount?.active ? `${percent.value}% off is on` : 'Sale saved',
      color: 'success',
    });
    emit('changed', updated);
  } catch (e) {
    toast.add({ title: 'Not saved', description: toApiError(e).message, color: 'error' });
  } finally {
    saving.value = null;
  }
}
async function end() {
  saving.value = 'end';
  try {
    const updated = await api.request<{ data: AdminProduct }>(
      'DELETE',
      `/admin/products/${props.product.id}/sale`,
    );
    toast.add({ title: 'Sale ended. Normal prices are back.', color: 'success' });
    emit('changed', updated.data);
  } catch (e) {
    toast.add({ title: 'Not ended', description: toApiError(e).message, color: 'error' });
  } finally {
    saving.value = null;
  }
}
async function toggleFeatured(value: boolean | 'indeterminate') {
  saving.value = 'featured';
  try {
    const updated = await api.patch<AdminProduct>(`/admin/products/${props.product.id}`, {
      isFeatured: value === true,
    });
    toast.add({
      title: value === true ? 'Shown on the home page' : 'Removed from the home page',
      color: 'success',
    });
    emit('changed', updated);
  } catch (e) {
    toast.add({ title: 'Not saved', description: toApiError(e).message, color: 'error' });
  } finally {
    saving.value = null;
  }
}
</script>

<template>
  <div class="grid gap-10 lg:grid-cols-[minmax(0,1fr)_260px]">
    <div>
      <p
        class="text-[15px]"
        :class="status.tone === 'on' ? 'font-semibold text-alert' : 'text-muted'"
      >
        {{ status.text }}
      </p>
      <form class="mt-4 flex flex-wrap items-end gap-3" novalidate @submit.prevent="save">
        <UFormField label="Percent off" name="percent">
          <div class="flex items-center gap-2">
            <NumberField v-model="percent" :min="1" placeholder="20" size="lg" class="w-24" />
            <span class="text-[15px]">%</span>
          </div>
        </UFormField>
        <UFormField label="Starts (optional)" name="startsAt" hint="Phnom Penh time">
          <UInput v-model="startsAt" type="datetime-local" size="lg" />
        </UFormField>
        <UFormField label="Ends (optional)" name="endsAt">
          <UInput v-model="endsAt" type="datetime-local" size="lg" />
        </UFormField>
      </form>
      <p v-if="preview && !problem" class="mt-3 text-[15px]">
        {{ formatUSD(preview.list) }} becomes <strong>{{ formatUSD(preview.sale) }}</strong>. Sizes
        with their own price get {{ percent }}% off too.
      </p>
      <p v-else-if="problem && percent !== null" class="mt-3 text-sm text-alert">{{ problem }}</p>
      <div class="mt-4 flex flex-wrap gap-2">
        <UButton
          :label="product.discount ? 'Save sale' : 'Start sale'"
          :disabled="!!problem"
          :loading="saving === 'set'"
          @click="save"
        />
        <UButton
          v-if="product.discount"
          label="End sale now"
          variant="outline"
          :loading="saving === 'end'"
          @click="end"
        />
      </div>
    </div>

    <div class="border-line lg:border-l lg:pl-8">
      <h3 class="text-[15px] font-semibold">Home page</h3>
      <UCheckbox
        class="mt-3"
        :model-value="product.isFeatured"
        :disabled="saving === 'featured'"
        label="Show large at the top"
        description="The most recently chosen product with a photo is shown."
        @update:model-value="toggleFeatured"
      />
    </div>
  </div>
</template>
