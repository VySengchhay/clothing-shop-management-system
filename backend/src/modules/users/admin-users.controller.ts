import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Ip,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser, Roles } from '../../common/auth/auth.decorators.js';
import { Role } from '../../generated/prisma/enums.js';
import { StaffInvitesService } from './staff-invites.service.js';
import {
  createInviteSchema,
  listUsersQuerySchema,
  updateUserSchema,
  uuidParam,
  type CreateInvite,
  type ListUsersQuery,
  type UpdateUser,
} from './users.schemas.js';
import { UsersService } from './users.service.js';

/** Admin only: people, roles and staff invites. */
@ApiTags('admin: users')
@ApiBearerAuth()
@Roles(Role.ADMIN)
@Controller('admin')
export class AdminUsersController {
  constructor(
    private readonly users: UsersService,
    private readonly invites: StaffInvitesService,
  ) {}

  // Static paths before ':id' routes.
  @Get('staff-invites')
  @ApiOperation({ summary: 'List staff invites (latest 100)' })
  listInvites() {
    return this.invites.list();
  }

  @Post('staff-invites')
  @ApiOperation({
    summary:
      'Invite staff by Google email or Telegram username (applied now if they have an account)',
  })
  createInvite(
    @CurrentUser('id') actorId: string,
    @Body({ schema: createInviteSchema }) body: CreateInvite,
    @Ip() ip: string,
  ) {
    return this.invites.create(actorId, body, ip);
  }

  @Delete('staff-invites/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Cancel a pending invite' })
  revokeInvite(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: uuidParam }) id: string,
    @Ip() ip: string,
  ) {
    return this.invites.revoke(actorId, id, ip);
  }

  @Get('users')
  @ApiOperation({ summary: 'List users (filter by role, status, search)' })
  list(@Query({ schema: listUsersQuerySchema }) query: ListUsersQuery) {
    return this.users.list(query);
  }

  @Get('users/:id')
  @ApiOperation({ summary: 'One user' })
  get(@Param('id', { schema: uuidParam }) id: string) {
    return this.users.get(id);
  }

  @Patch('users/:id')
  @ApiOperation({ summary: 'Change role, status (ACTIVE/DISABLED) or name' })
  update(
    @CurrentUser('id') actorId: string,
    @Param('id', { schema: uuidParam }) id: string,
    @Body({ schema: updateUserSchema }) body: UpdateUser,
    @Ip() ip: string,
  ) {
    return this.users.update(actorId, id, body, ip);
  }
}
