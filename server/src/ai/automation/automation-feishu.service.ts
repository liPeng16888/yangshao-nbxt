import { Injectable, ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import * as lark from '@larksuiteoapi/node-sdk';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { decryptAiKey } from '../ai.security';
import { reportCardText } from './automation-card';
import type { AutomationReport } from './automation-report.service';
export class DeliveryRejected extends Error {
}
@Injectable()
export class AutomationFeishuService {
    constructor(private readonly prisma: PrismaService) { }
    private async client() {
        const config = await this.prisma.aiFeishuConfig.findUnique({ where: { id: 'admin' } });
        if (!config?.enabled || !config.appSecretCipher)
            throw new ServiceUnavailableException('后台飞书机器人未启用');
        const noop = (..._args: unknown[]) => { };
        // Keep the SDK response interceptor while bounding token and message requests alike.
        const httpInstance = new Proxy(lark.defaultHttpInstance, { get(target, key) { const value = Reflect.get(target, key); if (typeof value !== 'function')
                return value; return (...args: any[]) => { const index = key === 'request' ? 0 : ['post', 'put', 'patch'].includes(String(key)) ? 2 : 1; args[index] = { ...args[index], timeout: 20000, maxRedirects: 0 }; return value.apply(target, args); }; } });
        return { config, client: new lark.Client({ appId: config.appId, appSecret: decryptAiKey(config.appSecretCipher), httpInstance, logger: { trace: noop, debug: noop, info: noop, warn: noop, error: noop } }) };
    }
    async groups() {
        const { client, config } = await this.client();
        const items: {
            id: string;
            name: string;
            appId: string;
        }[] = [];
        let token: string | undefined;
        do {
            const res = await client.im.chat.list({ params: { page_size: 100, page_token: token } });
            if (res.code !== 0)
                throw new ServiceUnavailableException('无法获取机器人所在群，请检查飞书群信息权限');
            for (const g of res.data?.items || [])
                if (g.chat_id)
                    items.push({ id: g.chat_id, name: g.name || g.chat_id, appId: config.appId });
            token = res.data?.has_more ? res.data.page_token : undefined;
            if (items.length > 5000)
                throw new ServiceUnavailableException('群列表过大，请联系管理员');
        } while (token);
        return items;
    }
    async assertGroup(chatId: string, appId: string) {
        const groups = await this.groups();
        const group = groups.find(g => g.id === chatId && g.appId === appId);
        if (!group)
            throw new ForbiddenException('机器人已退出目标群或机器人身份已变化');
        return group;
    }
    async send(chatId: string, appId: string, key: string, report: AutomationReport, detailPath: string) {
        const { client, config } = await this.client();
        if (config.appId !== appId)
            throw new ForbiddenException('后台机器人身份已变化');
        let content: string;
        try {
            content = reportCardText(report);
        }
        catch {
            throw new DeliveryRejected('完整汇总超出飞书卡片大小，请拆分任务');
        }
        const url = new URL(config.publicSiteUrl);
        url.pathname = '/admin/ai-automations';
        url.search = detailPath;
        const card = { config: { wide_screen_mode: true }, header: { title: { tag: 'plain_text', content: report.title } }, elements: [{ tag: 'markdown', content }, { tag: 'action', actions: [{ tag: 'button', text: { tag: 'plain_text', content: '登录查看完整报告' }, type: 'primary', url: url.toString() }] }] };
        const res = await client.im.message.create({ params: { receive_id_type: 'chat_id' }, data: { receive_id: chatId, msg_type: 'interactive', content: JSON.stringify(card), uuid: createHash('sha256').update(key).digest('hex').slice(0, 32) } });
        if (res.code !== 0)
            throw new DeliveryRejected('飞书明确拒绝发送，请检查消息权限和群状态');
        if (!res.data?.message_id)
            throw new Error('发送结果不确定');
        return res.data.message_id;
    }
}
