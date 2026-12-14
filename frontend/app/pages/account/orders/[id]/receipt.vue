<script setup lang="ts">
import type { Receipt } from '~/types/api';

definePageMeta({ middleware: 'auth', layout: false });
const route = useRoute();
const api = useApi();
const receipt = ref<Receipt | null>(null);
const error = ref<string | null>(null);
onMounted(async () => {
  try {
    receipt.value = await api.get<Receipt>(`/me/orders/${route.params.id}/receipt`);
  } catch (e) {
    error.value = toApiError(e).message;
  }
});
useHead({ title: () => (receipt.value ? `Receipt ${receipt.value.orderNo}` : 'Receipt') });
const printReceipt = () => window.print();
</script>

<template>
  <div class="mx-auto max-w-[380px] px-5 py-8 print:max-w-none print:p-0">
    <div class="mb-6 flex gap-2 print:hidden">
      <UButton
        :to="`/account/orders/${route.params.id}`"
        label="Back"
        variant="ghost"
        icon="i-lucide-arrow-left"
      />
      <UButton
        v-if="receipt"
        label="Print or save as PDF"
        icon="i-lucide-printer"
        @click="printReceipt"
      />
    </div>
    <p v-if="error" class="text-alert">{{ error }}</p>
    <ReceiptView v-else-if="receipt" :receipt="receipt" />
  </div>
</template>
