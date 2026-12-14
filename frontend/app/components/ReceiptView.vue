<script setup lang="ts">
import type { Receipt } from '~/types/api';

/** A receipt as printed on an 80 mm receipt printer (or saved as PDF). */
defineProps<{ receipt: Receipt & { cashier?: string | null } }>();
</script>

<template>
  <article aria-label="Receipt" class="text-[14px]">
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
      <div v-if="receipt.cashier" class="flex justify-between">
        <dt>Cashier</dt>
        <dd>{{ receipt.cashier }}</dd>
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
              >{{ item.variant }}, {{ item.quantity }} × {{ formatUSD(item.unitPrice)
              }}<template v-if="item.listPrice">
                (was {{ formatUSD(item.listPrice) }})</template
              ></span
            >
          </td>
          <td class="py-1 text-right">{{ formatUSD(item.lineTotal) }}</td>
        </tr>
      </tbody>
    </table>
    <dl class="mt-3 space-y-0.5 border-t border-dashed border-[#999] pt-3 text-[13px]">
      <div v-if="Number(receipt.savings) > 0" class="flex justify-between">
        <dt>You saved</dt>
        <dd>{{ formatUSD(receipt.savings) }}</dd>
      </div>
      <div class="flex justify-between text-base font-bold">
        <dt>Total</dt>
        <dd>{{ formatUSD(receipt.total) }}</dd>
      </div>
      <template v-if="receipt.payment">
        <div class="flex justify-between">
          <dt>Paid with</dt>
          <dd>{{ receipt.payment.label }}</dd>
        </div>
        <div v-if="receipt.payment.cashReceived" class="flex justify-between">
          <dt>Cash received</dt>
          <dd>{{ formatUSD(receipt.payment.cashReceived) }}</dd>
        </div>
        <div v-if="receipt.payment.change" class="flex justify-between">
          <dt>Change</dt>
          <dd>{{ formatUSD(receipt.payment.change) }}</dd>
        </div>
      </template>
      <div v-if="receipt.pickupCode" class="flex justify-between">
        <dt>Pickup code</dt>
        <dd>{{ receipt.pickupCode }}</dd>
      </div>
    </dl>
    <p class="mt-6 text-center text-[13px]">{{ receipt.footer }}</p>
  </article>
</template>
