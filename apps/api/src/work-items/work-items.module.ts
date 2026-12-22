import { Module } from '@nestjs/common';
import { AiModule } from '../ai/ai.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReviewArtifactsModule } from '../review-artifacts/review-artifacts.module';
import { WorkflowModule } from '../workflow/workflow.module';
import { WorkItemsController } from './work-items.controller';
import { WorkItemsService } from './work-items.service';

@Module({ imports: [AiModule, NotificationsModule, ReviewArtifactsModule, WorkflowModule], controllers: [WorkItemsController], providers: [WorkItemsService], exports: [WorkItemsService] })
export class WorkItemsModule {}
