<script setup lang="ts">
import type { AdjustReason } from '~/types/api';

/**
 * Change the stock of one size/colour: goods received, or a correction
 * (a count, damage, loss…). Every change is kept in the stock history.
 */
const props = defineProps<{
  variant: { id: string; label: string; sku: string; stockQuantity: number } | null;
}>();
const emit = defineEmits<{ done: [variantId: string, stockAfter: number]; close: [] }>();

const api = useApi();
const toast = useToast();

const mode = ref<'in' | 'count' | 'remove'>('in');
const quantity = ref<number | null>(null);
const reason = ref<AdjustReason>('DAMAGED');
const note = ref('');
const saving = ref(false);
const error = ref<string | null>(null);

watch(
  () => props.variant?.id,
  () => {
    mode.value = 'in';
    quantity.value = null;
    note.value = '';
    error.value = null;
  },
);
watch(mode, (m) => {
  quantity.value = m === 'count' ? (props.variant?.stockQuantity ?? 0) : null;
  reason.value = m === 'count' ? 'COUNT' : 'DAMAGED';
  error.value = null;
});

const open = computed({
  get: () => !!props.variant,
  set: (v) => {
    if (!v) emit('close');
  },
});

const after = computed(() => {
  const now = props.variant?.stockQuantity ?? 0;
  const q = quantity.value ?? 0;
  return mode.value === 'in' ? now + q : mode.value === 'remove' ? now - q : q;
});
const valid = computed(() => {
  if (quantity.value === null || !Number.isInteger(quantity.value)) return false;
  if (mode.value === 'count')
    return quantity.value >= 0 && quantity.value !== props.variant?.stockQuantity;
  if (mode.value === 'remove' && reason.value === 'OTHER' && !note.value.trim()) return false;
  return quantity.value > 0 && after.value >= 0;
});

const MODES = [
  { label: 'Received', value: 'in' },
  { label: 'Remove', value: 'remove' },
  { label: 'Count', value: 'count' },
];
const REMOVE_REASONS = ADJUST_REASONS.filter((r) =>
  ['DAMAGED', 'LOST', 'RETURNED_TO_SUPPLIER', 'OTHER'].includes(r.value),
);

async function save() {
  if (!props.variant || !valid.value) return;
  saving.value = true;
  error.value = null;
  try {
    const id = props.variant.id;
    const text = note.value.trim() || undefined;
    let stockAfter: number;
    if (mode.value === 'in') {
      const [row] = await api.post<{ stockAfter: number }[]>('/admin/inventory/stock-in', {
        items: [{ variantId: id, quantity: quantity.value }],
        note: text,
      });
      stockAfter = row!.stockAfter;
    } else {
      const body =
        mode.value === 'count'
          ? { mode: 'set', variantId: id, quantity: quantity.value, reason: 'COUNT', note: text }
          : {
              mode: 'delta',
              variantId: id,
              quantity: -quantity.value!,
              reason: reason.value,
              note: text,
            };
      stockAfter = (await api.post<{ stockAfter: number }>('/admin/inventory/adjust', body))
        .stockAfter;
    }
    toast.add({ title: `${props.variant.label}: ${stockAfter} in stock`, color: 'success' });
    emit('done', id, stockAfter);
  } catch (e) {
    const err = toApiError(e);
    error.value =
      err.code === 'INSUFFICIENT_STOCK'
        ? 'There are not that many in stock. Use Count to set the real number.'
        : err.message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <UModal
    v-model:open="open"
    :title="variant?.label ?? 'Stock'"
    :description="variant ? `${variant.sku}, ${variant.stockQuantity} in stock now` : ''"
  >
    <template #body>
      <form v-if="variant" class="flex flex-col gap-4" @submit.prevent="save">
        <div
          class="grid grid-cols-3 border border-[#d9d9d9]"
          role="radiogroup"
          aria-label="What happened"
        >
          <button
            v-for="m in MODES"
            :key="m.value"
            type="button"
            role="radio"
            :aria-checked="mode === m.value"
            class="h-10 text-[15px]"
            :class="mode === m.value ? 'bg-ink font-semibold text-white' : 'hover:bg-[#f4f4f4]'"
            @click="mode = m.value as typeof mode"
          >
            {{ m.label }}
          </button>
        </div>

        <UFormField
          :label="
            mode === 'in'
              ? 'How many arrived'
              : mode === 'remove'
                ? 'How many to remove'
                : 'How many are on the shelf'
          "
          name="quantity"
        >
          <NumberField v-model="quantity" :min="0" size="xl" class="w-full" autofocus />
        </UFormField>

        <UFormField v-if="mode === 'remove'" label="Why" name="reason">
          <USelect v-model="reason" :items="REMOVE_REASONS" size="lg" class="w-full" />
        </UFormField>

        <UFormField
          :label="
            mode === 'in'
              ? 'Supplier or invoice (optional)'
              : reason === 'OTHER' && mode === 'remove'
                ? 'What happened'
                : 'Note (optional)'
          "
          name="note"
        >
          <UInput v-model="note" size="lg" class="w-full" maxlength="150" />
        </UFormField>

        <p class="text-[15px]" aria-live="polite">
          After this:
          <strong class="tabular-nums">{{
            quantity === null ? variant.stockQuantity : after
          }}</strong>
          in stock
        </p>
        <p v-if="error" class="text-sm text-alert">{{ error }}</p>

        <div class="flex justify-end gap-2">
          <UButton label="Cancel" variant="ghost" @click="emit('close')" />
          <UButton type="submit" label="Save" :disabled="!valid" :loading="saving" />
        </div>
      </form>
    </template>
  </UModal>
</template>
