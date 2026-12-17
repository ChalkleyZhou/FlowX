import { Module } from '@nestjs/common';
import { WorkflowModule } from '../workflow/workflow.module';
import { ArtifactsModule } from '../artifacts/artifacts.module';
import { ReviewArtifactsController } from './review-artifacts.controller';
import { ReviewArtifactsService } from './review-artifacts.service';

@Module({
  imports: [WorkflowModule, ArtifactsModule],
  controllers: [ReviewArtifactsController],
  providers: [ReviewArtifactsService],
  exports: [ReviewArtifactsService],
})
export class ReviewArtifactsModule {}
