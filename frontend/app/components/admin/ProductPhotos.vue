<script setup lang="ts">
import type { AdminImage } from '~/types/api';

/** A product's photos: upload (up to 8), choose the main one, change the order, delete. */
const props = defineProps<{ productId: string }>();
const MAX = 8;

const api = useApi();
const toast = useToast();
const images = ref<AdminImage[]>([]);
const loaded = ref(false);
const busy = ref<string | null>(null);
const fileInput = ref<HTMLInputElement | null>(null);
const base = computed(() => `/admin/products/${props.productId}/images`);

async function load() {
  images.value = await api.get<AdminImage[]>(base.value);
  loaded.value = true;
}
onMounted(load);

async function run(name: string, task: () => Promise<AdminImage[]>, done?: string) {
  busy.value = name;
  try {
    images.value = await task();
    if (done) toast.add({ title: done, color: 'success' });
  } catch (e) {
    const err = toApiError(e);
    const messages: Record<string, string> = {
      TOO_MANY_IMAGES: `A product can have ${MAX} photos. Delete one first.`,
      INVALID_IMAGE: 'That file is not a photo we can read. Use JPG, PNG or WebP.',
      STORAGE_NOT_CONFIGURED: 'Photo storage is not set up on the server yet.',
      PAYLOAD_TOO_LARGE: 'A photo is larger than 5 MB.',
    };
    toast.add({
      title: 'Not saved',
      description: messages[err.code] ?? err.message,
      color: 'error',
    });
  } finally {
    busy.value = null;
  }
}

function upload(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])].slice(0, MAX - images.value.length);
  input.value = '';
  if (!files.length) return;
  const tooBig = files.find((f) => f.size > 5 * 1024 * 1024);
  if (tooBig) {
    toast.add({
      title: `${tooBig.name} is larger than 5 MB`,
      description: 'Make it smaller and try again.',
      color: 'error',
    });
    return;
  }
  const form = new FormData();
  files.forEach((f) => form.append('files', f));
  run(
    'upload',
    () => api.post<AdminImage[]>(base.value, form),
    files.length === 1 ? 'Photo added' : `${files.length} photos added`,
  );
}

const makeMain = (img: AdminImage) =>
  run(
    img.id,
    () => api.patch<AdminImage[]>(`${base.value}/${img.id}`, { isPrimary: true }),
    'Main photo changed',
  );
function move(index: number, by: -1 | 1) {
  const ids = images.value.map((i) => i.id);
  const [id] = ids.splice(index, 1);
  ids.splice(index + by, 0, id!);
  run(id!, () => api.put<AdminImage[]>(`${base.value}/order`, { imageIds: ids }));
}
const remove = (img: AdminImage) =>
  run(
    img.id,
    async () => {
      await api.del(`${base.value}/${img.id}`);
      return api.get<AdminImage[]>(base.value);
    },
    'Photo deleted',
  );
</script>

<template>
  <div>
    <div class="flex flex-wrap items-baseline justify-between gap-3">
      <p class="text-sm text-muted">
        {{ images.length }} of {{ MAX }}. The main photo shows in lists. JPG, PNG or WebP, up to 5
        MB each.
      </p>
      <UButton
        v-if="images.length < MAX"
        label="Add photos"
        icon="i-lucide-image-plus"
        variant="outline"
        :loading="busy === 'upload'"
        @click="fileInput?.click()"
      />
      <input
        ref="fileInput"
        type="file"
        accept="image/*"
        multiple
        class="sr-only"
        tabindex="-1"
        aria-hidden="true"
        @change="upload"
      />
    </div>

    <p v-if="!loaded" class="mt-4 text-muted" role="status">Loading photos…</p>
    <button
      v-else-if="!images.length"
      type="button"
      class="mt-4 flex aspect-[4/1] w-full flex-col items-center justify-center gap-1 border border-dashed border-[#c9c9c9] text-muted hover:border-ink hover:text-ink"
      @click="fileInput?.click()"
    >
      <UIcon name="i-lucide-image-plus" class="size-7" aria-hidden="true" />
      <span>No photos yet. Add the first one.</span>
    </button>

    <ol v-else class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <li
        v-for="(img, index) in images"
        :key="img.id"
        class="relative"
        :aria-busy="busy === img.id"
      >
        <div class="aspect-[4/5] bg-photo" :class="busy === img.id ? 'opacity-50' : ''">
          <img :src="img.thumbUrl" :alt="img.alt ?? ''" class="size-full object-cover" />
        </div>
        <span
          v-if="img.isPrimary"
          class="absolute left-0 top-0 bg-ink px-2 py-1 text-[12px] font-semibold text-white"
          >Main</span
        >
        <div class="mt-1.5 flex items-center justify-between gap-1">
          <button
            v-if="!img.isPrimary"
            type="button"
            class="text-[13px] underline underline-offset-4"
            :disabled="!!busy"
            @click="makeMain(img)"
          >
            Make main
          </button>
          <span v-else class="text-[13px] text-muted">Shown first</span>
          <div class="flex">
            <UButton
              icon="i-lucide-chevron-left"
              variant="ghost"
              size="sm"
              :disabled="index === 0 || !!busy"
              aria-label="Move earlier"
              @click="move(index, -1)"
            />
            <UButton
              icon="i-lucide-chevron-right"
              variant="ghost"
              size="sm"
              :disabled="index === images.length - 1 || !!busy"
              aria-label="Move later"
              @click="move(index, 1)"
            />
            <UButton
              icon="i-lucide-trash-2"
              variant="ghost"
              size="sm"
              :disabled="!!busy"
              aria-label="Delete photo"
              @click="remove(img)"
            />
          </div>
        </div>
      </li>
    </ol>
  </div>
</template>
