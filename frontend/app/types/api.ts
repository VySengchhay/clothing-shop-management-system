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

export interface ProductCard {
  id: string;
  name: string;
  slug: string;
  category: { name: string; slug: string };
  priceFrom: string;
  priceTo: string;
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
