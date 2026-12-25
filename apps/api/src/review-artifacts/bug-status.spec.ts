import 'reflect-metadata';
import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { UpdateBugDto } from './dto/update-bug.dto';
import { UpdateBugStatusDto } from './dto/update-bug-status.dto';

describe('缺陷状态请求校验', () => {
  const pipe = new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true });

  it.each([
    { path: '/bugs/:id/status', metatype: UpdateBugStatusDto },
    { path: '/bugs/:id', metatype: UpdateBugDto },
  ])('$path 允许复现中并拒绝无效状态', async ({ metatype }) => {
    const metadata = { type: 'body' as const, metatype };
    const payload = { status: 'REPRODUCING', updatedAt: '2026-12-25T00:00:00.000Z' };
    await expect(pipe.transform(payload, metadata)).resolves.toMatchObject(payload);
    await expect(pipe.transform({ ...payload, status: 'INVALID' }, metadata)).rejects.toBeInstanceOf(BadRequestException);
  });
});
