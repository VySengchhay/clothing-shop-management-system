import type { AdminCategory } from '~/types/api';

/**
 * Categories for staff forms, as select options: parents, then their sub-categories
 * ("Men › T-Shirts"). Loaded once and shared.
 */
export function useAdminCategories() {
  const api = useApi();
  const state = useState<AdminCategory[] | null>('admin-categories', () => null);

  async function load(force = false) {
    if (state.value && !force) return state.value;
    state.value = await api.get<AdminCategory[]>('/admin/categories');
    return state.value;
  }

  const options = computed(() => {
    const all = state.value ?? [];
    const byOrder = (a: AdminCategory, b: AdminCategory) =>
      a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);
    const parents = all.filter((c) => !c.parentId).sort(byOrder);
    return parents.flatMap((parent) => [
      { label: parent.name, value: parent.id },
      ...all
        .filter((c) => c.parentId === parent.id)
        .sort(byOrder)
        .map((child) => ({
          label: `${parent.name} › ${withoutParent(child.name, parent.name)}`,
          value: child.id,
        })),
    ]);
  });

  return { categories: state, options, load };
}

/** "Men T-Shirts" under "Men" → "T-Shirts". */
function withoutParent(name: string, parent: string) {
  return name.startsWith(`${parent} `) ? name.slice(parent.length + 1) : name;
}
