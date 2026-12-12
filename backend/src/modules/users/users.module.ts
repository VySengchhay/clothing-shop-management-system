import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AdminUsersController } from './admin-users.controller.js';
import { StaffInvitesService } from './staff-invites.service.js';
import { UsersService } from './users.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AdminUsersController],
  providers: [UsersService, StaffInvitesService],
})
export class UsersModule {}
