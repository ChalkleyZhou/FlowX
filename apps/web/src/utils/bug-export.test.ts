import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import type { BugExportItem } from '../types';
import { createBugExportFields } from './bug-export';
import { buildListExportFileName, buildListExportWorkbook, defaultListExportFieldIds } from './list-export';

const bug: BugExportItem = {
  id: 'bug-1', displayCode: 'BUG-001', title: '=SUM(1,1)', description: '描述', status: 'FIXED', severity: 'CRITICAL', priority: 'HIGH',
  branchName: 'main', expectedBehavior: '预期', actualBehavior: '实际', reproductionSteps: ['打开', '提交'], resolution: '已处理',
  remark: '云效编号：A-1', sourceUrl: 'https://example.com/a', creatorName: '创建人',
  createdAt: new Date(2026, 11, 29, 9, 5, 3).toISOString(), updatedAt: new Date(2026, 11, 29, 10, 0, 0).toISOString(),
  labels: [{ id: 'l1', name: '前端', color: 'BLUE' }, { id: 'l2', name: '登录', color: 'BLUE' }],
  project: { id: 'p1', name: 'FlowX' }, workspace: { id: 'w1', name: '研发' }, version: { id: 'v1', name: 'v1.0' },
  ownerUser: { id: 'u1', displayName: '负责人甲' },
  members: [
    { role: 'VERIFIER', user: { id: 'u2', displayName: '验证乙' } },
    { role: 'PARTICIPANT', user: { id: 'u3', displayName: '参与丙' } },
    { role: 'PARTICIPANT', user: { id: 'u4', displayName: '参与丁' } },
  ],
  workflowRun: { id: 'run-1', status: 'COMPLETED' }, fixWorkflowRun: null,
};

function readRows(workbook: XLSX.WorkBook) {
  const parsed = XLSX.read(XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }), { type: 'array' });
  const sheet = parsed.Sheets[parsed.SheetNames[0]];
  return { sheet, rows: XLSX.utils.sheet_to_json<string[]>(sheet, { header: 1, defval: '' }) };
}

describe('缺陷导出', () => {
  const fields = createBugExportFields('https://flowx.example.com');

  it('默认只选择列表当前显示的列', () => {
    const ids = defaultListExportFieldIds(fields, new Set(['description', 'workspace']));
    expect(ids).toContain('displayCode');
    expect(ids).toContain('title');
    expect(ids).toContain('verifier');
    expect(ids).toContain('updatedAt');
    expect(defaultListExportFieldIds(fields, new Set(['updatedAt']))).not.toContain('updatedAt');
    expect(ids).not.toContain('description');
    expect(ids).not.toContain('workspace');
    expect(ids).not.toContain('participants');
  });

  it('按字段定义顺序生成 Excel，并使用中文状态和成员名称', () => {
    const { sheet, rows } = readRows(buildListExportWorkbook('缺陷', [bug], fields, fields.map(field => field.id).reverse()));
    expect(rows[0]).toEqual(fields.map(field => field.label));
    const row = Object.fromEntries(rows[0].map((header, index) => [header, rows[1][index]]));
    expect(row).toMatchObject({
      编号: 'BUG-001', 标题: '=SUM(1,1)', 状态: '已修复', 严重级别: '严重', 优先级: '高', 标签: '前端、登录',
      发布版本: 'v1.0', 负责人: '负责人甲', 验证者: '验证乙', 工作区: '研发', 创建时间: '2026-12-29 09:05:03',
      来源工作流: 'https://flowx.example.com/workflow-runs/run-1', 所属项目: 'FlowX', 参与人: '参与丙、参与丁',
      创建者: '创建人', 更新时间: '2026-12-29 10:00:00', 分支: 'main', 预期行为: '预期', 实际行为: '实际',
      复现步骤: '1. 打开\n2. 提交', 处理结论: '已处理', 备注: '云效编号：A-1', 外部来源链接: 'https://example.com/a',
      修复工作流: '', 缺陷链接: 'https://flowx.example.com/bugs/bug-1',
    });
    expect(sheet.B2.f).toBeUndefined();
  });

  it('空值留空，超长文本截断到 Excel 单元格上限', () => {
    const empty: BugExportItem = { ...bug, severity: null, version: null, ownerUser: null, members: [], reproductionSteps: null, description: 'x'.repeat(40000) };
    const { rows } = readRows(buildListExportWorkbook('缺陷', [empty], fields, ['description', 'severity', 'version', 'owner', 'reproductionSteps']));
    expect(rows[0]).toEqual(['缺陷描述', '严重级别', '发布版本', '负责人', '复现步骤']);
    expect(rows[1][0]).toHaveLength(32767);
    expect(rows[1].slice(1)).toEqual(['', '', '', '']);
  });

  it('文件名包含项目、对象和日期并去除非法字符', () => {
    expect(buildListExportFileName('A/B:项目', '缺陷', new Date(2026, 11, 29))).toBe('A_B_项目-缺陷-20261229.xlsx');
    expect(buildListExportFileName(undefined, '缺陷', new Date(2026, 11, 29))).toBe('FlowX-缺陷-20261229.xlsx');
  });
});
