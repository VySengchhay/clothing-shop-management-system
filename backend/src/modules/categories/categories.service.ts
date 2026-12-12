import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error.js';
import { slugify, uniqueSlug } from '../../common/slug.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { CatalogCacheService } from '../../infra/cache/catalog-cache.service.js';
import { PrismaService } from '../../infra/prisma/prisma.service.js';
import { AuditService } from '../audit/audit.service.js';
import type { CreateCategory, UpdateCategory } from './categories.schemas.js';

export interface StoreCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  children: Omit<StoreCategory, 'children'>[];
}

export interface AdminCategory {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  parentId: string | null;
  isActive: boolean;
  sortOrder: number;
  productCount: number;
  createdAt: string;
  updatedAt: string;
}

const ADMIN_SELECT = {
  id: true,
  name: true,
  slug: true,
  description: true,
  parentId: true,
  isActive: true,
  sortOrder: true,
  createdAt: true,
  updatedAt: true,
  _count: { select: { products: { where: { deletedAt: null } } } },
} as const satisfies Prisma.CategorySelect;

type AdminRow = Prisma.CategoryGetPayload<{ select: typeof ADMIN_SELECT }>;

function toAdminCategory(row: AdminRow): AdminCategory {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    parentId: row.parentId,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    productCount: row._count.products,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const notFound = () =>
  new AppError('CATEGORY_NOT_FOUND', 'Category not found.', HttpStatus.NOT_FOUND);

@Injectable()
export class CategoriesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CatalogCacheService,
    private readonly audit: AuditService,
  ) {}

  /** Active categories as a tree, for the store menu. Cached. */
  storeTree(): Promise<StoreCategory[]> {
    return this.cache.getOrSet('categories:tree', null, async () => {
      const rows = await this.prisma.category.findMany({
        where: { isActive: true },
        select: { id: true, name: true, slug: true, description: true, parentId: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      });
      const roots = rows.filter((row) => row.parentId === null);
      return roots.map(({ parentId: _parent, ...root }) => ({
        ...root,
        children: rows
          .filter((row) => row.parentId === root.id)
          .map(({ parentId: _p, ...child }) => child),
      }));
    });
  }

  /** Every category (active or not) with its product count, for the admin screen. */
  async adminList(): Promise<AdminCategory[]> {
    const rows = await this.prisma.category.findMany({
      select: ADMIN_SELECT,
      orderBy: [
        { parentId: { sort: 'asc', nulls: 'first' } },
        { sortOrder: 'asc' },
        { name: 'asc' },
      ],
    });
    return rows.map(toAdminCategory);
  }

  async create(actorId: string, input: CreateCategory): Promise<AdminCategory> {
    if (input.parentId) await this.assertCanBeParent(input.parentId);
    const slug =
      input.slug ??
      (await uniqueSlug(slugify(input.name, 60), async (candidate) =>
        Boolean(
          await this.prisma.category.findUnique({
            where: { slug: candidate },
            select: { id: true },
          }),
        ),
      ));

    const row = await this.prisma.category.create({
      data: { ...input, slug },
      select: ADMIN_SELECT,
    });
    await this.audit.record({
      userId: actorId,
      action: 'category.create',
      entity: 'category',
      entityId: row.id,
      after: { name: row.name, slug: row.slug, parentId: row.parentId },
    });
    await this.cache.invalidate();
    return toAdminCategory(row);
  }

  async update(actorId: string, id: string, input: UpdateCategory): Promise<AdminCategory> {
    const before = await this.prisma.category.findUnique({
      where: { id },
      select: {
        name: true,
        slug: true,
        parentId: true,
        isActive: true,
        _count: { select: { children: true } },
      },
    });
    if (!before) throw notFound();

    if (input.parentId) {
      if (input.parentId === id) {
        throw new AppError(
          'INVALID_PARENT',
          'A category cannot be its own parent.',
          HttpStatus.BAD_REQUEST,
        );
      }
      if (before._count.children > 0) {
        throw new AppError(
          'INVALID_PARENT',
          'This category has sub-categories, so it must stay at the top level.',
          HttpStatus.BAD_REQUEST,
        );
      }
      await this.assertCanBeParent(input.parentId);
    }

    const row = await this.prisma.category.update({
      where: { id },
      data: input,
      select: ADMIN_SELECT,
    });
    await this.audit.record({
      userId: actorId,
      action: 'category.update',
      entity: 'category',
      entityId: id,
      before: {
        name: before.name,
        slug: before.slug,
        parentId: before.parentId,
        isActive: before.isActive,
      },
      after: { name: row.name, slug: row.slug, parentId: row.parentId, isActive: row.isActive },
    });
    await this.cache.invalidate();
    return toAdminCategory(row);
  }

  /** Only empty categories can be deleted; otherwise hide them with isActive=false. */
  async remove(actorId: string, id: string): Promise<void> {
    const row = await this.prisma.category.findUnique({
      where: { id },
      select: { name: true, _count: { select: { children: true, products: true } } },
    });
    if (!row) throw notFound();
    if (row._count.children > 0 || row._count.products > 0) {
      throw new AppError(
        'CATEGORY_NOT_EMPTY',
        'This category still has products or sub-categories. Move them first, or hide the category instead.',
        HttpStatus.CONFLICT,
        { products: row._count.products, subCategories: row._count.children },
      );
    }
    await this.prisma.category.delete({ where: { id } });
    await this.audit.record({
      userId: actorId,
      action: 'category.delete',
      entity: 'category',
      entityId: id,
      before: { name: row.name },
    });
    await this.cache.invalidate();
  }

  private async assertCanBeParent(parentId: string): Promise<void> {
    const parent = await this.prisma.category.findUnique({
      where: { id: parentId },
      select: { parentId: true },
    });
    if (!parent) {
      throw new AppError('INVALID_PARENT', 'Parent category not found.', HttpStatus.BAD_REQUEST);
    }
    if (parent.parentId) {
      throw new AppError(
        'INVALID_PARENT',
        'Only two levels are allowed: the parent must be a top-level category.',
        HttpStatus.BAD_REQUEST,
      );
    }
  }
}
