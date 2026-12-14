import type { Category } from '~/types/api';

// Women first: the order shoppers expect, whatever order the admin created them in.
const ORDER = ['women', 'men', 'kids'];

/** The category tree, loaded once and shared by the home page, category pages and search. */
export function useCategories() {
  const api = useApi();
  return useAsyncData(
    'categories',
    async () =>
      (await api.get<Category[]>('/store/categories')).sort(
        (a, b) => (ORDER.indexOf(a.slug) + 1 || 99) - (ORDER.indexOf(b.slug) + 1 || 99),
      ),
    { getCachedData: (key, nuxtApp) => nuxtApp.payload.data[key] ?? nuxtApp.static.data[key] },
  );
}

/** "Men T-Shirts" under "Men" reads better as "T-Shirts". */
export function shortName(child: Category, parent: Category | null): string {
  if (parent && child.name.toLowerCase().startsWith(`${parent.name.toLowerCase()} `)) {
    return child.name.slice(parent.name.length + 1);
  }
  return child.name;
}
