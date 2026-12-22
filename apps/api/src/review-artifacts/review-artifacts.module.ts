import { Module } from '@nestjs/common';
import { WorkflowModule } from '../workflow/workflow.module';
import { ArtifactsModule } from '../artifacts/artifacts.module';
import { AiModule } from '../ai/ai.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { ReviewArtifactsController } from './review-artifacts.controller';
import { ReviewArtifactsService } from './review-artifacts.service';

@Module({
  imports: [WorkflowModule, ArtifactsModule, AiModule, NotificationsModule],
  controllers: [ReviewArtifactsController],
  providers: [ReviewArtifactsService],
  exports: [ReviewArtifactsService],
})
export class ReviewArtifactsModule {}
