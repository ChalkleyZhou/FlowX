import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NotificationsModule } from '../notifications/notifications.module';
import { PrismaModule } from '../prisma/prisma.module';
import { YunxiaoWebhooksController } from '../yunxiao-webhooks/yunxiao-webhooks.controller';
import { YunxiaoWebhooksService } from '../yunxiao-webhooks/yunxiao-webhooks.service';
import { BuiltInPluginRegistry } from './plugin.registry';
import { YunxiaoPlugin } from './yunxiao.plugin';
import { ExternalIntegrationsService } from './external-integrations.service';
import { PluginsController } from './plugins.controller';
import { YunxiaoMembersService } from './yunxiao-members.service';
import { WorkItemsModule } from '../work-items/work-items.module';
import { ReviewArtifactsModule } from '../review-artifacts/review-artifacts.module';

@Module({
  imports: [ConfigModule, PrismaModule, NotificationsModule, WorkItemsModule, ReviewArtifactsModule],
  controllers: [PluginsController, YunxiaoWebhooksController],
  providers: [
    BuiltInPluginRegistry,
    ExternalIntegrationsService,
    YunxiaoPlugin,
    YunxiaoWebhooksService,
    YunxiaoMembersService,
  ],
  exports: [ExternalIntegrationsService],
})
export class PluginsModule implements OnModuleInit {
  constructor(
    private readonly registry: BuiltInPluginRegistry,
    private readonly yunxiaoPlugin: YunxiaoPlugin,
  ) {}

  onModuleInit() {
    this.registry.register(this.yunxiaoPlugin);
  }
}
