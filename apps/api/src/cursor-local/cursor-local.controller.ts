import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { CursorLocalService } from './cursor-local.service';
import { StartLocalChatDto } from './dto/start-local-chat.dto';

@Controller('cursor-local')
export class CursorLocalController {
  constructor(private readonly cursorLocalService: CursorLocalService) {}

  @Get('tasks')
  listTasks(@Query() query: import('../common/pagination').PaginationQuery & { workspaceId?: string; projectId?: string; versionId?: string; planningStatus?: string; priority?: string; q?: string }, @Req() req: CursorLocalRequest) {
    return this.cursorLocalService.listTasks({ ...query, session: req.authSession });
  }
  @Get('workflow-position')
  listWorkflowPositions(@Query() query: import('../common/pagination').PaginationQuery & { workspaceId?: string; workflowRunId?: string; q?: string }, @Req() req: CursorLocalRequest) { return this.cursorLocalService.listWorkflowPositions({ ...query, session: req.authSession }); }
  @Get('opendesign-tasks')
  listOpenDesignTasks(@Query() query: import('../common/pagination').PaginationQuery & { workspaceId?: string; q?: string }, @Req() req: CursorLocalRequest) { return this.cursorLocalService.listOpenDesignTasks({ ...query, session: req.authSession }); }

  @Post('handoff')
  startHandoff(@Body() dto: StartLocalChatDto, @Req() req: CursorLocalRequest) {
    return this.cursorLocalService.startHandoff(dto, req.authSession);
  }

  @Get('execution-items/:executionItemId/context')
  getTaskContext(@Param('executionItemId') executionItemId: string, @Req() req: CursorLocalRequest) {
    return this.cursorLocalService.getTaskContext(executionItemId, req.authSession);
  }
}

type CursorLocalRequest = {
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
