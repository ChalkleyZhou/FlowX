import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { AuthModule } from '../auth/auth.module';
import { EdgeModule } from '../edge/edge.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ProjectsModule } from '../projects/projects.module';
import { QualityModule } from '../quality/quality.module';
import { WorkItemsModule } from '../work-items/work-items.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { DingTalkRobotAiService } from './dingtalk-robot-ai.service';
import { DingTalkRobotCardService } from './dingtalk-robot-card.service';
import { DingTalkRobotIdentityService } from './dingtalk-robot-identity.service';
import { DingTalkRobotQueryService } from './dingtalk-robot-query.service';
import { DingTalkRobotStreamService } from './dingtalk-robot-stream.service';
import { DingTalkRobotService } from './dingtalk-robot.service';

@Module({
  imports: [AiModule, AuthModule, EdgeModule, NotificationsModule, ProjectsModule, QualityModule, WorkItemsModule, WorkspacesModule],
  providers: [DingTalkRobotIdentityService, DingTalkRobotAiService, DingTalkRobotCardService, DingTalkRobotQueryService, DingTalkRobotService, DingTalkRobotStreamService],
})
export class DingTalkRobotModule {}
