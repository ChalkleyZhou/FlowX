import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ReviewArtifactsController } from '../review-artifacts/review-artifacts.controller';
import { ReviewArtifactsService } from '../review-artifacts/review-artifacts.service';
import { WorkItemsController } from './work-items.controller';
import { WorkItemsService } from './work-items.service';

const directory = mkdtempSync(join(tmpdir(), 'flowx-work-item-creator-'));
const url = `file:${join(directory, 'test.db')}`;
const prisma = new PrismaClient({ datasources: { db: { url } } });
const bugs = new ReviewArtifactsController(new ReviewArtifactsService(prisma as never, {} as never));
const workItems = new WorkItemsController(new WorkItemsService(prisma as never, {} as never));
let org: string, projectId: string, workspaceId: string, versionId: string, creatorId: string, reporterId: string;
const auth = () => ({ authSession: { user: { id: creatorId, displayName: '创建人' }, organization: { id: org } } }) as never;

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql });
  org = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'creator', name: '测试' } })).id;
  workspaceId = (await prisma.workspace.create({ data: { name: '工作区', organizationId: org } })).id;
  const project = await prisma.project.create({ data: { name: '项目', workspaceId, versions: { create: { name: 'v1' } } }, include: { versions: true } });
  projectId = project.id;
  versionId = project.versions[0].id;
  creatorId = (await prisma.user.create({ data: { displayName: '创建人', memberships: { create: { organizationId: org } } } })).id;
  reporterId = (await prisma.user.create({ data: { displayName: '报告人', memberships: { create: { organizationId: org } } } })).id;
}, 30_000);
afterAll(async () => { await prisma.$disconnect(); rmSync(directory, { recursive: true, force: true }); });

describe.each(['REQUIREMENT', 'ISSUE', 'BUG'] as const)('%s 创建者', kind => {
  it('通用创建、详情和更新接口返回一致的创建者', async () => {
    const created = await workItems.create(projectId, versionId, { kind, title: '工作项' } as never, auth());
    expect(created).toMatchObject({ createdByUserId: creatorId, creatorName: '创建人' });
    expect(await workItems.findOne(created.id, auth())).toMatchObject({ creatorName: '创建人', createdAt: created.createdAt });
    const updated = await workItems.update(created.id, { title: '已修改' } as never, auth());
    expect(updated).toMatchObject({ title: '已修改', creatorName: '创建人', createdAt: created.createdAt });
  });

  it('依次取记录的名称、创建用户和报告人，缺失时返回 null', async () => {
    const resolveName = async (data: { createdByName?: string; createdByUserId?: string; reportedByUserId?: string }) => {
      const item = await prisma.workItem.create({ data: { kind, title: '历史数据', projectId, workspaceId, ...data } });
      const detail = await workItems.findOne(item.id, auth());
      if (kind === 'BUG') expect((await bugs.getBug(item.id)).creatorName).toBe(detail.creatorName);
      return detail.creatorName;
    };
    expect(await resolveName({ createdByName: ' 快照 ', createdByUserId: creatorId, reportedByUserId: reporterId })).toBe('快照');
    expect(await resolveName({ createdByName: ' ', createdByUserId: creatorId, reportedByUserId: reporterId })).toBe('创建人');
    expect(await resolveName({ createdByUserId: 'deleted-user', reportedByUserId: reporterId })).toBe('报告人');
    expect(await resolveName({ createdByUserId: 'deleted-user' })).toBeNull();
    expect(await resolveName({})).toBeNull();
  });
});

it('缺陷专属详情、编辑和状态切换接口返回创建者', async () => {
  const created = await bugs.createBug({ workspaceId, projectId, title: '缺陷', description: '描述' } as never, { user: { id: reporterId } });
  expect(await bugs.getBug(created.id)).toMatchObject({ reportedByUserId: reporterId, creatorName: '报告人' });
  expect(await bugs.updateBug(created.id, { title: '已修改' } as never, auth())).toMatchObject({ title: '已修改', creatorName: '报告人' });
  expect(await bugs.updateBugStatus(created.id, { status: 'CONFIRMED' } as never, auth())).toMatchObject({ status: 'CONFIRMED', creatorName: '报告人' });
});

it('无权访问时不返回创建者', async () => {
  const item = await prisma.workItem.create({ data: { title: '受限', projectId, workspaceId, createdByUserId: creatorId } });
  await expect(workItems.findOne(item.id, { authSession: { organization: { id: 'other' } } } as never)).rejects.toMatchObject({ status: 403 });
});
