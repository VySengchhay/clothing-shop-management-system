import { defineStore } from 'pinia';
import type { Customer } from '~/types/api';

export interface SaleLine {
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  unitPrice: string;
  /** Before the sale, when on sale. */
  listPrice?: string | null;
  quantity: number;
  /** Units on the shelf when added (the server checks again when the sale is saved). */
  stock: number;
}

/** The counter sale being rung up. Kept while staff look at another screen. */
export const usePosStore = defineStore('pos', () => {
  const lines = ref<SaleLine[]>([]);
  const customer = ref<Customer | null>(null);
  const newCustomer = ref<{ name: string; phone: string } | null>(null);
  /** One key per sale: a double click or a retry never sells twice. */
  const saleKey = ref(crypto.randomUUID());

  const total = computed(() =>
    lines.value.reduce((sum, l) => sum + Number(l.unitPrice) * l.quantity, 0),
  );
  const itemCount = computed(() => lines.value.reduce((sum, l) => sum + l.quantity, 0));

  function add(line: Omit<SaleLine, 'quantity'>) {
    const existing = lines.value.find((l) => l.variantId === line.variantId);
    if (existing) {
      if (existing.quantity >= existing.stock) return false;
      existing.quantity += 1;
    } else {
      if (line.stock < 1) return false;
      lines.value.unshift({ ...line, quantity: 1 });
    }
    return true;
  }
  function setQuantity(variantId: string, quantity: number) {
    if (quantity <= 0) lines.value = lines.value.filter((l) => l.variantId !== variantId);
    else {
      const line = lines.value.find((l) => l.variantId === variantId);
      if (line) line.quantity = Math.min(quantity, line.stock);
    }
  }
  function reset() {
    lines.value = [];
    customer.value = null;
    newCustomer.value = null;
    saleKey.value = crypto.randomUUID();
  }

  return { lines, customer, newCustomer, saleKey, total, itemCount, add, setQuantity, reset };
});
