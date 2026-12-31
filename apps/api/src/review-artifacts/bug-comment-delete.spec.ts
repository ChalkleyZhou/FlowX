import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { ReviewArtifactsController } from './review-artifacts.controller';
import { ReviewArtifactsService } from './review-artifacts.service';

const directory = mkdtempSync(join(tmpdir(), 'flowx-comment-delete-'));
const url = `file:${join(directory, 'test.db')}`;
const prisma = new PrismaClient({ datasources: { db: { url } } });
const bugs = new ReviewArtifactsController(new ReviewArtifactsService(prisma as never, {} as never));
let org: string, otherOrg: string, projectId: string, workspaceId: string, bugId: string;
let author: string, bugOwner: string, admin: string, subAdmin: string, outsider: string;
const auth = (id: string, organizationId = org) => ({ authSession: { user: { id, displayName: '同名' }, organization: { id: organizationId } } });
const user = async (displayName: string, role = 'member', organizationId = org) =>
  (await prisma.user.create({ data: { displayName, memberships: { create: { organizationId, role } } } })).id;
const item = async (kind = 'BUG') =>
  (await prisma.workItem.create({ data: { kind, title: '工作项', projectId, workspaceId, createdByUserId: bugOwner, ownerUserId: bugOwner } })).id;
const comment = (userId = author) => bugs.createBugComment(bugId, { content: '进展' }, auth(userId));
const canDelete = async (id: string, req: Parameters<ReviewArtifactsController['getBugComments']>[1]) =>
  (await bugs.getBugComments(bugId, req)).find(entry => entry.id === id)?.canDelete;
const deletedAt = async (id: string) => (await prisma.workItemComment.findUniqueOrThrow({ where: { id } })).deletedAt;

beforeAll(async () => {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const env = { ...process.env, DATABASE_URL: url };
  const sql = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty', '--to-schema-datamodel', resolve('../../prisma/schema.prisma'), '--script'], { env, encoding: 'utf8' });
  execFileSync(process.execPath, [cli, 'db', 'execute', '--url', url, '--stdin'], { env, input: sql });
  org = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'comment', name: '测试' } })).id;
  otherOrg = (await prisma.organization.create({ data: { provider: 'test', providerOrganizationId: 'other', name: '其他' } })).id;
  workspaceId = (await prisma.workspace.create({ data: { name: '工作区', organizationId: org } })).id;
  projectId = (await prisma.project.create({ data: { name: '项目', workspaceId } })).id;
  author = await user('同名');
  bugOwner = await user('同名');
  admin = await user('主管理员', 'admin');
  subAdmin = await user('子管理员', 'sub_admin');
  outsider = await user('外部管理员', 'admin', otherOrg);
  bugId = await item();
}, 30_000);
afterAll(async () => { await prisma.$disconnect(); rmSync(directory, { recursive: true, force: true }); });

it.each([['评论作者', () => author], ['主管理员', () => admin], ['子管理员', () => subAdmin]])('%s 可以删除评论', async (_label, actor) => {
  const created = await comment();
  expect(created).toMatchObject({ createdByUserId: author, createdByName: '同名', canDelete: true });
  expect(await canDelete(created.id, auth(actor()))).toBe(true);
  const before = await prisma.workItem.findUniqueOrThrow({ where: { id: bugId } });
  await expect(bugs.deleteBugComment(bugId, created.id, auth(actor()))).resolves.toEqual({ ok: true });
  expect(await deletedAt(created.id)).not.toBeNull();
  expect(await canDelete(created.id, auth(actor()))).toBeUndefined();
  expect((await prisma.workItem.findUniqueOrThrow({ where: { id: bugId } })).updatedAt).toEqual(before.updatedAt);
  await expect(bugs.deleteBugComment(bugId, created.id, auth(actor()))).rejects.toMatchObject({ status: 404 });
});

it('缺陷创建者兼负责人且与作者同名也不能删除他人评论', async () => {
  const { id } = await comment();
  expect(await canDelete(id, auth(bugOwner))).toBe(false);
  await expect(bugs.deleteBugComment(bugId, id, auth(bugOwner))).rejects.toMatchObject({ status: 403, message: '只有评论作者或组织管理员可以删除评论。' });
  expect(await deletedAt(id)).toBeNull();
});

it('没有作者 ID 的评论只有管理员可以删除', async () => {
  const { id } = await prisma.workItemComment.create({ data: { workItemId: bugId, content: '历史', createdByName: '同名' } });
  expect(await canDelete(id, auth(author))).toBe(false);
  await expect(bugs.deleteBugComment(bugId, id, auth(author))).rejects.toMatchObject({ status: 403 });
  await expect(bugs.deleteBugComment(bugId, id, auth(subAdmin))).resolves.toEqual({ ok: true });
});

it('缺少身份、跨组织或已离开组织时拒绝删除', async () => {
  const { id } = await comment();
  for (const req of [{}, { authSession: { organization: { id: org } } }, auth(outsider, otherOrg), { authSession: { user: { id: outsider } } }]) {
    expect(await canDelete(id, req)).toBe(false);
    await expect(bugs.deleteBugComment(bugId, id, req)).rejects.toMatchObject({ status: 403 });
  }
  const left = await user('已离开');
  const orphan = await comment(left);
  await prisma.userOrganization.deleteMany({ where: { userId: left } });
  await expect(bugs.deleteBugComment(bugId, orphan.id, auth(left))).rejects.toMatchObject({ status: 403 });
  expect(await deletedAt(id)).toBeNull();
});

it('评论必须属于路径中的缺陷', async () => {
  const { id } = await comment();
  await expect(bugs.deleteBugComment(await item(), id, auth(admin))).rejects.toMatchObject({ status: 404 });
  const requirementId = await item('REQUIREMENT');
  const other = await prisma.workItemComment.create({ data: { workItemId: requirementId, content: '需求', createdByName: '同名' } });
  await expect(bugs.deleteBugComment(requirementId, other.id, auth(admin))).rejects.toMatchObject({ status: 404 });
  expect(await deletedAt(id)).toBeNull();
});

it('编辑仍限作者，响应保留删除权限', async () => {
  const { id } = await comment();
  await expect(bugs.updateBugComment(bugId, id, { content: '改' }, auth(admin))).rejects.toMatchObject({ status: 403 });
  await expect(bugs.updateBugComment(bugId, id, { content: '改' }, auth(author))).resolves.toMatchObject({ content: '改', canDelete: true });
});
