import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { CurrentUser } from '../../common/auth/auth.decorators.js';
import {
  mergeCartSchema,
  setQuantitySchema,
  variantIdParam,
  type MergeCart,
} from './cart.schemas.js';
import { CartService } from './cart.service.js';

/** The signed-in shopper's cart. Before login the frontend keeps a guest cart in the browser. */
@ApiTags('me')
@ApiBearerAuth()
@Controller('me/cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  @ApiOperation({
    summary: 'My cart: current prices, availability per line, subtotal, canCheckout',
  })
  get(@CurrentUser('id') userId: string) {
    return this.cart.get(userId);
  }

  @Put('items/:variantId')
  @ApiOperation({ summary: 'Set the quantity of a size/color (0 removes it)' })
  setQuantity(
    @CurrentUser('id') userId: string,
    @Param('variantId', { schema: variantIdParam }) variantId: string,
    @Body({ schema: setQuantitySchema }) body: z.infer<typeof setQuantitySchema>,
  ) {
    return this.cart.setQuantity(userId, variantId, body.quantity);
  }

  @Delete('items/:variantId')
  @ApiOperation({ summary: 'Remove a line' })
  remove(
    @CurrentUser('id') userId: string,
    @Param('variantId', { schema: variantIdParam }) variantId: string,
  ) {
    return this.cart.remove(userId, variantId);
  }

  @Delete()
  @ApiOperation({ summary: 'Empty the cart' })
  clear(@CurrentUser('id') userId: string) {
    return this.cart.clear(userId);
  }

  @Post('merge')
  @ApiOperation({ summary: 'After login: add the guest cart kept in the browser to my cart' })
  merge(@CurrentUser('id') userId: string, @Body({ schema: mergeCartSchema }) body: MergeCart) {
    return this.cart.merge(userId, body);
  }
}
