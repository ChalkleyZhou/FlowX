import { IsNotEmpty, IsString } from 'class-validator';

export class UpdateWorkItemCommentDto {
  @IsString()
  @IsNotEmpty()
  content!: string;
}
