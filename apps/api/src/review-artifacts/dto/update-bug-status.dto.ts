import { IsDateString, IsIn, IsOptional } from 'class-validator';

export class UpdateBugStatusDto {
  @IsIn(['OPEN', 'CONFIRMED', 'FIXING', 'FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'])
  status!: string;

  @IsOptional()
  @IsDateString()
  updatedAt?: string;
}
