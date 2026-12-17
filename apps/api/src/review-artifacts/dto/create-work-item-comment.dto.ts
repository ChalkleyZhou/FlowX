import { IsNotEmpty, IsString } from 'class-validator';

export class CreateWorkItemCommentDto {
  @IsString()
  @IsNotEmpty()
  content!: string;
}
