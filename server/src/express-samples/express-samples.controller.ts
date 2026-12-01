import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common'
import { UserRole } from '@prisma/client'
import { AuthGuard } from '../auth/auth.guard'
import { CurrentUserInfo } from '../auth/current-user.decorator'
import type { CurrentUser } from '../auth/current-user'
import { FrontendPermission } from '../auth/frontend-permission.decorator'
import { FrontendPermissionGuard } from '../auth/frontend-permission.guard'
import { Roles } from '../auth/roles.decorator'
import { RolesGuard } from '../auth/roles.guard'
import { CustomersService } from '../customers/customers.service'
import { ExpressSamplesService } from './express-samples.service'

@Controller('express-samples')
@UseGuards(AuthGuard, RolesGuard, FrontendPermissionGuard)
@Roles(UserRole.FRONTEND_USER)
@FrontendPermission('EXPRESS_SAMPLES')
export class ExpressSamplesController {
  constructor(private readonly expressSamples: ExpressSamplesService, private readonly customers: CustomersService) {}

  @Get()
  list(@CurrentUserInfo() user: CurrentUser, @Query('keyword') keyword?: string, @Query('status') status?: string, @Query('page') page?: string) {
    const parsed = Number(page)
    return this.expressSamples.list(
      user.dataOwnerId, typeof keyword === 'string' ? keyword : '', status ?? '',
      Number.isSafeInteger(parsed) && parsed > 0 && parsed <= 10000 ? parsed : 1
    )
  }

  @Get('customers')
  async searchCustomers(@CurrentUserInfo() user: CurrentUser, @Query('keyword') keyword?: string) {
    if (typeof keyword !== 'string' || keyword.trim().length < 2) return []
    const matches = await this.customers.list(user.dataOwnerId, keyword.slice(0, 120))
    return matches.map(({ id, name, phone }) => ({ id, name, phone }))
  }

  @Post()
  create(@CurrentUserInfo() user: CurrentUser, @Body() payload: unknown) {
    return this.expressSamples.create(user.dataOwnerId, payload)
  }

  @Patch(':id')
  update(@CurrentUserInfo() user: CurrentUser, @Param('id') id: string, @Body() payload?: { baseUpdatedAt?: string }) {
    return this.expressSamples.update(user.dataOwnerId, id, payload, payload?.baseUpdatedAt)
  }

  @Post(':id/receive')
  receive(@CurrentUserInfo() user: CurrentUser, @Param('id') id: string, @Body('baseUpdatedAt') baseUpdatedAt?: string) {
    return this.expressSamples.confirm(user, id, baseUpdatedAt)
  }
}
