import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { DingTalkNotificationService } from './dingtalk-notification.service';
import { WorkItemChangeNotificationService } from './work-item-change-notification.service';

@Module({
  imports: [PrismaModule],
  providers: [DingTalkNotificationService, WorkItemChangeNotificationService],
  exports: [DingTalkNotificationService, WorkItemChangeNotificationService],
})
export class NotificationsModule {}
