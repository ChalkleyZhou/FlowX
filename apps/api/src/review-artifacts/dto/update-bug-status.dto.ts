import { IsDateString, IsIn, IsOptional } from 'class-validator';

export const BUG_STATUSES = ['OPEN', 'CONFIRMED', 'REPRODUCING', 'FIXING', 'FIXED', 'VERIFIED', 'CLOSED', 'WONT_FIX'] as const;

export class UpdateBugStatusDto {
  @IsIn(BUG_STATUSES)
  status!: string;

  @IsOptional()
  @IsDateString()
  updatedAt?: string;
}
