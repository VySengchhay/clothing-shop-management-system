/** Shapes the API returns (docs/API_CONVENTIONS.md). Money is always a string: "12.50". */

export type Role = 'ADMIN' | 'STAFF' | 'CUSTOMER';

export interface User {
  id: string;
  email: string | null;
  name: string;
  avatarUrl: string | null;
  role: Role;
}

export interface Session {
  accessToken: string;
  expiresIn: number;
  user: User;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Page<T> {
  data: T[];
  meta: PageMeta;
}

export interface ImageRef {
  url: string | null;
  alt: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  children?: Category[];
}

export interface SaleInfo {
  percent: number;
  listFrom: string;
  listTo: string;
  endsAt: string | null;
}

export interface ProductCard {
  id: string;
  name: string;
  slug: string;
  category: { name: string; slug: string };
  priceFrom: string;
  priceTo: string;
  /** On sale right now: the prices before the sale, percent off, and the end (null = no end). */
  sale: SaleInfo | null;
  sizes: string[];
  colors: string[];
  inStock: boolean;
  image: ImageRef | null;
}

export interface StoreFilters {
  sizes: string[];
  colors: string[];
  price: { min: string | null; max: string | null };
}

export interface ProductImage {
  id: string;
  thumbUrl: string | null;
  url: string | null;
  alt: string | null;
}

export interface ProductVariant {
  id: string;
  sku: string;
  size: string;
  color: string;
  price: string;
  /** Before the sale (only when on sale). */
  listPrice: string | null;
  inStock: boolean;
  /** Units left, but never more than the store shows (10): "only 3 left". */
  available: number;
}

export interface ProductDetail {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  category: { name: string; slug: string; parent: { name: string; slug: string } | null };
  basePrice: string;
  sale: SaleInfo | null;
  sizes: string[];
  colors: string[];
  inStock: boolean;
  images: ProductImage[];
  variants: ProductVariant[];
}

export type CartLineStatus = 'OK' | 'NOT_ENOUGH_STOCK' | 'UNAVAILABLE';

export interface CartLine {
  variantId: string;
  productName: string;
  slug: string;
  size: string;
  color: string;
  image: ImageRef | null;
  quantity: number;
  unitPrice: string;
  listPrice: string | null;
  lineTotal: string;
  available: number;
  status: CartLineStatus;
}

export interface Cart {
  items: CartLine[];
  itemCount: number;
  subtotal: string;
  canCheckout: boolean;
}

export type OrderStatus =
  'PENDING_PAYMENT' | 'PAID' | 'READY_FOR_PICKUP' | 'PICKED_UP' | 'EXPIRED' | 'CANCELLED';

export interface OrderLine {
  id: string;
  variantId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  quantity: number;
  unitPrice: string;
  listPrice: string | null;
  lineTotal: string;
}

export interface OrderPayment {
  id: string;
  provider: 'CASH' | 'BAKONG';
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  amount: string;
  paidAt: string | null;
}

export interface Order {
  id: string;
  orderNo: string;
  channel: 'POS' | 'ONLINE';
  status: OrderStatus;
  customer: { name: string; phoneDisplay: string | null } | null;
  items: OrderLine[];
  itemCount: number;
  subtotal: string;
  total: string;
  /** Saved by sale prices (0.00 when nothing was on sale). */
  savings: string;
  currency: string;
  pickupCode: string | null;
  note: string | null;
  payments: OrderPayment[];
  expiresAt: string | null;
  paidAt: string | null;
  readyAt: string | null;
  pickedUpAt: string | null;
  createdAt: string;
  pickupDueAt: string | null;
  pickupOverdue: boolean;
}

export interface OrderListItem {
  id: string;
  orderNo: string;
  status: OrderStatus;
  total: string;
  lines: number;
  expiresAt: string | null;
  paidAt: string | null;
  pickedUpAt: string | null;
  createdAt: string;
  pickupDueAt: string | null;
  pickupOverdue: boolean;
}

export interface BakongQr {
  paymentId: string;
  orderId: string;
  orderNo: string;
  status: string;
  amount: string;
  currency: string;
  qr: string;
  md5: string;
  expiresAt: string;
  merchantName: string;
  mode: 'mock' | 'live';
}

export interface PaymentStatus {
  orderId: string;
  orderNo: string;
  orderStatus: OrderStatus;
  paymentStatus: string | null;
  paidAt: string | null;
  pickupCode: string | null;
  expiresAt: string | null;
}

export interface MyCustomer {
  id: string;
  name: string;
  phone: string | null;
  phoneDisplay: string | null;
  email: string | null;
}

export interface Receipt {
  shop: { name: string; address: string | null; phone: string | null };
  orderNo: string;
  channel: 'POS' | 'ONLINE';
  paidAtLocal: string;
  customer: { name: string; phoneDisplay: string | null } | null;
  items: {
    name: string;
    variant: string;
    sku: string;
    quantity: number;
    unitPrice: string;
    listPrice: string | null;
    lineTotal: string;
  }[];
  itemCount: number;
  subtotal: string;
  savings: string;
  total: string;
  payment: {
    method: string;
    label: string;
    amount: string;
    cashReceived: string | null;
    change: string | null;
  } | null;
  pickupCode: string | null;
  pickedUpAtLocal: string | null;
  footer: string;
}

// ── Staff ─────────────────────────────────────────────────────

export type OrderIssue = 'PAID_BUT_OUT_OF_STOCK' | 'PAYMENT_MISMATCH';

export interface AdminOrderListItem {
  id: string;
  orderNo: string;
  channel: 'POS' | 'ONLINE';
  status: OrderStatus;
  total: string;
  paymentMethod: 'CASH' | 'BAKONG' | null;
  lines: number;
  customer: { id: string; name: string; phoneDisplay: string | null } | null;
  createdBy: { id: string; name: string } | null;
  issue: OrderIssue | null;
  expiresAt: string | null;
  paidAt: string | null;
  pickedUpAt: string | null;
  createdAt: string;
  pickupDueAt: string | null;
  pickupOverdue: boolean;
}

export interface AdminOrder extends Omit<Order, 'customer' | 'payments'> {
  customer: { id: string; name: string; phoneDisplay: string | null } | null;
  createdBy: { id: string; name: string } | null;
  pickedUpBy: { id: string; name: string } | null;
  issue: OrderIssue | null;
  payments: (OrderPayment & { cashReceived: string | null; change: string | null })[];
}

export interface OrderCounts {
  toPrepare: number;
  readyForPickup: number;
  overdue: number;
  issues: number;
  awaitingPayment: number;
}

export interface AuditEntry {
  id: string;
  action: string;
  user: { id: string; name: string; role: Role } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminProductListItem {
  id: string;
  name: string;
  slug: string;
  basePrice: string;
  isActive: boolean;
  isFeatured: boolean;
  /** The sale as set; `active` = on sale right now (it may not have started, or has ended). */
  discount: {
    percent: number;
    startsAt: string | null;
    endsAt: string | null;
    active: boolean;
  } | null;
  category: { id: string; name: string; slug: string };
  totalStock: number;
  lowStockCount: number;
  variantCount: number;
  sizes: string[];
  colors: string[];
  image: ImageRef | null;
}

export interface AdminVariant {
  id: string;
  sku: string;
  size: string;
  color: string;
  price: string;
  priceOverride: string | null;
  /** What the counter charges now when on sale; null when not on sale. */
  salePrice?: string | null;
  stockQuantity: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  barcode: string | null;
  isActive: boolean;
}

export interface AdminProduct extends Omit<
  AdminProductListItem,
  'variantCount' | 'sizes' | 'colors' | 'image'
> {
  description: string | null;
  images: ProductImage[];
  variants: AdminVariant[];
}

export interface ScanResult {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  size: string;
  color: string;
  price: string;
  listPrice: string | null;
  stockQuantity: number;
  forSale: boolean;
}

export interface Customer {
  id: string;
  name: string;
  phone: string | null;
  phoneDisplay: string | null;
  email: string | null;
  type: 'ONLINE' | 'WALK_IN';
  orderCount: number;
  totalSpent: string;
}

// ── Staff: products, stock, customers (F5) ─────────────────

export interface AdminImage {
  id: string;
  thumbUrl: string;
  url: string;
  alt: string | null;
  isPrimary: boolean;
  sortOrder: number;
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
}

export interface InventorySummary {
  variants: number;
  units: number;
  outOfStock: number;
  lowStock: number;
  retailValue: string;
}

export interface LowStockItem {
  id: string;
  sku: string;
  size: string;
  color: string;
  stockQuantity: number;
  lowStockThreshold: number;
  outOfStock: boolean;
  product: { id: string; name: string; isActive: boolean };
}

export type MovementType = 'IN' | 'SALE' | 'ADJUST';

export interface StockMovement {
  id: string;
  type: MovementType;
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  reason: string | null;
  createdAt: string;
  variant: { id: string; sku: string; size: string; color: string };
  product: { id: string; name: string };
  order: { id: string; orderNo: string } | null;
  user: { id: string; name: string } | null;
}

export type AdjustReason =
  'COUNT' | 'DAMAGED' | 'LOST' | 'RETURNED_TO_SUPPLIER' | 'FOUND' | 'OTHER';

export interface CustomerDetail extends Customer {
  note: string | null;
  avatarUrl: string | null;
  lastOrderAt: string | null;
  createdAt: string;
  recentOrders: {
    id: string;
    orderNo: string;
    channel: 'ONLINE' | 'POS';
    status: OrderStatus;
    total: string;
    createdAt: string;
  }[];
}

// ── Admin: reports, staff, activity (F6) ───────────────────

export interface SalesReport {
  from: string;
  to: string;
  totals: { orders: number; items: number; revenue: string; averageOrder: string };
  byChannel: Record<'POS' | 'ONLINE', { orders: number; revenue: string }>;
  days: {
    day: string;
    orders: number;
    items: number;
    revenue: string;
    byChannel?: Record<'POS' | 'ONLINE', string>;
  }[];
}

export interface TopProduct {
  rank: number;
  productId: string;
  name: string;
  slug: string;
  category: string;
  quantity: number;
  revenue: string;
  orders: number;
}

export interface InventoryReport {
  variants: number;
  units: number;
  outOfStock: number;
  lowStock: number;
  retailValue: string;
  categories: {
    categoryId: string;
    name: string;
    products: number;
    variants: number;
    units: number;
    outOfStock: number;
    lowStock: number;
    retailValue: string;
  }[];
}

export interface StaffUser {
  id: string;
  email: string | null;
  name: string;
  avatarUrl: string | null;
  role: 'ADMIN' | 'STAFF' | 'CUSTOMER';
  status: 'ACTIVE' | 'DISABLED';
  lastLoginAt: string | null;
  createdAt: string;
  loginMethods: ('GOOGLE' | 'TELEGRAM')[];
  telegramUsername: string | null;
}

export interface StaffInvite {
  id: string;
  email: string | null;
  telegramUsername: string | null;
  role: 'ADMIN' | 'STAFF';
  status: 'PENDING' | 'ACCEPTED' | 'EXPIRED';
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
  invitedBy: { id: string; name: string } | null;
}

export interface ActivityEntry {
  id: string;
  action: string;
  entity: string;
  entityId: string | null;
  user: { id: string; name: string; role: string } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}

export interface StoreHome {
  featured: ProductCard | null;
  newArrivals: ProductCard[];
  onSale: ProductCard[];
  sale: { products: number; upToPercent: number; endsAt: string | null } | null;
  bestSellers: ProductCard[];
  categories: {
    id: string;
    name: string;
    slug: string;
    productCount: number;
    image: ImageRef | null;
  }[];
  /** Where and when to collect orders. */
  shop?: { name: string; address: string | null; phone: string | null; hours: string | null };
}
