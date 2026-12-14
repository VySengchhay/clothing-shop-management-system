/** Products this browser looked at, newest first (kept in localStorage, never sent anywhere). */
export interface RecentProduct {
  slug: string;
  name: string;
  imageUrl: string | null;
}

const KEY = 'recent:v1';
const MAX = 8;

export function useRecentlyViewed() {
  const items = useState<RecentProduct[]>('recently-viewed', () => []);

  function load() {
    if (!import.meta.client) return;
    try {
      const parsed = JSON.parse(localStorage.getItem(KEY) ?? '[]');
      items.value = Array.isArray(parsed) ? parsed.slice(0, MAX) : [];
    } catch {
      items.value = [];
    }
  }

  function remember(product: RecentProduct) {
    load();
    items.value = [product, ...items.value.filter((p) => p.slug !== product.slug)].slice(0, MAX);
    try {
      localStorage.setItem(KEY, JSON.stringify(items.value));
    } catch {
      // storage full or blocked: not important
    }
  }

  return { items, load, remember };
}
