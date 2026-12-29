import { IsArray, IsBoolean, IsIn, IsOptional, IsString } from 'class-validator';

export class StartBugFixWorkflowDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  repositoryIds?: string[];

  @IsOptional()
  @IsString()
  @IsIn(['codex', 'cursor'])
  aiProvider?: string;

  /** 兼容旧客户端保留；缺陷工作流统一停在待执行阶段。 */
  @IsOptional()
  @IsBoolean()
  autoStart?: boolean;
}
