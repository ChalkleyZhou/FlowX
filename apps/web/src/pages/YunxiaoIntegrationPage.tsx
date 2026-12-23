import { useEffect, useState } from 'react';
import { Download, PlugZap, RefreshCw, Save, Trash2, Users } from 'lucide-react';
import { useAuth } from '../auth';
import { useListPage } from '../hooks/use-list-page';
import { ListPagination } from '../components/ListPagination';
import { ResizableListColumnSettingsSlot, ResizableListTable, ResizableListTableCell, ResizableListTableHeaderRow, ResizableListWorkspace, type ResizableListColumn } from '../components/ResizableListTable';
import { PagedSelect } from '../components/PagedSelect';
import { api } from '../api';
import { PageHeader } from '../components/PageHeader';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { useToast } from '../components/ui/toast';
import { useConfirm } from '../components/ConfirmDialog';
import type {
  ProjectVersionSummary,
  YunxiaoIntegrationStatus,
  YunxiaoProjectMember,
} from '../types';

const UNMAPPED_VALUE = '__unmapped__';
const yunxiaoMemberColumns: ResizableListColumn[] = [
  { id: 'member', label: '云效成员', defaultWidth: 160, minWidth: 112 },
  { id: 'memberId', label: '组织成员 ID', defaultWidth: 160, minWidth: 120 },
  { id: 'userId', label: '云效 userId', defaultWidth: 160, minWidth: 120 },
  { id: 'aliyunId', label: '阿里云 ID', defaultWidth: 160, minWidth: 120 },
  { id: 'role', label: '角色', defaultWidth: 120, minWidth: 88 },
  { id: 'flowxUser', label: 'FlowX 用户', defaultWidth: 288, minWidth: 180 },
  { id: 'actions', label: '操作', defaultWidth: 112, minWidth: 96, sticky: true },
];
const yunxiaoUnmatchedColumns: ResizableListColumn[] = [
  { id: 'name', label: '云效人员', defaultWidth: 160, minWidth: 112 },
  { id: 'yunxiaoId', label: '云效 ID', defaultWidth: 160, minWidth: 120 },
  { id: 'role', label: '角色', defaultWidth: 140, minWidth: 96 },
  { id: 'project', label: '项目', defaultWidth: 140, minWidth: 96 },
  { id: 'reason', label: '原因', defaultWidth: 200, minWidth: 120 },
  { id: 'lastSeen', label: '最近发现', defaultWidth: 180, minWidth: 140 },
];

function getMemberKey(member: YunxiaoProjectMember) {
  return member.aliyunAccountId ?? member.userId ?? member.memberId ?? member.displayName;
}

export function YunxiaoIntegrationPage() {
  const { session } = useAuth();
  const toast = useToast();
  const confirm = useConfirm();
  const [status, setStatus] = useState<YunxiaoIntegrationStatus | null>(null);
  const [yunxiaoOrganizationIdentifier, setYunxiaoOrganizationIdentifier] = useState('');
  const unmatchedPage = useListPage(api.getYunxiaoUnmatchedRecipients,{}, {pageKey:'unmatchedPage'});
  const unmatchedRecipients = unmatchedPage.items;
  const [projectId, setProjectId] = useState('');
  const [projectMembers, setProjectMembers] = useState<YunxiaoProjectMember[]>([]);
  const [mappingDrafts, setMappingDrafts] = useState<Record<string, string>>({});
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [clearingUnmatched, setClearingUnmatched] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [targetProjectId, setTargetProjectId] = useState('');
  const [targetProjectName, setTargetProjectName] = useState('');
  const [targetVersionId, setTargetVersionId] = useState('');
  const [targetVersionName, setTargetVersionName] = useState('');
  const [createdAfter, setCreatedAfter] = useState('2026-10-01');
  const [importingBugs, setImportingBugs] = useState(false);
  const [importDiagnostics, setImportDiagnostics] = useState<{
    cloudFetchedCount: number;
    cloudEligibleCount: number;
    cloudExcludedByTimeCount: number;
    cloudExcludedByStatusCount: number;
    cloudMissingCreatedAtCount: number;
    cloudDescriptionCount: number;
    cloudDescriptionSampleLengths: number[];
    importedCount: number;
    skippedCount: number;
  } | null>(null);
  const isAdmin = session?.organization?.role === 'admin' || session?.organization?.role === 'sub_admin';

  useEffect(() => {
    let cancelled = false;
    api.getYunxiaoIntegration()
      .then((result) => {
        if (!cancelled) {
          setStatus(result);
          setYunxiaoOrganizationIdentifier(result.yunxiaoOrganizationIdentifier ?? '');
        }
      })
      .catch((error) => {
        if (!cancelled) {
          toast.error(error instanceof Error ? error.message : '加载云效集成状态失败');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [toast]);

  const refreshUnmatchedRecipients = unmatchedPage.refresh;

  async function clearUnmatchedRecipients() {
    if (!isAdmin || unmatchedRecipients.length === 0) {
      return;
    }
    const confirmed = await confirm({
      description: '确认清空当前组织全部未匹配人员记录吗？清空后不可恢复。',
      confirmLabel: '清空记录',
      destructive: true,
    });
    if (!confirmed) {
      return;
    }
    setClearingUnmatched(true);
    try {
      const result = await api.clearYunxiaoUnmatchedRecipients();
      unmatchedPage.refresh();
      toast.success(`已清空 ${result.deletedCount} 条未匹配人员记录`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '清空未匹配人员记录失败');
    } finally {
      setClearingUnmatched(false);
    }
  }

  async function loadProjectMembers(nextProjectId = projectId) {
    const normalizedProjectId = nextProjectId.trim();
    if (!normalizedProjectId) {
      toast.error('请填写云效项目 ID');
      return;
    }
    setLoadingMembers(true);
    try {
      const result = await api.getYunxiaoProjectMembers(normalizedProjectId);
      setProjectId(normalizedProjectId);
      setProjectMembers(result.members);
      setMemberSearch('');
      setMappingDrafts(Object.fromEntries(
        result.members.map((member) => [getMemberKey(member), member.flowxUserId ?? UNMAPPED_VALUE]),
      ));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '加载云效项目成员失败');
    } finally {
      setLoadingMembers(false);
    }
  }

  const normalizedMemberSearch = memberSearch.trim().toLocaleLowerCase();
  const visibleProjectMembers = normalizedMemberSearch
    ? projectMembers.filter((member) => [member.displayName, member.displayRealName, member.userId, member.identifier]
      .filter((value): value is string => Boolean(value))
      .some((value) => value.toLocaleLowerCase().includes(normalizedMemberSearch)))
    : projectMembers;

  async function saveMemberMapping(member: YunxiaoProjectMember) {
    if (!isAdmin) {
      return;
    }
    setSaving(true);
    try {
      const memberKey = getMemberKey(member);
      const flowxUserId = mappingDrafts[memberKey] === UNMAPPED_VALUE
        ? null
        : mappingDrafts[memberKey] ?? null;
      await api.updateYunxiaoMemberMapping({
        yunxiaoMemberId: member.memberId,
        yunxiaoUserId: member.userId,
        aliyunAccountId: member.aliyunAccountId,
        yunxiaoUserIdentifier: member.identifier ?? undefined,
        yunxiaoDisplayName: member.displayName,
        flowxUserId,
      });
      setProjectMembers((current) => current.map((item) => getMemberKey(item) === memberKey
        ? { ...item, flowxUserId }
        : item));
      await refreshUnmatchedRecipients();
      toast.success(flowxUserId ? '云效成员关联已保存' : '云效成员关联已解除');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存云效成员关联失败');
    } finally {
      setSaving(false);
    }
  }

  async function toggleEnabled() {
    if (!status || !isAdmin) {
      return;
    }
    setSaving(true);
    try {
      setStatus(await api.updateYunxiaoIntegration({ enabled: !status.enabled }));
      toast.success(status.enabled ? '云效集成已停用' : '云效集成已启用');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新云效集成失败');
    } finally {
      setSaving(false);
    }
  }

  async function saveOrganizationBinding() {
    if (!status || !isAdmin) {
      return;
    }
    setSaving(true);
    try {
      setStatus(await api.updateYunxiaoIntegration({
        enabled: status.enabled,
        yunxiaoOrganizationIdentifier: yunxiaoOrganizationIdentifier.trim() || null,
      }));
      toast.success('云效组织绑定已保存');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '保存云效组织绑定失败');
    } finally {
      setSaving(false);
    }
  }

  async function importYunxiaoBugs() {
    if (!isAdmin) return;
    const normalizedYunxiaoProjectId = projectId.trim();
    if (!normalizedYunxiaoProjectId || !targetProjectId || !targetVersionId) {
      toast.error('请填写云效项目 ID，并选择 FlowX 项目和版本');
      return;
    }
    setImportingBugs(true);
    try {
      const result = await api.importYunxiaoBugs({
        yunxiaoProjectId: normalizedYunxiaoProjectId,
        projectId: targetProjectId,
        versionId: targetVersionId,
        createdAfter,
      });
      setImportDiagnostics({
        cloudFetchedCount: result.cloudFetchedCount ?? result.fetchedCount,
        cloudEligibleCount: result.cloudEligibleCount ?? result.fetchedCount,
        cloudExcludedByTimeCount: result.cloudExcludedByTimeCount ?? 0,
        cloudExcludedByStatusCount: result.cloudExcludedByStatusCount ?? 0,
        cloudMissingCreatedAtCount: result.cloudMissingCreatedAtCount ?? 0,
        cloudDescriptionCount: result.cloudDescriptionCount ?? 0,
        cloudDescriptionSampleLengths: result.cloudDescriptionSampleLengths ?? [],
        importedCount: result.importedCount,
        skippedCount: result.skippedCount,
      });
      toast.success(`云效 Bug 导入完成：新增 ${result.importedCount} 条，跳过 ${result.skippedCount} 条`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '导入云效 Bug 失败');
    } finally {
      setImportingBugs(false);
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Integration"
        title="云效集成"
        description="接收云效工作项通知，并按云效成员 ID 发送钉钉工作通知。"
        icon={PlugZap}
      />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center justify-between gap-4">
            <span>云效 Webhook</span>
            <span className={status?.enabled ? 'text-sm font-medium text-success' : 'text-sm font-medium text-muted-foreground'}>
              {status?.enabled ? '已启用' : '已停用'}
            </span>
          </CardTitle>
          <CardDescription>
            停用后不会处理新的云效通知，已有配置和历史记录会保留。
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {loading ? (
            <p className="text-sm text-muted-foreground">正在加载...</p>
          ) : status ? (
            <>
              <label className="flex items-start gap-3 rounded-md border border-border p-4">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-border accent-primary"
                  checked={status.enabled}
                  disabled={saving || !isAdmin}
                  onChange={() => void toggleEnabled()}
                />
                <span className="space-y-1">
                  <span className="block text-sm font-medium">启用云效通知</span>
                  <span className="block text-sm text-muted-foreground">
                    {isAdmin ? '管理员可以随时切换。' : '只有组织管理员可以修改。'}
                  </span>
                </span>
              </label>
              <div className="grid gap-3 text-sm md:grid-cols-2">
                <div className="rounded-md bg-muted p-3">
                  <div className="text-muted-foreground">服务配置</div>
                  <div className="mt-1 font-medium">
                    {status.configured ? 'Webhook Secret 已配置' : 'Webhook Secret 未配置'}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {status.openApiConfigured ? '云效 API 已配置' : '云效 API 未配置'}
                  </div>
                </div>
                <div className="rounded-md bg-muted p-3">
                  <div className="text-muted-foreground">Webhook 地址</div>
                  <code className="mt-1 block break-all font-mono text-xs">{status.webhookPath}</code>
                </div>
              </div>
              <div className="space-y-2">
                <label htmlFor="yunxiao-organization-identifier" className="text-sm font-medium">
                  云效组织 ID
                </label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    id="yunxiao-organization-identifier"
                    value={yunxiaoOrganizationIdentifier}
                    onChange={(event) => setYunxiaoOrganizationIdentifier(event.target.value)}
                    placeholder="organizationIdentifier"
                    disabled={saving || !isAdmin}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void saveOrganizationBinding()}
                    disabled={saving || !isAdmin}
                  >
                    <Save size={16} />
                    保存绑定
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">
                  填写云效 Webhook Body 中的 organizationIdentifier，只匹配当前 FlowX 组织的成员。
                </p>
              </div>
              <ResizableListWorkspace>
              <div className="space-y-3 border-t border-border pt-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div>
                    <h3 className="text-sm font-semibold">云效项目成员关联</h3>
                    <p className="text-sm text-muted-foreground">
                      加载项目成员后按姓名筛选，再关联对应的 FlowX 用户。
                    </p>
                  </div>
                  <ResizableListColumnSettingsSlot />
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    value={projectId}
                    onChange={(event) => setProjectId(event.target.value)}
                    placeholder="输入云效项目 ID，例如 spaceIdentifier"
                    disabled={loadingMembers || saving}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void loadProjectMembers()}
                    disabled={loadingMembers || saving}
                  >
                    <Users size={16} />
                    {loadingMembers ? '查询中...' : '查询成员'}
                  </Button>
                </div>
                {projectMembers.length > 0 ? (
                  <Input
                    value={memberSearch}
                    onChange={(event) => setMemberSearch(event.target.value)}
                    placeholder="按姓名搜索云效成员"
                    aria-label="搜索云效成员"
                    disabled={loadingMembers || saving}
                  />
                ) : null}
                {projectMembers.length > 0 ? (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <ResizableListTable storageKey="yunxiao-members" columns={yunxiaoMemberColumns} className="text-left">
                      <ResizableListTableHeaderRow className="bg-muted" />
                      <tbody>
                        {visibleProjectMembers.map((member) => (
                          <tr key={getMemberKey(member)} className="border-t border-border align-top">
                            <ResizableListTableCell columnId="member" className="font-medium">{member.displayName}</ResizableListTableCell>
                            <ResizableListTableCell columnId="memberId" className="font-mono text-xs">{member.memberId ?? '-'}</ResizableListTableCell>
                            <ResizableListTableCell columnId="userId" className="font-mono text-xs">{member.userId ?? '-'}</ResizableListTableCell>
                            <ResizableListTableCell columnId="aliyunId" className="font-mono text-xs">{member.aliyunAccountId ?? '-'}</ResizableListTableCell>
                            <ResizableListTableCell columnId="role">{member.roleName ?? '-'}</ResizableListTableCell>
                            <ResizableListTableCell columnId="flowxUser">
                              <PagedSelect value={mappingDrafts[getMemberKey(member)] === UNMAPPED_VALUE ? '' : mappingDrafts[getMemberKey(member)] ?? ''}
                                onValueChange={value => setMappingDrafts(current => ({...current,[getMemberKey(member)]:value || UNMAPPED_VALUE}))}
                                selectedLabel={member.flowxUserDisplayName ?? undefined}
                                label="选择关联的 FlowX 用户" placeholder="未关联" allowClear emptyLabel="未关联" disabled={saving || !isAdmin}
                                loadPage={async query => {const result = await api.getOrganizationMembers(query);return {...result,items:result.items.map(item => ({id:item.id,name:item.displayName}))};}} />
                            </ResizableListTableCell>
                            <ResizableListTableCell columnId="actions">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => void saveMemberMapping(member)}
                                disabled={saving || !isAdmin}
                                title="保存关联"
                              >
                                <Save size={16} />
                                保存
                              </Button>
                            </ResizableListTableCell>
                          </tr>
                        ))}
                      </tbody>
                    </ResizableListTable>
                    {visibleProjectMembers.length === 0 ? (
                      <p className="p-4 text-sm text-muted-foreground">没有匹配的云效成员。</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">输入项目 ID 后加载全部成员。</p>
                )}
              </div>
              </ResizableListWorkspace>
              <div className="space-y-3 border-t border-border pt-5">
                <div>
                  <h3 className="text-sm font-semibold">导入云效 Bug</h3>
                  <p className="text-sm text-muted-foreground">
                    从指定云效项目导入全部未归档、未关闭的 Bug。重复导入会自动跳过已有来源记录。
                  </p>
                </div>
                <Input
                  value={projectId}
                  onChange={(event) => setProjectId(event.target.value)}
                  placeholder="输入云效项目 ID，例如 spaceIdentifier"
                  disabled={importingBugs || saving || !isAdmin}
                  aria-label="导入云效 Bug 的云效项目 ID"
                />
                <div className="space-y-1">
                  <label htmlFor="yunxiao-bug-created-after" className="text-sm font-medium">
                    创建时间起点（含当天）
                  </label>
                  <Input
                    id="yunxiao-bug-created-after"
                    type="date"
                    value={createdAfter}
                    onChange={(event) => setCreatedAfter(event.target.value)}
                    disabled={importingBugs || saving || !isAdmin}
                  />
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <PagedSelect
                    value={targetProjectId}
                    selectedLabel={targetProjectName}
                    label="选择 FlowX 项目"
                    placeholder="选择目标项目"
                    disabled={importingBugs || saving || !isAdmin}
                    scopeKey="yunxiao-import-project"
                    loadPage={async query => {
                      const result = await api.getProjects(query);
                      return { ...result, items: result.items.map(item => ({ id: item.id, name: item.name })) };
                    }}
                    onValueChange={value => {
                      setTargetProjectId(value);
                      setTargetProjectName('');
                      setTargetVersionId('');
                      setTargetVersionName('');
                    }}
                  />
                  <PagedSelect
                    value={targetVersionId}
                    selectedLabel={targetVersionName}
                    label="选择 FlowX 版本"
                    placeholder={targetProjectId ? '选择目标版本' : '请先选择项目'}
                    disabled={importingBugs || saving || !isAdmin || !targetProjectId}
                    scopeKey={`yunxiao-import-version:${targetProjectId}`}
                    loadPage={async query => {
                      const result = await api.listProjectVersions(targetProjectId, query);
                      return { ...result, items: result.items.map((item: ProjectVersionSummary) => ({ id: item.id, name: item.name })) };
                    }}
                    onValueChange={value => {
                      setTargetVersionId(value);
                      setTargetVersionName('');
                    }}
                  />
                </div>
                <Button
                  type="button"
                  onClick={() => void importYunxiaoBugs()}
                  disabled={importingBugs || saving || !isAdmin || !projectId.trim() || !targetProjectId || !targetVersionId}
                >
                  <Download size={16} />
                  {importingBugs ? '导入中...' : '导入未关闭 Bug'}
                </Button>
                {importDiagnostics ? (
                  <div className="rounded-md bg-muted p-3 text-sm text-muted-foreground">
                    云效返回 {importDiagnostics.cloudFetchedCount} 条，符合时间和状态条件 {importDiagnostics.cloudEligibleCount} 条，
                    时间排除 {importDiagnostics.cloudExcludedByTimeCount} 条，状态排除 {importDiagnostics.cloudExcludedByStatusCount} 条，
                    缺少创建时间 {importDiagnostics.cloudMissingCreatedAtCount} 条。新增 {importDiagnostics.importedCount} 条，跳过 {importDiagnostics.skippedCount} 条。
                    云效描述非空 {importDiagnostics.cloudDescriptionCount} 条，长度样本 [{importDiagnostics.cloudDescriptionSampleLengths.join('、')}]
                  </div>
                ) : null}
                {!isAdmin ? <p className="text-sm text-muted-foreground">只有组织管理员可以导入云效 Bug。</p> : null}
              </div>
              <ResizableListWorkspace>
              <div className="space-y-3 border-t border-border pt-5">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="text-sm font-semibold">未匹配人员</h3>
                    <p className="text-sm text-muted-foreground">
                      按页查看无法通过云效 ID 找到钉钉用户的记录。
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <ResizableListColumnSettingsSlot />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void refreshUnmatchedRecipients()}
                    >
                      <RefreshCw size={16} />
                      刷新
                    </Button>
                    {isAdmin ? (
                      <Button
                        type="button"
                        variant="destructive"
                        onClick={() => void clearUnmatchedRecipients()}
                        disabled={clearingUnmatched || unmatchedRecipients.length === 0}
                        title="清空未匹配记录"
                      >
                        <Trash2 size={16} />
                        清空记录
                      </Button>
                    ) : null}
                  </div>
                </div>
                {unmatchedRecipients.length === 0 ? (
                  <p className="text-sm text-muted-foreground">暂无未匹配人员。</p>
                ) : (
                  <div className="overflow-x-auto rounded-md border border-border">
                    <ResizableListTable storageKey="yunxiao-unmatched" columns={yunxiaoUnmatchedColumns} className="text-left">
                      <ResizableListTableHeaderRow className="bg-muted" />
                      <tbody>
                        {unmatchedRecipients.map((recipient) => (
                          <tr key={recipient.id} className="border-t border-border align-top">
                            <ResizableListTableCell columnId="name" className="font-medium">{recipient.yunxiaoDisplayName}</ResizableListTableCell>
                            <ResizableListTableCell columnId="yunxiaoId" className="font-mono text-xs">{recipient.yunxiaoUserIdentifier ?? '-'}</ResizableListTableCell>
                            <ResizableListTableCell columnId="role">{recipient.roles.join('、')}</ResizableListTableCell>
                            <ResizableListTableCell columnId="project" className="font-mono text-xs">{recipient.projectId ?? '-'}</ResizableListTableCell>
                            <ResizableListTableCell columnId="reason" className="text-muted-foreground">{recipient.reason ?? recipient.status}</ResizableListTableCell>
                            <ResizableListTableCell columnId="lastSeen" className="text-muted-foreground">
                              {new Date(recipient.lastSeenAt).toLocaleString('zh-CN')}
                            </ResizableListTableCell>
                          </tr>
                        ))}
                      </tbody>
                    </ResizableListTable>
                  </div>
                )}
                {unmatchedPage.error ? <p role="alert">{unmatchedPage.error}</p> : null}
                <ListPagination {...unmatchedPage} label="未匹配人员分页" />
              </div>
              </ResizableListWorkspace>
            </>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}
