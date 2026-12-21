import { IsArray, IsOptional, IsString, MaxLength } from 'class-validator';

export class AssistBugDto {
  @IsString()
  @MaxLength(10000)
  description!: string;

  @IsArray()
  @IsOptional()
  @IsString({ each: true })
  attachmentNames?: string[];

  @IsString()
  @IsOptional()
  aiProvider?: string;
}
