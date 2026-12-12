import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Public, Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import {
  categoryIdParam,
  createCategorySchema,
  updateCategorySchema,
  type CreateCategory,
  type UpdateCategory,
} from './categories.schemas.js';
import { CategoriesService } from './categories.service.js';

@ApiTags('store')
@Public()
@Controller('store/categories')
export class StoreCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiOperation({ summary: 'Active categories as a tree (for the store menu)' })
  tree() {
    return this.categories.storeTree();
  }
}

/** Staff can read; only admins change categories. */
@ApiTags('admin: catalog')
@ApiBearerAuth()
@Roles(Role.ADMIN, Role.STAFF)
@Controller('admin/categories')
export class AdminCategoriesController {
  constructor(private readonly categories: CategoriesService) {}

  @Get()
  @ApiOperation({ summary: 'All categories with product counts' })
  list() {
    return this.categories.adminList();
  }

  @Post()
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Create a category (slug generated from the name if missing)' })
  create(
    @CurrentUser('id') actorId: string,
    @Body({ schema: createCategorySchema }) body: CreateCategory,
  ) {
    return this.categories.create(actorId, body);
  }

  @Patch(':id')
  @Roles(Role.ADMIN)
  @ApiOperation({ summary: 'Rename, move, hide (isActive=false) or re-order a category' })
  update(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: categoryIdParam }) id: string,
    @Body({ schema: updateCategorySchema }) body: UpdateCategory,
  ) {
    return this.categories.update(actorId, id, body);
  }

  @Delete(':id')
  @Roles(Role.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete an empty category (409 CATEGORY_NOT_EMPTY otherwise)' })
  remove(@CurrentUser('id') actorId: string, @Param('id', { schema: categoryIdParam }) id: string) {
    return this.categories.remove(actorId, id);
  }
}
