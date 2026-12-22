import { IsNotEmpty, IsString } from 'class-validator';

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
}
