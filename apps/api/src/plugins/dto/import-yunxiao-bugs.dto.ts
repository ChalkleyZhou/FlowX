import { IsDateString, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class ImportYunxiaoBugsDto {
  @IsString()
  @IsNotEmpty()
  yunxiaoProjectId!: string;

  @IsString()
  @IsNotEmpty()
  projectId!: string;

  @IsString()
  @IsNotEmpty()
  versionId!: string;

  @IsOptional()
  @IsDateString()
  createdAfter?: string;
}
