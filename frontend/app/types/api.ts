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
