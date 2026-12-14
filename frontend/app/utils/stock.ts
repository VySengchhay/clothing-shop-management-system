import type { AdjustReason, MovementType } from '~/types/api';

export const ADJUST_REASONS: { value: AdjustReason; label: string }[] = [
  { value: 'COUNT', label: 'Stock count' },
  { value: 'DAMAGED', label: 'Damaged' },
  { value: 'LOST', label: 'Lost or stolen' },
  { value: 'RETURNED_TO_SUPPLIER', label: 'Returned to supplier' },
  { value: 'FOUND', label: 'Found' },
  { value: 'OTHER', label: 'Other' },
];

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  IN: 'Received',
  SALE: 'Sold',
  ADJUST: 'Corrected',
};

/** "+12" / "−3" with a real minus sign. */
export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0');

/** Sizes offered when making a product, in the order Cambodian shops write them. */
export const COMMON_SIZES = ['XS', 'S', 'M', 'L', 'XL', '2XL'];

/** "DAMAGED: torn seam" → "Damaged: torn seam"; "Stock in: INV-42" stays. */
export function reasonLabel(reason: string): string {
  const match = ADJUST_REASONS.find((r) => reason === r.value || reason.startsWith(`${r.value}: `));
  return match ? match.label + reason.slice(match.value.length) : reason;
}
