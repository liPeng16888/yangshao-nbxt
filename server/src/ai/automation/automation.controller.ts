import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { ZodError } from 'zod';
import { AuthGuard } from '../../auth/auth.guard';
import { CurrentUserInfo } from '../../auth/current-user.decorator';
import type { CurrentUser } from '../../auth/current-user';
import { AutomationService } from './automation.service';
const validated = async <T>(f: () => Promise<T>) => { try {
    return await f();
}
catch (e) {
    if (e instanceof ZodError)
        throw new BadRequestException(e.issues.map(x => x.message).join('；'));
    throw e;
} };
@Controller('admin/ai/automations')
@UseGuards(AuthGuard)
export class AutomationController {
    constructor(private readonly service: AutomationService) { }
    @Get('access')
    access(
    @CurrentUserInfo()
    u: CurrentUser) { return this.service.canManage(u).then(enabled => ({ enabled })); }
    @Get('capabilities')
    capabilities(
    @CurrentUserInfo()
    u: CurrentUser) { return this.service.capabilities(u); }
    @Post('capabilities')
    scopedCapabilities(
    @CurrentUserInfo()
    u: CurrentUser,
    @Body()
    b: unknown) { return validated(() => this.service.capabilities(u, z.object({ ownerIds: z.array(z.string()).max(20) }).strict().parse(b).ownerIds)); }
    @Get('settings')
    settings(
    @CurrentUserInfo()
    u: CurrentUser) { return this.service.adminSettings(u); }
    @Get('groups')
    groups(
    @CurrentUserInfo()
    u: CurrentUser) { return this.service.groups(u); }
    @Put('permissions/:id')
    permission(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string,
    @Body()
    b: unknown) { return validated(() => this.service.permission(u, id, b)); }
    @Post('destinations')
    createDestination(
    @CurrentUserInfo()
    u: CurrentUser,
    @Body()
    b: unknown) { return validated(() => this.service.destination(u, undefined, b)); }
    @Put('destinations/:id')
    destination(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string,
    @Body()
    b: unknown) { return validated(() => this.service.destination(u, id, b)); }
    @Get()
    list(
    @CurrentUserInfo()
    u: CurrentUser) { return this.service.list(u); }
    @Get('drafts/:id')
    draft(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string) { return this.service.publicDraft(u, id); }
    @Post('drafts/:id/confirm')
    confirm(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string) { return validated(() => this.service.confirm(u, id)); }
    @Post('drafts/:id/preview')
    previewDraft(@CurrentUserInfo() u: CurrentUser, @Param('id') id: string) {
        return validated(() => this.service.previewDraft(u, id));
    }
    @Post('preview')
    preview(
    @CurrentUserInfo()
    u: CurrentUser,
    @Body()
    b: unknown) { return validated(() => this.service.preview(u, b)); }
    @Get('runs/:id/report')
    report(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string) { return validated(() => this.service.result(u, id)); }
    @Post('deliveries/:id/retry')
    retry(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string,
    @Body()
    b: unknown) { return validated(() => this.service.retry(u, id, b)); }
    @Get(':id/runs')
    runs(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string,
    @Query('before')
    before?: string) { return validated(() => this.service.runs(u, id, z.string().max(100).optional().parse(before))); }
    @Post(':id/pause')
    pause(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string) { return this.service.pause(u, id); }
    @Post(':id/execute')
    execute(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string,
    @Body()
    b: unknown) { return validated(() => this.service.execute(u, id, b)); }
    @Delete(':id')
    remove(
    @CurrentUserInfo()
    u: CurrentUser,
    @Param('id')
    id: string) { return this.service.remove(u, id); }
}
