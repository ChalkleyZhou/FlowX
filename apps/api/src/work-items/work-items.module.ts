import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReviewArtifactsModule } from '../review-artifacts/review-artifacts.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { WorkItemsController } from './work-items.controller';
import { WorkItemsService } from './work-items.service';
import { WorkItemInsightService } from './work-item-insight.service';

@Module({ imports: [AiModule, NotificationsModule, ReviewArtifactsModule, WorkflowModule], controllers: [WorkItemsController], providers: [WorkItemsService, WorkItemInsightService], exports: [WorkItemsService, WorkItemInsightService] })
export class WorkItemsModule {}
