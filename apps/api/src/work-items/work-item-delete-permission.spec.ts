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

const directory = mkdtempSync(join(tmpdir(), 'flowx-work-item-delete-'));
const url = `file:${join(directory, 'test.db')}`;
const prisma = new PrismaClient({ datasources: { db: { url } } });
const service = new WorkItemsService(prisma as never, {} as never);
const bugs = new ReviewArtifactsController(new ReviewArtifactsService(prisma as never, {} as never));
const workItems = new WorkItemsController(service);
let org: string, otherOrg: string, projectId: string, workspaceId: string, versionId: string;
let creator: string, member: string, admin: string, subAdmin: string, outsider: string;
const auth = (id: string, organizationId = org) => ({ authSession: { user: { id, displayName: '用户' }, organization: { id: organizationId } } });
const user = async (displayName: string, role = 'member', organizationId = org) =>
  (await prisma.user.create({ data: { displayName, memberships: { create: { organizationId, role } } } })).id;

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql });
  org = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'delete', name: '测试' } })).id;
  otherOrg = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'other', name: '其他' } })).id;
  workspaceId = (await prisma.workspace.create({ data: { name: '工作区', organizationId: org } })).id;
  const project = await prisma.project.create({ data: { name: '项目', workspaceId, versions: { create: { name: 'v1' } } }, include: { versions: true } });
  projectId = project.id;
  versionId = project.versions[0].id;
  creator = await user('同名');
  member = await user('同名');
  admin = await user('主管理员', 'admin');
  subAdmin = await user('子管理员', 'sub_admin');
  outsider = await user('外部管理员', 'admin', otherOrg);
}, 30_000);
afterAll(async () => { await prisma.$disconnect(); rmSync(directory, { recursive: true, force: true }); });

async function expectPermission(id: string, kind: string, userId: string, allowed: boolean) {
  const req = auth(userId);
  expect((await workItems.findOne(id, req)).canDelete).toBe(allowed);
  expect((await workItems.update(id, { title: '已修改' } as never, req)).canDelete).toBe(allowed);
  expect((await workItems.listGlobal({ pageSize: 100 } as never, req)).items.find(item => item.id === id)?.canDelete).toBe(allowed);
  expect((await workItems.list(projectId, versionId, { pageSize: 100 } as never, req)).items.find(item => item.id === id)?.canDelete).toBe(allowed);
  if (kind === 'BUG') {
    expect((await bugs.getBug(id, req)).canDelete).toBe(allowed);
    expect((await bugs.updateBug(id, { title: '再修改' } as never, req)).canDelete).toBe(allowed);
    expect((await bugs.updateBugStatus(id, { status: 'CONFIRMED' } as never, req)).canDelete).toBe(allowed);
  }
}

async function expectDenied(id: string, req: Parameters<WorkItemsController['remove']>[1]) {
  await expect(workItems.remove(id, req)).rejects.toMatchObject({ status: 403 });
  expect(await prisma.workItem.findUnique({ where: { id } })).not.toBeNull();
}

describe.each(['REQUIREMENT', 'ISSUE', 'BUG'] as const)('%s 删除权限', kind => {
  const create = () => workItems.create(projectId, versionId, { kind, title: '工作项', ownerUserId: member } as never, auth(creator));

  it.each([['创建者', () => creator], ['主管理员', () => admin], ['子管理员', () => subAdmin]])('%s 可以删除', async (_label, actor) => {
    const item = await create();
    expect(item.canDelete).toBe(true);
    await expectPermission(item.id, kind, actor(), true);
    await expect(workItems.remove(item.id, auth(actor()))).resolves.toMatchObject({ id: item.id });
  });

  it('普通成员即使是负责人或与创建者同名也不能删除', async () => {
    const item = await create();
    await expectPermission(item.id, kind, member, false);
    await expectDenied(item.id, auth(member));
    await expect(workItems.remove(item.id, auth(member))).rejects.toThrow('只有创建者或组织管理员可以删除工作项。');
  });

  it('没有创建者 ID 时只有管理员可以删除', async () => {
    const item = await prisma.workItem.create({ data: { kind, title: '历史数据', projectId, workspaceId, versionId, createdByName: '同名' } });
    await expectPermission(item.id, kind, creator, false);
    await expectDenied(item.id, auth(creator));
    await expect(workItems.remove(item.id, auth(subAdmin))).resolves.toMatchObject({ id: item.id });
  });

  it('缺少创建用户时以报告人为创建者，两者都有时以创建用户为准', async () => {
    const reported = await prisma.workItem.create({ data: { kind, title: '报告', projectId, workspaceId, versionId, reportedByUserId: creator } });
    await expect(workItems.remove(reported.id, auth(creator))).resolves.toMatchObject({ id: reported.id });
    const both = await prisma.workItem.create({ data: { kind, title: '两者', projectId, workspaceId, versionId, createdByUserId: creator, reportedByUserId: member } });
    await expectDenied(both.id, auth(member));
  });

  it('缺少身份、跨组织或已离开组织时拒绝删除', async () => {
    const item = await create();
    await expectDenied(item.id, {});
    await expectDenied(item.id, { authSession: { organization: { id: org } } });
    await expectDenied(item.id, auth(outsider, otherOrg));
    await expectDenied(item.id, { authSession: { user: { id: outsider } } });
    if (kind === 'BUG') expect((await bugs.getBug(item.id, auth(outsider, otherOrg))).canDelete).toBe(false);
  });
});

it('缺陷专属入口创建的缺陷可由创建者删除', async () => {
  const created = await bugs.createBug({ workspaceId, projectId, title: '缺陷', description: '描述' } as never, { user: { id: creator } });
  expect((await bugs.getBug(created.id, auth(creator))).canDelete).toBe(true);
  await expect(workItems.remove(created.id, auth(creator))).resolves.toMatchObject({ id: created.id });
});

it('通用创建入口返回删除权限', async () => {
  expect((await workItems.createGlobal({ kind: 'ISSUE', title: '问题', projectId, versionId } as never, auth(creator))).canDelete).toBe(true);
});
