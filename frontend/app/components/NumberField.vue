<script setup lang="ts">
/**
 * A number box that updates while typing (Nuxt UI's UInputNumber only updates when the
 * field loses focus, so a "Save" button next to it stayed disabled). Empty → null.
 * `money` shows a $ and allows cents.
 */
const props = defineProps<{ min?: number; money?: boolean }>();
const model = defineModel<number | null>({ default: null });

const text = ref(model.value === null ? '' : String(model.value));
watch(model, (value) => {
  if (value !== parse(text.value)) text.value = value === null ? '' : String(value);
});

function parse(raw: string): number | null {
  const cleaned = raw.replace(/[$,\s]/g, '');
  if (cleaned === '') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}
function onInput(value: string | number) {
  text.value = String(value);
  model.value = parse(text.value);
}
function onBlur() {
  if (model.value !== null && props.min !== undefined && model.value < props.min)
    model.value = props.min;
  if (model.value !== null && props.money) text.value = model.value.toFixed(2);
}
</script>

<template>
  <UInput
    :model-value="text"
    :inputmode="money ? 'decimal' : 'numeric'"
    autocomplete="off"
    :icon="money ? 'i-lucide-dollar-sign' : undefined"
    @update:model-value="onInput"
    @blur="onBlur"
  />
</template>
