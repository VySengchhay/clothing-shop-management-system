import { defineStore } from 'pinia';
import type { Cart } from '~/types/api';

const STORAGE_KEY = 'bag:v1';
const MAX_PER_LINE = 20;

/** What a guest's bag remembers in this browser until they sign in. */
export interface GuestLine {
  variantId: string;
  quantity: number;
  productName: string;
  slug: string;
  size: string;
  color: string;
  unitPrice: string;
  /** Before the sale, when on sale (as seen when added). */
  listPrice?: string | null;
  imageUrl: string | null;
}

/**
 * The shopping bag. Guests: kept in this browser (localStorage). Signed in: the account's cart
 * on the server — a guest bag is merged into it right after sign-in.
 */
export const useBagStore = defineStore('bag', () => {
  const auth = useAuthStore();
  const api = useApi();

  const guest = ref<GuestLine[]>([]);
  const cart = ref<Cart | null>(null);
  const loaded = ref(false);

  const signedIn = computed(() => auth.status === 'signed-in');
  const count = computed(() =>
    signedIn.value
      ? (cart.value?.itemCount ?? 0)
      : guest.value.reduce((sum, line) => sum + line.quantity, 0),
  );

  function readGuest() {
    if (!import.meta.client) return;
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
      guest.value = Array.isArray(raw) ? raw : [];
    } catch {
      guest.value = [];
    }
  }
  function saveGuest() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(guest.value));
    } catch {
      // private mode or full storage: the bag still works until the page reloads
    }
  }

  async function loadCart() {
    cart.value = await api.get<Cart>('/me/cart');
  }

  /** Called once the browser knows who is signed in (and again after each sign-in). */
  async function sync() {
    readGuest();
    if (signedIn.value) {
      if (guest.value.length) {
        await api.post('/me/cart/merge', {
          items: guest.value.map(({ variantId, quantity }) => ({ variantId, quantity })),
        });
        guest.value = [];
        saveGuest();
      }
      await loadCart();
    }
    loaded.value = true;
  }

  function quantityOf(variantId: string): number {
    if (signedIn.value)
      return cart.value?.items.find((l) => l.variantId === variantId)?.quantity ?? 0;
    return guest.value.find((l) => l.variantId === variantId)?.quantity ?? 0;
  }

  /** Add one (or more) of a size/colour. Returns the new quantity in the bag. */
  async function add(line: Omit<GuestLine, 'quantity'>, quantity = 1): Promise<number> {
    const next = Math.min(MAX_PER_LINE, quantityOf(line.variantId) + quantity);
    await setQuantity(line, next);
    return next;
  }

  async function setQuantity(
    line: Omit<GuestLine, 'quantity'> | { variantId: string },
    quantity: number,
  ) {
    if (signedIn.value) {
      await api.put(`/me/cart/items/${line.variantId}`, { quantity });
      await loadCart();
      return;
    }
    const existing = guest.value.find((l) => l.variantId === line.variantId);
    if (quantity <= 0) guest.value = guest.value.filter((l) => l.variantId !== line.variantId);
    else if (existing) existing.quantity = quantity;
    else if ('productName' in line) guest.value.push({ ...line, quantity });
    saveGuest();
  }

  async function remove(variantId: string) {
    await setQuantity({ variantId }, 0);
  }

  /** After an order is placed the server empties the cart; mirror it here. */
  function clearLocal() {
    cart.value = cart.value ? { ...cart.value, items: [], itemCount: 0, subtotal: '0.00' } : null;
    guest.value = [];
    saveGuest();
  }

  return {
    guest,
    cart,
    loaded,
    count,
    signedIn,
    sync,
    add,
    setQuantity,
    remove,
    quantityOf,
    loadCart,
    clearLocal,
  };
});
