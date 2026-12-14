/** Seconds left until `until`, ticking every second; "14:32" and expired. */
export function useCountdown(until: MaybeRefOrGetter<string | null | undefined>) {
  const now = ref(Date.now());
  let timer: ReturnType<typeof setInterval> | undefined;
  onMounted(() => (timer = setInterval(() => (now.value = Date.now()), 1000)));
  onBeforeUnmount(() => clearInterval(timer));

  const secondsLeft = computed(() => {
    const end = toValue(until);
    return end ? Math.max(0, Math.floor((Date.parse(end) - now.value) / 1000)) : 0;
  });
  const label = computed(() => {
    const s = secondsLeft.value;
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  });
  return { secondsLeft, label, expired: computed(() => secondsLeft.value === 0) };
}
