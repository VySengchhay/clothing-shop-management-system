<script setup lang="ts">
import type { SalesReport } from '~/types/api';

/**
 * Sales per day, stacked: counter (blue) under online (orange).
 * Hover or focus a day for its numbers; "Show as table" gives the same data as text.
 * Colours: the first two slots of the validated categorical palette (dataviz skill).
 */
const props = defineProps<{ days: SalesReport['days'] }>();

const HEIGHT = 260;
const PAD = { top: 12, right: 8, bottom: 28, left: 52 };
const box = ref<HTMLElement | null>(null);
const width = ref(720);
let observer: ResizeObserver | undefined;
onMounted(() => {
  observer = new ResizeObserver(
    ([entry]) => (width.value = Math.max(320, entry!.contentRect.width)),
  );
  if (box.value) observer.observe(box.value);
});
onBeforeUnmount(() => observer?.disconnect());

const rows = computed(() =>
  props.days.map((d) => ({
    day: d.day,
    orders: d.orders,
    pos: Number(d.byChannel?.POS ?? 0),
    online: Number(d.byChannel?.ONLINE ?? 0),
    total: Number(d.revenue),
  })),
);

/** A round step (1, 2, 2.5 or 5 × 10ⁿ) giving about 4–5 gridlines, and the top just above the biggest day. */
const scale = computed(() => {
  const max = Math.max(...rows.value.map((r) => r.total), 0);
  if (max <= 0) return { step: 1, top: 4 };
  const raw = max / 5;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw)!;
  return { step, top: Math.ceil(max / step) * step };
});
const yMax = computed(() => scale.value.top);
const ticks = computed(() =>
  Array.from(
    { length: Math.round(scale.value.top / scale.value.step) + 1 },
    (_, i) => i * scale.value.step,
  ),
);

const plotW = computed(() => width.value - PAD.left - PAD.right);
const plotH = HEIGHT - PAD.top - PAD.bottom;
const col = computed(() => plotW.value / Math.max(rows.value.length, 1));
const barW = computed(() => Math.max(3, Math.min(28, col.value * 0.62)));
const y = (v: number) => PAD.top + plotH - (v / yMax.value) * plotH;
const x = (i: number) => PAD.left + col.value * i + (col.value - barW.value) / 2;

/** Rectangle with only the top corners rounded (data end), anchored to the baseline. */
function topRounded(x0: number, y0: number, w: number, h: number) {
  const r = Math.min(4, w / 2, h);
  return `M${x0},${y0 + h}V${y0 + r}Q${x0},${y0} ${x0 + r},${y0}H${x0 + w - r}Q${x0 + w},${y0} ${x0 + w},${y0 + r}V${y0 + h}Z`;
}

interface Bar {
  i: number;
  pos: { y: number; h: number } | null;
  online: { y: number; h: number } | null;
  topIsOnline: boolean;
}
const GAP = 2;
const bars = computed<Bar[]>(() =>
  rows.value.map((r, i) => {
    const base = y(0);
    const posH = base - y(r.pos);
    const onlineH = base - y(r.online);
    const pos = r.pos > 0 ? { y: base - posH, h: posH } : null;
    const online =
      r.online > 0 ? { y: base - posH - onlineH, h: Math.max(onlineH - (pos ? GAP : 0), 1) } : null;
    return { i, pos, online, topIsOnline: !!online };
  }),
);

const date = (day: string, opts: Intl.DateTimeFormatOptions) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...opts });
/** Label every day when they fit, otherwise every few days (always the 1st of a month). */
const labelEvery = computed(() => Math.max(1, Math.ceil(36 / col.value)));
const xLabel = (day: string, i: number) => {
  const first = day.endsWith('-01') || i === 0;
  if (i % labelEvery.value !== 0 && !first) return '';
  return first ? date(day, { day: 'numeric', month: 'short' }) : date(day, { day: 'numeric' });
};
const money = (v: number) =>
  v >= 1000 ? `$${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : `$${v % 1 ? v.toFixed(2) : v}`;

const hover = ref<number | null>(null);
const tip = computed(() => {
  if (hover.value === null) return null;
  const r = rows.value[hover.value]!;
  const left = PAD.left + col.value * (hover.value + 0.5);
  return { r, left: Math.min(Math.max(left, 90), width.value - 90) };
});

const asTable = ref(false);
const summary = computed(() => {
  const best = rows.value.reduce(
    (a, b) => (b.total > a.total ? b : a),
    rows.value[0] ?? { day: '', total: 0 },
  );
  return rows.value.length && best.total
    ? `Sales per day. Best day ${date(best.day, { day: 'numeric', month: 'long' })}, ${formatUSD(best.total)}.`
    : 'Sales per day. No sales in this period.';
});
</script>

<template>
  <div>
    <div class="flex flex-wrap items-center justify-between gap-3">
      <ul class="flex gap-5 text-sm" aria-label="Legend">
        <li class="flex items-center gap-2">
          <span class="size-3 rounded-[3px] bg-[#257de0]" />Counter
        </li>
        <li class="flex items-center gap-2">
          <span class="size-3 rounded-[3px] bg-[#f47230]" />Online
        </li>
      </ul>
      <button
        type="button"
        class="text-sm underline underline-offset-4"
        :aria-pressed="asTable"
        @click="asTable = !asTable"
      >
        {{ asTable ? 'Show as chart' : 'Show as table' }}
      </button>
    </div>

    <div v-show="!asTable" ref="box" class="relative mt-3" @mouseleave="hover = null">
      <svg
        :width="width"
        :height="HEIGHT"
        role="img"
        :aria-label="summary"
        class="block overflow-visible"
      >
        <g aria-hidden="true">
          <g v-for="t in ticks" :key="t">
            <line
              :x1="PAD.left"
              :x2="width - PAD.right"
              :y1="y(t)"
              :y2="y(t)"
              :stroke="t === 0 ? '#bdbdbd' : '#ededed'"
            />
            <text
              :x="PAD.left - 8"
              :y="y(t)"
              dy="0.32em"
              text-anchor="end"
              class="fill-[#6b6b6b] text-[12px] tabular-nums"
            >
              {{ money(t) }}
            </text>
          </g>
          <g v-for="b in bars" :key="b.i" :opacity="hover === null || hover === b.i ? 1 : 0.45">
            <template v-if="b.pos">
              <path
                v-if="!b.topIsOnline"
                :d="topRounded(x(b.i), b.pos.y, barW, b.pos.h)"
                fill="#257de0"
              />
              <rect
                v-else
                :x="x(b.i)"
                :y="b.pos.y"
                :width="barW"
                :height="b.pos.h"
                fill="#257de0"
              />
            </template>
            <path
              v-if="b.online"
              :d="topRounded(x(b.i), b.online.y, barW, b.online.h)"
              fill="#f47230"
            />
          </g>
          <text
            v-for="(r, i) in rows"
            :key="r.day"
            :x="PAD.left + col * (i + 0.5)"
            :y="HEIGHT - 8"
            text-anchor="middle"
            class="fill-[#6b6b6b] text-[12px]"
          >
            {{ xLabel(r.day, i) }}
          </text>
        </g>
        <!-- Hit targets: the whole column, taller and wider than the bar -->
        <rect
          v-for="(r, i) in rows"
          :key="`hit-${r.day}`"
          :x="PAD.left + col * i"
          :y="PAD.top"
          :width="col"
          :height="plotH"
          fill="transparent"
          @mouseenter="hover = i"
          @focus="hover = i"
          @blur="hover = null"
        />
      </svg>

      <div
        v-if="tip"
        class="pointer-events-none absolute top-0 z-10 w-44 -translate-x-1/2 border border-line bg-white p-3 text-[13px] shadow-sm"
        :style="{ left: `${tip.left}px` }"
        role="status"
      >
        <p class="font-semibold">
          {{ date(tip.r.day, { weekday: 'short', day: 'numeric', month: 'short' }) }}
        </p>
        <p class="mt-1 flex justify-between">
          <span>Total</span
          ><span class="font-semibold tabular-nums">{{ formatUSD(tip.r.total) }}</span>
        </p>
        <p class="flex justify-between">
          <span class="flex items-center gap-1.5"
            ><span class="size-2.5 rounded-[2px] bg-[#257de0]" />Counter</span
          ><span class="tabular-nums">{{ formatUSD(tip.r.pos) }}</span>
        </p>
        <p class="flex justify-between">
          <span class="flex items-center gap-1.5"
            ><span class="size-2.5 rounded-[2px] bg-[#f47230]" />Online</span
          ><span class="tabular-nums">{{ formatUSD(tip.r.online) }}</span>
        </p>
        <p class="mt-1 text-muted">
          {{ tip.r.orders }} {{ tip.r.orders === 1 ? 'order' : 'orders' }}
        </p>
      </div>
    </div>

    <div v-if="asTable" class="mt-3 max-h-[420px] overflow-auto">
      <table class="w-full border-collapse text-[14px]">
        <thead class="sticky top-0 bg-white">
          <tr class="text-left text-[12px] text-muted">
            <th class="h-9 pr-3 font-medium">Day</th>
            <th class="h-9 pr-3 text-right font-medium">Orders</th>
            <th class="h-9 pr-3 text-right font-medium">Counter</th>
            <th class="h-9 pr-3 text-right font-medium">Online</th>
            <th class="h-9 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in rows" :key="r.day" class="border-t border-[#ececec]">
            <td class="h-10 pr-3">
              {{ date(r.day, { weekday: 'short', day: 'numeric', month: 'short' }) }}
            </td>
            <td class="pr-3 text-right tabular-nums">{{ r.orders }}</td>
            <td class="pr-3 text-right tabular-nums">{{ formatUSD(r.pos) }}</td>
            <td class="pr-3 text-right tabular-nums">{{ formatUSD(r.online) }}</td>
            <td class="text-right font-semibold tabular-nums">{{ formatUSD(r.total) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
