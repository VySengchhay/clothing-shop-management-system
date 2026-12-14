import type { ActivityEntry } from '~/types/api';

type Data = Record<string, unknown> | null;
const s = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(v));
const money = (v: unknown) =>
  v === null || v === undefined ? 'the product price' : formatUSD(String(v));

const FIELD: Record<string, string> = {
  name: 'name',
  basePrice: 'price',
  price: 'price',
  categoryId: 'category',
  description: 'description',
  isActive: 'on sale',
  isFeatured: 'on the home page',
  slug: 'web address',
  phone: 'phone',
  email: 'email',
  note: 'note',
  role: 'access',
  status: 'account',
  barcode: 'barcode',
  lowStockThreshold: 'low-stock level',
  size: 'size',
  color: 'colour',
  sku: 'SKU',
};
const ROLE: Record<string, string> = { ADMIN: 'admin', STAFF: 'staff', CUSTOMER: 'shopper' };

/** A short sentence for one activity entry. */
export function describeActivity(e: ActivityEntry): string {
  const a = e.after ?? {};
  const b = e.before ?? {};
  const changed = Object.keys(a)
    .map((k) => FIELD[k])
    .filter(Boolean);
  const what = (label: string) =>
    changed.length ? `${label}: changed ${[...new Set(changed)].join(', ')}` : label;
  switch (e.action) {
    case 'auth.login':
      return `Signed in with ${s(a.provider) === 'TELEGRAM' ? 'Telegram' : 'Google'}${a.newUser ? ' for the first time' : ''}`;
    case 'auth.token_reuse':
      return 'An old sign-in was used again, so that session was signed out (safety check)';
    case 'order.checkout':
      return 'Online order placed';
    case 'order.paid':
      return 'Online order paid with Bakong';
    case 'order.pos_sale':
      return 'Counter sale';
    case 'order.ready':
      return 'Order marked ready for pickup';
    case 'order.pickup':
      return 'Order handed over to the customer';
    case 'order.cancel':
      return 'Order cancelled before payment';
    case 'order.expired':
      return 'Order expired without payment';
    case 'order.issue_resolved':
      return `Problem order resolved${a.note ? `: “${s(a.note)}”` : ''}`;
    case 'payment.paid_out_of_stock':
      return 'Paid after the item sold out (needs a refund)';
    case 'payment.mismatch':
      return 'Payment did not match the order';
    case 'product.create':
      return `Product created: ${s(a.name)}`;
    case 'product.update':
      return what(`Product ${s(b.name) || s(a.name)}`);
    case 'product.price_change':
      return `Product ${s(b.name)}: price set to ${money(a.basePrice)}`;
    case 'product.sale_set':
      return `${s(b.name)}: ${s(a.percent)}% off${a.endsAt ? ` until ${formatShopTime(s(a.endsAt))}` : ''}${
        a.startsAt ? `, from ${formatShopTime(s(a.startsAt))}` : ''
      }`;
    case 'product.sale_end':
      return `${s(b.name)}: sale ended`;
    case 'product.delete':
      return `Product deleted: ${s(b.name)}`;
    case 'product_image.upload':
      return Array.isArray(a.imageIds) && a.imageIds.length > 1
        ? `${a.imageIds.length} photos added`
        : 'Photo added';
    case 'product_image.update':
      return a.isPrimary ? 'Main photo changed' : 'Photo changed';
    case 'product_image.reorder':
      return 'Photos reordered';
    case 'product_image.delete':
      return 'Photo deleted';
    case 'variant.create':
      return `Size added: ${s(a.color)}, ${s(a.size)}`;
    case 'variant.price_change':
      return `${s(b.color)} ${s(b.size)} price set to ${money(a.price)}`;
    case 'variant.update':
      return what(`${s(b.color)} ${s(b.size)}`);
    case 'variant.delete':
      return `Size deleted: ${s(b.color)}, ${s(b.size)}`;
    case 'customer.create':
      return `Customer added: ${s(a.name)}`;
    case 'customer.update':
      return what(`Customer ${s(b.name)}`);
    case 'customer.delete':
      return `Customer deleted: ${s(b.name)}`;
    case 'category.create':
      return `Category created: ${s(a.name)}`;
    case 'category.update':
      return what(`Category ${s(b.name)}`);
    case 'category.delete':
      return `Category deleted: ${s(b.name)}`;
    case 'staff_invite.create':
      return `Invited ${s(a.email) || `@${s(a.telegramUsername)}`} as ${ROLE[s(a.role)] ?? 'staff'}`;
    case 'staff_invite.revoke':
      return b.email || b.telegramUsername
        ? `Invite cancelled for ${s(b.email) || `@${s(b.telegramUsername)}`}`
        : 'Staff invite cancelled';
    case 'user.update': {
      const name = s(b.name) || s(a.name);
      if (a.status && a.status !== b.status)
        return `${name}: account ${a.status === 'DISABLED' ? 'turned off' : 'turned back on'}`;
      if (a.role && a.role !== b.role) {
        if (a.role === 'CUSTOMER') return `${name}: removed from staff`;
        return `${name}: access changed to ${ROLE[s(a.role)] ?? s(a.role)}`;
      }
      if (a.name && a.name !== b.name) return `${s(b.name)} renamed to ${s(a.name)}`;
      return `${name}: account changed`;
    }
    default:
      return e.action.replace(/[._]/g, ' ');
  }
}

/** Where to look at the thing an entry is about, if it still has a page. */
export function activityLink(e: ActivityEntry): string | null {
  if (!e.entityId) return null;
  if (e.entity === 'order') return `/admin/orders?tab=all&order=${e.entityId}`;
  if (e.entity === 'product' && e.action !== 'product.delete')
    return `/admin/products/${e.entityId}`;
  if (e.entity === 'customer' && e.action !== 'customer.delete')
    return `/admin/customers/${e.entityId}`;
  return null;
}

/** "price: $0.05 → $0.08" for each changed field (values kept short). */
export function activityChanges(
  e: ActivityEntry,
): { field: string; before: string; after: string }[] {
  const a: Data = e.after;
  const b: Data = e.before;
  if (!a || !b) return [];
  const show = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === '') return '(empty)';
    if (k === 'price' || k === 'basePrice') return formatUSD(String(v));
    if (k === 'isActive' || k === 'isFeatured') return v ? 'yes' : 'no';
    if (k === 'role') return ROLE[String(v)] ?? String(v);
    if (k === 'status') return v === 'DISABLED' ? 'off' : 'on';
    const text = String(v);
    return text.length > 60 ? `${text.slice(0, 57)}…` : text;
  };
  return Object.keys(a)
    .filter(
      (k) =>
        FIELD[k] && k in b && JSON.stringify(a[k]) !== JSON.stringify(b[k]) && k !== 'categoryId',
    )
    .map((k) => ({ field: FIELD[k]!, before: show(k, b[k]), after: show(k, a[k]) }));
}
