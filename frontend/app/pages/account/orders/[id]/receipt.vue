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
  <div class="mx-auto max-w-[380px] px-5 py-8 font-sans text-[14px] print:max-w-none print:p-0">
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
    <article v-else-if="receipt" aria-label="Receipt">
      <header class="text-center">
        <p class="wordmark text-2xl">{{ receipt.shop.name }}</p>
        <p v-if="receipt.shop.address" class="mt-1 text-[13px]">{{ receipt.shop.address }}</p>
        <p v-if="receipt.shop.phone" class="text-[13px]">{{ receipt.shop.phone }}</p>
      </header>
      <dl class="mt-5 space-y-0.5 border-y border-dashed border-[#999] py-3 text-[13px]">
        <div class="flex justify-between">
          <dt>Receipt</dt>
          <dd>{{ receipt.orderNo }}</dd>
        </div>
        <div class="flex justify-between">
          <dt>Date</dt>
          <dd>{{ receipt.paidAtLocal }}</dd>
        </div>
        <div v-if="receipt.customer" class="flex justify-between">
          <dt>Customer</dt>
          <dd>{{ receipt.customer.name }}</dd>
        </div>
      </dl>
      <table class="mt-3 w-full text-[13px]">
        <tbody>
          <tr v-for="item in receipt.items" :key="item.sku" class="align-top">
            <td class="py-1 pr-2">
              {{ item.name }}<br /><span class="text-[#555]"
                >{{ item.variant }}, {{ item.quantity }} × {{ formatUSD(item.unitPrice) }}</span
              >
            </td>
            <td class="py-1 text-right">{{ formatUSD(item.lineTotal) }}</td>
          </tr>
        </tbody>
      </table>
      <dl class="mt-3 border-t border-dashed border-[#999] pt-3">
        <div class="flex justify-between text-base font-bold">
          <dt>Total</dt>
          <dd>{{ formatUSD(receipt.total) }}</dd>
        </div>
        <div v-if="receipt.payment" class="flex justify-between text-[13px]">
          <dt>Paid with</dt>
          <dd>{{ receipt.payment.label }}</dd>
        </div>
        <div v-if="receipt.pickupCode" class="flex justify-between text-[13px]">
          <dt>Pickup code</dt>
          <dd>{{ receipt.pickupCode }}</dd>
        </div>
      </dl>
      <p class="mt-6 text-center text-[13px]">{{ receipt.footer }}</p>
    </article>
  </div>
</template>
