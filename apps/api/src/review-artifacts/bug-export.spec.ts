import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { RequestMethod } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ReviewArtifactsController } from './review-artifacts.controller';
import { ReviewArtifactsService } from './review-artifacts.service';

const directory = mkdtempSync(join(tmpdir(), 'flowx-bug-export-'));
const url = `file:${join(directory, 'test.db')}`;
const prisma = new PrismaClient({ datasources: { db: { url } } });
const service = new ReviewArtifactsService(prisma as never, {} as never);
let projectId: string, workspaceId: string, versionId: string, reporterId: string, creatorId: string;

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql });
  const org = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'bug-export', name: '测试' } })).id;
  workspaceId = (await prisma.workspace.create({ data: { name: '工作区', organizationId: org } })).id;
  const project = await prisma.project.create({ data: { name: '项目', workspaceId, versions: { create: { name: 'v1' } } }, include: { versions: true } });
  projectId = project.id;
  versionId = project.versions[0].id;
  reporterId = (await prisma.user.create({ data: { displayName: '报告人', memberships: { create: { organizationId: org } } } })).id;
  creatorId = (await prisma.user.create({ data: { displayName: '创建人', memberships: { create: { organizationId: org } } } })).id;
  const label = await prisma.projectLabel.create({ data: { projectId, name: '前端', nameKey: '前端' } });
  for (let index = 0; index < 25; index += 1) {
    await prisma.workItem.create({ data: {
      kind: 'BUG', status: 'OPEN', title: `缺陷${String(index).padStart(2, '0')}`, projectId, workspaceId, versionId,
      createdAt: new Date(Date.UTC(2026, 0, index + 1)),
      ...(index === 0 ? {
        reportedByUserId: reporterId, ownerUserId: creatorId, remark: '备注', sourceUrl: 'https://example.com/1',
        reproductionSteps: ['第一步'], labels: { create: { labelId: label.id } },
        members: { create: [{ userId: reporterId, role: 'VERIFIER' }, { userId: creatorId, role: 'PARTICIPANT' }] },
      } : {}),
      ...(index === 1 ? { createdByUserId: creatorId } : {}),
    } });
  }
  await prisma.workItem.create({ data: { kind: 'BUG', status: 'CLOSED', title: '已关闭', projectId, workspaceId } });
  await prisma.workItem.create({ data: { kind: 'REQUIREMENT', status: 'OPEN', title: '需求', projectId, workspaceId } });
}, 30_000);
afterAll(async () => { await prisma.$disconnect(); rmSync(directory, { recursive: true, force: true }); });

describe('缺陷导出', () => {
  it('按列表筛选和排序返回全部分页的缺陷', async () => {
    const query = { projectId, status: 'OPEN', sortBy: 'title', sortOrder: 'asc' };
    const result = await service.exportBugs(query);
    const page = await service.getBugsPage({ ...query, pageSize: 100 });
    expect(result.total).toBe(25);
    expect(result.items.map(item => item.id)).toEqual(page.items.map(item => item.id));
  });

  it('返回参与人、验证者、标签和创建者', async () => {
    const { items } = await service.exportBugs({ projectId, status: 'OPEN', sortBy: 'title', sortOrder: 'asc' });
    expect(items[0]).toMatchObject({
      creatorName: '报告人', remark: '备注', sourceUrl: 'https://example.com/1', reproductionSteps: ['第一步'],
      project: { name: '项目' }, workspace: { name: '工作区' }, version: { name: 'v1' }, ownerUser: { displayName: '创建人' },
      labels: [{ name: '前端' }],
    });
    expect(items[0].members).toEqual(expect.arrayContaining([
      { role: 'VERIFIER', user: { id: reporterId, displayName: '报告人' } },
      { role: 'PARTICIPANT', user: { id: creatorId, displayName: '创建人' } },
    ]));
    expect(items[1].creatorName).toBe('创建人');
    expect(items[2].creatorName).toBeNull();
    expect(items[0]).not.toHaveProperty('screenshots');
  });

  it('缺少项目时拒绝导出', async () => {
    await expect(service.exportBugs({})).rejects.toMatchObject({ status: 400 });
  });

  it('超过 10000 条时拒绝导出', async () => {
    const findMany = vi.fn();
    const limited = new ReviewArtifactsService({ workItem: { count: vi.fn().mockResolvedValue(10001), findMany } } as never, {} as never);
    await expect(limited.exportBugs({ projectId })).rejects.toThrow('10000');
    expect(findMany).not.toHaveBeenCalled();
  });

  it('导出路由先于缺陷详情路由注册', async () => {
    const proto = ReviewArtifactsController.prototype as unknown as Record<string, object>;
    const paths = Object.getOwnPropertyNames(proto)
      .filter(name => name !== 'constructor' && Reflect.getMetadata(METHOD_METADATA, proto[name]) === RequestMethod.GET)
      .map(name => Reflect.getMetadata(PATH_METADATA, proto[name]) as string);
    expect(paths).toContain('bugs/export');
    expect(paths.indexOf('bugs/export')).toBeLessThan(paths.indexOf('bugs/:id'));
    const exportBugs = vi.fn();
    new ReviewArtifactsController({ exportBugs } as never).exportBugs({ projectId: 'p' });
    expect(exportBugs).toHaveBeenCalledWith({ projectId: 'p' });
  });
});
