import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { CompleteLocalExecutionDto } from './dto/complete-local-execution.dto';
import { CreateWorkflowRunDto } from './dto/create-workflow-run.dto';
import { HumanReviewDecisionDto } from './dto/human-review-decision.dto';
import { StageFeedbackDto } from './dto/stage-feedback.dto';
import { ReviewFeedbackDto, ReviewRunDto } from './dto/review-run.dto';
import { SubmitLocalDesignDto } from './dto/submit-local-design.dto';
import { StageManualEditDto } from './dto/stage-manual-edit.dto';
import { LocalLaunchService } from './local-launch.service';
import { WorkflowService } from './workflow.service';

@Controller('workflow-runs')
export class WorkflowController {
  constructor(
    private readonly workflowService: WorkflowService,
    private readonly localLaunchService: LocalLaunchService,
  ) {}

  @Post()
  create(@Body() dto: CreateWorkflowRunDto) {
    return this.workflowService.createWorkflowRun(dto);
  }

  @Get('providers')
  listProviders(@Req() req: { authSession?: { organization?: { id?: string } | null } }) {
    const organizationId = req.authSession?.organization?.id?.trim();
    if (!organizationId) {
      throw new BadRequestException('请先加入或选择组织后再使用在线 AI。');
    }
    return this.workflowService.listAiProviders(organizationId);
  }

  @Get()
  findAll(@Query() query: import('../common/pagination').PaginationQuery & { workspaceId?: string; projectId?: string; versionId?: string; excludeSuperseded?: string | boolean; activeOnly?: string | boolean; terminalOnly?: string | boolean; workItemId?: string; status?: string; runType?: string; q?: string } = {}) {
    return this.workflowService.findPage(query);
  }

  @Get(':id/artifacts/execution')
  async getExecutionArtifact(@Param('id') id: string, @Res({ passthrough: false }) res: any) {
    const html = await this.workflowService.readExecutionArtifactHtml(id);
    res.type('text/html; charset=utf-8').send(html);
  }

  @Get(':id/execution/local-handoff')
  getLocalHandoff(@Param('id') id: string) {
    return this.workflowService.getLocalHandoff(id);
  }

  @Get(':id/design-artifacts')
  listDesignArtifacts(@Param('id') id: string) {
    return this.workflowService.listWorkflowDesignArtifacts(id);
  }

  @Get(':id/design-artifacts/page')
  getDesignArtifactPageByQuery(
    @Param('id') id: string,
    @Query() query: { surfaceId?: unknown; pageId?: unknown },
  ) {
    const { surfaceId, pageId } = query;
    if (typeof surfaceId !== 'string' || !surfaceId.trim() || typeof pageId !== 'string' || !pageId.trim()) {
      throw new BadRequestException('请选择设计端与页面。');
    }
    // ZIP 内路径仅作为页面标识传递，避免反向代理解码斜杠后破坏路由。
    return this.workflowService.getWorkflowDesignArtifactPage(id, surfaceId, pageId);
  }

  @Get(':id/design-artifacts/:surfaceId/:pageId')
  getDesignArtifactPage(
    @Param('id') id: string,
    @Param('surfaceId') surfaceId: string,
    @Param('pageId') pageId: string,
  ) {
    return this.workflowService.getWorkflowDesignArtifactPage(
      id,
      surfaceId,
      pageId,
    );
  }

  @Get(':id/repositories')
  listRepositories(@Param('id') id: string, @Query() query: import('../common/pagination').PaginationQuery = {}) { return this.workflowService.listRepositoriesPage(id, query); }

  @Get(':id')
  findOne(@Param('id') id: string) {
    return this.workflowService.findDetail(id);
  }

  @Get(':id/history')
  history(@Param('id') id: string, @Query() query: import('../common/pagination').PaginationQuery = {}) {
    return this.workflowService.getHistoryPage(id, query);
  }

  @Get(':id/deletion-preview')
  deletionPreview(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.getWorkflowDeletionPreview(id, req.authSession);
  }

  @Delete(':id')
  remove(@Param('id') id: string, @Req() req: WorkflowRequest, @Query('terminate') terminate?: unknown) {
    if (!req.authSession) throw new UnauthorizedException('请先登录。');
    if (terminate !== undefined && terminate !== 'true' && terminate !== 'false') {
      throw new BadRequestException('terminate 只能为 true 或 false。');
    }
    return this.workflowService.deleteWorkflowRun(id, { actor: req.authSession, terminate: terminate === 'true' });
  }

  @Post(':id/rollback')
  rollbackToPreviousStage(@Param('id') id: string) {
    return this.workflowService.rollbackToPreviousStage(id);
  }

  @Post(':id/brainstorm/run')
  runBrainstorm(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.runBrainstorm(id, req.authSession);
  }

  @Post(':id/brainstorm/skip')
  skipBrainstorm(@Param('id') id: string) {
    return this.workflowService.skipBrainstorm(id);
  }

  @Post(':id/design/run')
  runDesign(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.runDesign(id, undefined, req.authSession);
  }

  @Post(':id/design/submit-local')
  submitLocalDesign(@Param('id') id: string, @Body() dto: SubmitLocalDesignDto, @Req() req: WorkflowRequest) {
    return this.workflowService.submitLocalDesign(id, dto, req.authSession);
  }

  @Post(':id/design/revise')
  reviseDesign(@Param('id') id: string, @Body() dto: StageFeedbackDto, @Req() req: WorkflowRequest) {
    return this.workflowService.runDesign(id, dto.feedback, req.authSession);
  }

  @Post(':id/design/confirm')
  confirmDesign(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.confirmDesign(id, req.authSession);
  }

  @Post(':id/design/reject')
  rejectDesign(@Param('id') id: string) {
    return this.workflowService.rejectDesign(id);
  }

  @Post(':id/design/skip')
  skipDesign(@Param('id') id: string) {
    return this.workflowService.skipDesign(id);
  }

  @Post(':id/spec-plan/run')
  runSpecPlan(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.runSpecPlan(id, undefined, req.authSession);
  }

  @Post(':id/spec-plan/revise')
  reviseSpecPlan(@Param('id') id: string, @Body() dto: StageFeedbackDto, @Req() req: WorkflowRequest) {
    return this.workflowService.runSpecPlan(id, dto.feedback, req.authSession);
  }

  @Patch(':id/spec-plan/manual-edit')
  manualEditSpecPlan(@Param('id') id: string, @Body() dto: StageManualEditDto) {
    return this.workflowService.manualEditSpecPlan(id, dto.output);
  }

  @Post(':id/spec-plan/confirm')
  confirmSpecPlan(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.confirmSpecPlan(id, req.authSession);
  }

  @Post(':id/spec-plan/reject')
  rejectSpecPlan(@Param('id') id: string, @Body() dto: StageFeedbackDto) {
    return this.workflowService.rejectSpecPlan(id, dto.feedback);
  }

  @Post(':id/execution/run')
  runExecution(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.runExecution(id, undefined, undefined, req.authSession);
  }

  @Post(':id/execution/claim-local')
  claimLocalExecution(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.claimLocalExecution(id, req.authSession);
  }

  @Post(':id/execution/local-launch-ticket')
  issueLocalLaunchTicket(@Param('id') id: string, @Req() req: WorkflowRequest) {
    if (!req.authSession?.user?.id) {
      throw new UnauthorizedException('Missing authenticated user.');
    }
    return this.localLaunchService.issueTicket(id, req.authSession);
  }

  @Post(':id/spec-plan/local-launch-ticket')
  issueSpecPlanLocalLaunchTicket(@Param('id') id: string, @Req() req: WorkflowRequest) {
    if (!req.authSession?.user?.id) {
      throw new UnauthorizedException('Missing authenticated user.');
    }
    return this.localLaunchService.issueTicket(id, req.authSession, { stage: 'SPEC_PLAN' });
  }

  @Post(':id/execution/complete-local')
  completeLocalExecution(
    @Param('id') id: string,
    @Body() dto: CompleteLocalExecutionDto,
    @Req() req: WorkflowRequest,
  ) {
    return this.workflowService.completeLocalExecution(id, dto, req.authSession);
  }

  @Post(':id/execution/cancel-local')
  cancelLocalExecution(@Param('id') id: string) {
    return this.workflowService.cancelLocalExecution(id);
  }

  @Post(':id/execution/revise')
  reviseExecution(@Param('id') id: string, @Body() dto: StageFeedbackDto, @Req() req: WorkflowRequest) {
    return this.workflowService.runExecution(id, dto.feedback, undefined, req.authSession);
  }

  @Post(':id/review-findings/:findingId/fix')
  fixReviewFinding(@Param('id') id: string, @Param('findingId') findingId: string, @Req() req: WorkflowRequest) {
    return this.workflowService.fixReviewFinding(id, findingId, req.authSession);
  }

  @Post(':id/git/publish')
  publishGitChanges(@Param('id') id: string) {
    return this.workflowService.publishGitChanges(id);
  }

  @Patch(':id/execution/manual-edit')
  manualEditExecution(@Param('id') id: string, @Body() dto: StageManualEditDto) {
    return this.workflowService.manualEditExecution(id, dto.output);
  }

  @Post(':id/review/run')
  runReview(@Param('id') id: string, @Body() dto: ReviewRunDto, @Req() req: WorkflowRequest) {
    return this.workflowService.runReview(id, undefined, req.authSession, dto?.aiProvider);
  }

  @Post(':id/review/skip')
  skipReview(@Param('id') id: string, @Req() req: WorkflowRequest) {
    return this.workflowService.skipReview(id, req.authSession);
  }

  @Post(':id/review/revise')
  reviseReview(@Param('id') id: string, @Body() dto: ReviewFeedbackDto, @Req() req: WorkflowRequest) {
    return this.workflowService.runReview(id, dto.feedback, req.authSession, dto.aiProvider);
  }

  @Patch(':id/review/manual-edit')
  manualEditReview(@Param('id') id: string, @Body() dto: StageManualEditDto) {
    return this.workflowService.manualEditReview(id, dto.output);
  }

  @Post(':id/human-review/decision')
  decideHumanReview(
    @Param('id') id: string,
    @Body() dto: HumanReviewDecisionDto,
    @Req() req: WorkflowRequest,
  ) {
    return this.workflowService.decideHumanReview(id, dto.decision, req.authSession);
  }
}

type WorkflowRequest = {
  authSession?: {
    user: {
      id: string;
      displayName: string;
    };
    organization?: {
      id?: string | null;
      providerOrganizationId?: string | null;
      name?: string | null;
    } | null;
  };
};
