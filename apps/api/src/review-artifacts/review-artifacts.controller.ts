import { Body, Controller, Delete, Get, Header, Param, Patch, Post, Put, Query, Req, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ConvertToBugDto } from './dto/convert-to-bug.dto';
import { CreateBugDto } from './dto/create-bug.dto';
import { StartBugFixWorkflowDto } from './dto/start-bug-fix-workflow.dto';
import { ConvertToIssueDto } from './dto/convert-to-issue.dto';
import { UpdateBugDto } from './dto/update-bug.dto';
import { UpdateBugStatusDto } from './dto/update-bug-status.dto';
import { CreateWorkItemCommentDto } from './dto/create-work-item-comment.dto';
import { UpdateWorkItemCommentDto } from './dto/update-work-item-comment.dto';
import { CreateBugAttachmentUploadDto } from './dto/create-bug-attachment-upload.dto';
import { AssistBugDto } from './dto/assist-bug.dto';
import { UpdateReviewFindingDto } from './dto/update-review-finding.dto';
import { ReviewArtifactsService, type BugListFilterQuery } from './review-artifacts.service';

type BugRequest = { authSession?: { user?: { id?: string; displayName?: string }; organization?: { id?: string | null } | null } };

@Controller()
export class ReviewArtifactsController {
  constructor(private readonly reviewArtifactsService: ReviewArtifactsService) {}

  @Get('workflow-runs/:workflowRunId/review-findings')
  getWorkflowRunReviewFindings(@Param('workflowRunId') workflowRunId: string, @Query() query: import('../common/pagination').PaginationQuery = {}) {
    return this.reviewArtifactsService.getWorkflowRunReviewFindingsPage(workflowRunId, query);
  }

  @Post('review-reports/:reviewReportId/findings/sync')
  syncReviewFindings(@Param('reviewReportId') reviewReportId: string) {
    return this.reviewArtifactsService.syncReviewFindings(reviewReportId);
  }

  @Patch('review-findings/:id')
  updateReviewFinding(@Param('id') id: string, @Body() dto: UpdateReviewFindingDto) {
    return this.reviewArtifactsService.updateReviewFinding(id, dto);
  }

  @Post('review-findings/:id/accept')
  acceptReviewFinding(@Param('id') id: string) {
    return this.reviewArtifactsService.acceptReviewFinding(id);
  }

  @Post('review-findings/:id/dismiss')
  dismissReviewFinding(@Param('id') id: string) {
    return this.reviewArtifactsService.dismissReviewFinding(id);
  }

  @Post('review-findings/:id/convert-to-work-item')
  convertToIssue(
    @Param('id') id: string,
    @Body() dto: ConvertToIssueDto,
    @Req() request: { user?: { id?: string } },
  ) {
    return this.reviewArtifactsService.convertReviewFindingToIssue(id, dto, request.user?.id ?? null);
  }

  @Post('review-findings/:id/convert-to-bug')
  convertToBug(
    @Param('id') id: string,
    @Body() dto: ConvertToBugDto,
    @Req() request: { user?: { id?: string } },
  ) {
    return this.reviewArtifactsService.convertReviewFindingToBug(id, dto, request.user?.id ?? null);
  }

  @Post('bugs')
  createBug(
    @Body() dto: CreateBugDto,
    @Req() request: { user?: { id?: string } },
  ) {
    return this.reviewArtifactsService.createBug(dto, request.user?.id ?? null);
  }

  @Post('bugs/assist')
  assistBug(@Body() dto: AssistBugDto, @Req() request: { authSession?: { user?: { id?: string; displayName?: string }; organization?: { id?: string | null } | null } }) {
    return this.reviewArtifactsService.assistBug(
      dto,
      request.authSession?.organization?.id ?? null,
      request.authSession?.user?.id ?? null,
      request.authSession?.user?.displayName ?? null,
    );
  }

  @Post('bugs/:id/organize')
  organizeBug(@Param('id') id: string, @Body() dto: AssistBugDto, @Req() request: { authSession?: { user?: { id?: string; displayName?: string }; organization?: { id?: string | null } | null } }) {
    return this.reviewArtifactsService.organizeBug(
      id,
      dto,
      request.authSession?.organization?.id ?? null,
      request.authSession?.user?.id ?? null,
      request.authSession?.user?.displayName ?? null,
    );
  }

  @Post('bugs/:id/fix-workflow')
  startBugFixWorkflow(
    @Param('id') id: string,
    @Body() dto: StartBugFixWorkflowDto,
    @Req() request: { authSession?: Parameters<ReviewArtifactsService['startBugFixWorkflow']>[2] },
  ) {
    return this.reviewArtifactsService.startBugFixWorkflow(id, dto, request.authSession);
  }

  @Get('bugs')
  getBugs(@Query() query: import('../common/pagination').PaginationQuery & BugListFilterQuery = {}) {
    return this.reviewArtifactsService.getBugsPage(query);
  }

  // 必须先于 bugs/:id 注册。
  @Get('bugs/export')
  exportBugs(@Query() query: BugListFilterQuery = {}) {
    return this.reviewArtifactsService.exportBugs(query);
  }

  @Get('bugs/:id/screenshots/:screenshotId')
  @Header('Cache-Control', 'private, max-age=3600')
  async getBugScreenshot(@Param('id') id: string, @Param('screenshotId') screenshotId: string) {
    const file = await this.reviewArtifactsService.getBugScreenshotFile(id, screenshotId);
    return new StreamableFile(file.buffer, {
      type: file.contentType,
      disposition: `inline; filename="${encodeURIComponent(file.fileName)}"`,
    });
  }

  @Get('bugs/:id')
  async getBug(@Param('id') id: string, @Req() request?: BugRequest) {
    return this.reviewArtifactsService.withDeletePermission(await this.reviewArtifactsService.getBug(id), request?.authSession);
  }

  @Patch('bugs/:id')
  async updateBug(@Param('id') id: string, @Body() dto: UpdateBugDto, @Req() request: BugRequest) {
    return this.reviewArtifactsService.withDeletePermission(await this.reviewArtifactsService.updateBug(id, dto, request.authSession?.user), request.authSession);
  }

  @Patch('bugs/:id/status')
  async updateBugStatus(
    @Param('id') id: string,
    @Body() dto: UpdateBugStatusDto,
    @Req() request: BugRequest,
  ) {
    return this.reviewArtifactsService.withDeletePermission(await this.reviewArtifactsService.updateBugStatus(id, dto, request.authSession?.user), request.authSession);
  }

  @Get('bugs/:id/comments')
  getBugComments(@Param('id') id: string) {
    return this.reviewArtifactsService.getBugComments(id);
  }

  @Post('bugs/:id/comments')
  createBugComment(@Param('id') id: string, @Body() dto: CreateWorkItemCommentDto, @Req() request: { user?: { id?: string; displayName?: string } }) {
    return this.reviewArtifactsService.createBugComment(id, dto, request.user?.id ?? null, request.user?.displayName ?? '未记录');
  }

  @Patch('bugs/:id/comments/:commentId')
  updateBugComment(@Param('id') id: string, @Param('commentId') commentId: string, @Body() dto: UpdateWorkItemCommentDto, @Req() request: { user?: { id?: string } }) {
    return this.reviewArtifactsService.updateBugComment(id, commentId, dto, request.user?.id ?? null);
  }

  @Delete('bugs/:id/comments/:commentId')
  deleteBugComment(@Param('id') id: string, @Param('commentId') commentId: string, @Req() request: { user?: { id?: string } }) {
    return this.reviewArtifactsService.deleteBugComment(id, commentId, request.user?.id ?? null);
  }

  @Get('bugs/:id/attachments')
  getBugAttachments(@Param('id') id: string) {
    return this.reviewArtifactsService.getBugAttachments(id);
  }

  @Post('bugs/:id/attachments')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024, files: 1 } }))
  uploadBugAttachment(@Param('id') id: string, @UploadedFile() file: { buffer: Buffer; originalname: string; mimetype: string; size: number } | undefined, @Req() request: { user?: { id?: string } }) {
    return this.reviewArtifactsService.uploadBugAttachment(id, file, request.user?.id ?? null);
  }

  @Post('bugs/:id/attachments/uploads')
  createBugAttachmentUpload(@Param('id') id: string, @Body() dto: CreateBugAttachmentUploadDto, @Req() request: { user?: { id?: string } }) {
    return this.reviewArtifactsService.createBugAttachmentUpload(id, dto, request.user?.id ?? null);
  }

  @Put('bugs/:id/attachments/uploads/:uploadId/chunks/:chunkIndex')
  uploadBugAttachmentChunk(
    @Param('id') id: string,
    @Param('uploadId') uploadId: string,
    @Param('chunkIndex') chunkIndex: string,
    @Req() request: { user?: { id?: string }; rawBody?: Buffer; body?: unknown },
  ) {
    const content = Buffer.isBuffer(request.rawBody)
      ? request.rawBody
      : Buffer.isBuffer(request.body)
        ? request.body
        : undefined;
    return this.reviewArtifactsService.uploadBugAttachmentChunk(id, uploadId, chunkIndex, content, request.user?.id ?? null);
  }

  @Post('bugs/:id/attachments/uploads/:uploadId/complete')
  completeBugAttachmentUpload(@Param('id') id: string, @Param('uploadId') uploadId: string, @Req() request: { user?: { id?: string } }) {
    return this.reviewArtifactsService.completeBugAttachmentUpload(id, uploadId, request.user?.id ?? null);
  }

  @Get('bugs/:id/attachments/:attachmentId')
  async getBugAttachment(@Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    const file = await this.reviewArtifactsService.getBugAttachmentFile(id, attachmentId);
    return new StreamableFile(file.buffer, { type: file.contentType, disposition: `attachment; filename="${encodeURIComponent(file.fileName)}"` });
  }

  @Delete('bugs/:id/attachments/:attachmentId')
  deleteBugAttachment(@Param('id') id: string, @Param('attachmentId') attachmentId: string) {
    return this.reviewArtifactsService.deleteBugAttachment(id, attachmentId);
  }
}
