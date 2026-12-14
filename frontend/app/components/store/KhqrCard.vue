<script setup lang="ts">
import QRCode from 'qrcode';

/** The KHQR card shoppers know from their bank apps: red band, shop, amount, the code. */
const props = defineProps<{ qr: string; merchantName: string; amount: string }>();

const svg = ref('');
watchEffect(async () => {
  svg.value = await QRCode.toString(props.qr, {
    type: 'svg',
    margin: 0,
    errorCorrectionLevel: 'M',
    color: { dark: '#000000', light: '#ffffff' },
  });
});

/** On a phone you cannot scan your own screen: save the code and open it in the bank app. */
async function save() {
  const url = await QRCode.toDataURL(props.qr, {
    margin: 2,
    width: 800,
    errorCorrectionLevel: 'M',
  });
  const a = document.createElement('a');
  a.href = url;
  a.download = `khqr-${props.amount}.png`;
  a.click();
}
defineExpose({ save });
</script>

<template>
  <figure class="mx-auto w-full max-w-[340px] border border-line bg-white">
    <div
      class="flex h-10 items-center justify-center bg-[#cc1f2a] text-[15px] font-extrabold tracking-wide text-white"
    >
      KHQR
    </div>
    <div class="px-5 pb-5 pt-4">
      <p class="text-[13px] text-muted">{{ merchantName }}</p>
      <p class="mt-0.5 text-[22px] font-bold">{{ Number(amount).toFixed(2) }} USD</p>
      <div class="mt-3 border-t border-dashed border-[#cfcfcf] pt-4">
        <!-- eslint-disable-next-line vue/no-v-html -- SVG made by the qrcode library from our own data -->
        <div
          class="mx-auto aspect-square w-full max-w-[240px] [&>svg]:size-full"
          role="img"
          aria-label="Payment QR code"
          v-html="svg"
        />
      </div>
    </div>
    <figcaption class="sr-only">
      Scan with a Cambodian bank app to pay {{ amount }} US dollars to {{ merchantName }}
    </figcaption>
  </figure>
</template>
