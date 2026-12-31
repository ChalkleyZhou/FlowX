import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getConfigPath, loadConfig, saveConfig } from './config.js';
import { parseSetupTargets, resolveSkillInstallPaths, runSetup } from './setup.js';

const homes: string[] = [];
const originalApiBaseUrl = process.env.FLOWX_API_BASE_URL;

function makeHome(): string {
  const home = mkdtempSync(join(tmpdir(), 'flowx-setup-'));
  homes.push(home);
  return home;
}

beforeEach(() => {
  delete process.env.FLOWX_API_BASE_URL;
});

afterEach(() => {
  while (homes.length > 0) {
    const home = homes.pop();
    if (home) {
      rmSync(home, { recursive: true, force: true });
    }
  }
  if (originalApiBaseUrl === undefined) {
    delete process.env.FLOWX_API_BASE_URL;
  } else {
    process.env.FLOWX_API_BASE_URL = originalApiBaseUrl;
  }
});

describe('flowx-local setup', () => {
  it('defaults targets to cursor,codex,od,workbuddy,antigravity', () => {
    expect(parseSetupTargets()).toEqual(['cursor', 'codex', 'od', 'workbuddy', 'antigravity']);
    expect(parseSetupTargets('')).toEqual(['cursor', 'codex', 'od', 'workbuddy', 'antigravity']);
  });

  it('parses comma-separated targets and rejects unknown ones', () => {
    expect(parseSetupTargets('cursor,workbuddy')).toEqual(['cursor', 'workbuddy']);
    expect(parseSetupTargets('antigravity')).toEqual(['antigravity']);
    expect(() => parseSetupTargets('vscode')).toThrow(/Unknown setup target/);
  });

  it('resolves user-level skill paths (od is independent from cursor)', () => {
    expect(resolveSkillInstallPaths('cursor', '/tmp/home')).toEqual([
      '/tmp/home/.cursor/skills/flowx-product-prd/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('od', '/tmp/home')).toEqual([
      '/tmp/home/.agents/skills/flowx-product-prd/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('codex', '/tmp/home')).toEqual([
      '/tmp/home/.agents/skills/flowx-product-prd/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('cursor', '/tmp/home', 'flowx-intake-requirement')).toEqual([
      '/tmp/home/.cursor/skills/flowx-intake-requirement/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('workbuddy', '/tmp/home')).toEqual([
      '/tmp/home/.workbuddy/skills/flowx-product-prd/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('workbuddy', '/tmp/home', 'flowx-intake-requirement')).toEqual([
      '/tmp/home/.workbuddy/skills/flowx-intake-requirement/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('antigravity', '/tmp/home')).toEqual([
      '/tmp/home/.gemini/config/skills/flowx-product-prd/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('antigravity', '/tmp/home', 'flowx-intake-requirement')).toEqual([
      '/tmp/home/.gemini/config/skills/flowx-intake-requirement/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('codex', '/tmp/home', 'flowx-spec-plan')).toEqual([
      '/tmp/home/.agents/skills/flowx-spec-plan/SKILL.md',
    ]);
    expect(resolveSkillInstallPaths('cursor', '/tmp/home', 'flowx-local-smoke')).toEqual([
      '/tmp/home/.cursor/skills/flowx-local-smoke/SKILL.md',
    ]);
  });

  it('writes missing skills and skips existing ones unless force', async () => {
    const home = makeHome();
    const extras = {
      apiBaseUrl: 'https://flowx.example/api',
      flowxBin: '/bin/flowx-local',
      installService: vi.fn(),
    };

    const first = await runSetup({ homeDir: home, targets: 'cursor,codex,od', ...extras });
    // 8 个技能分别写入 cursor 和 agents；codex/od 共享 agents 目录。
    expect(first.written).toHaveLength(16);
    expect(first.skipped).toEqual([]);
    const cursorPrd = join(home, '.cursor', 'skills', 'flowx-product-prd', 'SKILL.md');
    const agentsPrd = join(home, '.agents', 'skills', 'flowx-product-prd', 'SKILL.md');
    const cursorIntake = join(home, '.cursor', 'skills', 'flowx-intake-requirement', 'SKILL.md');
    const agentsIntake = join(home, '.agents', 'skills', 'flowx-intake-requirement', 'SKILL.md');
    const cursorSpecPlan = join(home, '.cursor', 'skills', 'flowx-spec-plan', 'SKILL.md');
    const agentsSpecPlan = join(home, '.agents', 'skills', 'flowx-spec-plan', 'SKILL.md');
    const cursorSmoke = join(home, '.cursor', 'skills', 'flowx-local-smoke', 'SKILL.md');
    const agentsSmoke = join(home, '.agents', 'skills', 'flowx-local-smoke', 'SKILL.md');
    const cursorTest = join(home, '.cursor', 'skills', 'flowx-local-test', 'SKILL.md');
    const agentsTest = join(home, '.agents', 'skills', 'flowx-local-test', 'SKILL.md');
    expect(readFileSync(cursorTest, 'utf8')).toContain('flowx_report_test_progress');
    expect(readFileSync(cursorTest, 'utf8')).toContain('flowx_update_test_candidate');
    expect(readFileSync(cursorTest, 'utf8')).toContain('flowx_update_test_smoke');
    expect(readFileSync(cursorTest, 'utf8')).toContain('flowx_test_requests');
    expect(readFileSync(cursorTest, 'utf8')).toContain('创建后不得自动 prepare');
    expect(readFileSync(cursorTest, 'utf8')).toContain('不得批量自动设为');
    expect(readFileSync(agentsTest, 'utf8')).toContain('flowx_submit_test_report');
    expect(existsSync(cursorPrd)).toBe(true);
    expect(existsSync(agentsPrd)).toBe(true);
    expect(existsSync(cursorIntake)).toBe(true);
    expect(existsSync(agentsIntake)).toBe(true);
    expect(existsSync(cursorSpecPlan)).toBe(true);
    expect(existsSync(agentsSpecPlan)).toBe(true);
    expect(existsSync(cursorSmoke)).toBe(true);
    expect(existsSync(agentsSmoke)).toBe(true);
    expect(readFileSync(cursorPrd, 'utf8')).toContain('prd.md');
    expect(readFileSync(cursorPrd, 'utf8')).toContain('头脑风暴');
    expect(readFileSync(cursorPrd, 'utf8')).not.toContain('Superpowers');
    expect(readFileSync(cursorPrd, 'utf8')).not.toContain('OpenSpec');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('flowx_start_workflow');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('userConfirmedStart');
    const cursorDestination = join(home, '.cursor', 'skills', 'flowx-destination', 'SKILL.md');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('flowx-destination');
    expect(readFileSync(cursorDestination, 'utf8')).toContain('用当前版本');
    expect(readFileSync(cursorDestination, 'utf8')).toContain('flowx_create_project_version');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('禁止省略');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('普通代码修改');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('意图不明确时先询问');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('不得调用任何 `flowx_*` 工具');
    expect(readFileSync(cursorIntake, 'utf8')).not.toContain('创建前不强制二次确认');
    expect(readFileSync(cursorSpecPlan, 'utf8')).toContain('flowx_submit_spec_plan');
    expect(readFileSync(cursorSpecPlan, 'utf8')).toContain('PLAN_MARKDOWN');
    expect(readFileSync(cursorSmoke, 'utf8')).toContain('flowx_claim_smoke_task');
    expect(readFileSync(cursorSmoke, 'utf8')).toContain('testedRevisions');
    expect(readFileSync(cursorDestination, 'utf8')).toContain('是否继续在 {projectName} 的 {slotName}？');
    const cursorContinue = join(home, '.cursor', 'skills', 'flowx-continue', 'SKILL.md');
    const cursorExecution = join(home, '.cursor', 'skills', 'flowx-local-execution', 'SKILL.md');
    expect(readFileSync(cursorContinue, 'utf8')).toContain('flowx_get_workflow_position');
    expect(readFileSync(cursorExecution, 'utf8')).toContain('flowx_report_completion');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('flowx-continue');

    writeFileSync(cursorPrd, '# custom\n', 'utf8');
    const second = await runSetup({ homeDir: home, targets: 'cursor', ...extras });
    expect(second.written).toEqual([]);
    expect(second.skipped).toEqual([
      cursorContinue,
      cursorPrd,
      cursorIntake,
      cursorSpecPlan,
      cursorExecution,
      cursorSmoke,
      cursorTest,
      cursorDestination,
    ]);
    expect(readFileSync(cursorPrd, 'utf8')).toBe('# custom\n');

    const forced = await runSetup({ homeDir: home, targets: 'cursor', force: true, ...extras });
    expect(forced.written).toEqual([
      cursorContinue,
      cursorPrd,
      cursorIntake,
      cursorSpecPlan,
      cursorExecution,
      cursorSmoke,
      cursorTest,
      cursorDestination,
    ]);
    expect(readFileSync(cursorPrd, 'utf8')).toContain('flowx_submit_brainstorm');
    expect(readFileSync(cursorIntake, 'utf8')).toContain('flowx_create_work_item');
    expect(readFileSync(cursorSpecPlan, 'utf8')).toContain('flowx_get_spec_plan_handoff');
    expect(readFileSync(cursorSmoke, 'utf8')).toContain('flowx_submit_smoke_report');
  });

  it('with noIde writes API config and installs service without Skill or MCP', async () => {
    const home = makeHome();
    const plistPath = join(home, 'Library/LaunchAgents/ai.flowx.local.plist');
    const installService = vi.fn().mockResolvedValue({ plistPath });

    const result = await runSetup({
      homeDir: home,
      noIde: true,
      apiBaseUrl: 'https://flowx.example/api',
      flowxBin: '/bin/flowx-local',
      installService,
    });

    expect(existsSync(join(home, '.cursor', 'skills'))).toBe(false);
    expect(existsSync(join(home, '.agents', 'skills'))).toBe(false);
    expect(existsSync(join(home, '.cursor', 'mcp.json'))).toBe(false);
    expect(loadConfig({ homeDir: home }).apiBaseUrl).toBe('https://flowx.example/api');
    expect(installService).toHaveBeenCalledWith({ homeDir: home, flowxBin: '/bin/flowx-local' });
    expect(result.written.length).toBeGreaterThan(0);
    expect(result.written).toContain(getConfigPath({ homeDir: home }));
    expect(result.written).toContain(plistPath);
  });

  it('with noIde records the Windows scheduled task XML path', async () => {
    const home = makeHome();
    const taskXmlPath = join(home, '.flowx', 'ai.flowx.local.xml');
    const installService = vi.fn().mockResolvedValue({ taskXmlPath });

    const result = await runSetup({
      homeDir: home,
      noIde: true,
      apiBaseUrl: 'https://flowx.example/api',
      flowxBin: 'C:\\npm\\flowx-local.cmd',
      installService,
    });

    expect(result.written).toContain(getConfigPath({ homeDir: home }));
    expect(result.written).toContain(taskXmlPath);
  });

  it('writes Antigravity skills and user MCP', async () => {
    const home = makeHome();
    await runSetup({
      homeDir: home,
      targets: 'antigravity',
      apiBaseUrl: 'https://flowx.example/api',
      flowxBin: '/bin/flowx-local',
      installService: vi.fn(),
    });
    const prd = join(home, '.gemini', 'config', 'skills', 'flowx-product-prd', 'SKILL.md');
    const intake = join(home, '.gemini', 'config', 'skills', 'flowx-intake-requirement', 'SKILL.md');
    const mcpPath = join(home, '.gemini', 'config', 'mcp_config.json');
    expect(existsSync(prd)).toBe(true);
    expect(existsSync(intake)).toBe(true);
    const mcp = JSON.parse(readFileSync(mcpPath, 'utf8')) as {
      mcpServers?: { flowx?: { command?: string; env?: Record<string, string> } };
    };
    expect(mcp.mcpServers?.flowx?.command).toBe('/bin/flowx-local');
    expect(mcp.mcpServers?.flowx?.env?.FLOWX_API_TOKEN).toBeUndefined();
  });

  it('writes WorkBuddy skills and user MCP', async () => {
    const home = makeHome();
    await runSetup({
      homeDir: home,
      targets: 'workbuddy',
      apiBaseUrl: 'https://flowx.example/api',
      flowxBin: '/bin/flowx-local',
      installService: vi.fn(),
    });
    const prd = join(home, '.workbuddy', 'skills', 'flowx-product-prd', 'SKILL.md');
    const intake = join(home, '.workbuddy', 'skills', 'flowx-intake-requirement', 'SKILL.md');
    const mcpPath = join(home, '.workbuddy', 'mcp.json');
    expect(existsSync(prd)).toBe(true);
    expect(existsSync(intake)).toBe(true);
    const mcp = JSON.parse(readFileSync(mcpPath, 'utf8')) as {
      mcpServers?: { flowx?: { command?: string; env?: Record<string, string> } };
    };
    expect(mcp.mcpServers?.flowx?.command).toBe('/bin/flowx-local');
    expect(mcp.mcpServers?.flowx?.env?.FLOWX_API_TOKEN).toBeUndefined();
  });

  it('writes Cursor Skill and user MCP, then installs the service', async () => {
    const home = makeHome();
    const installService = vi.fn();

    await runSetup({
      homeDir: home,
      targets: 'cursor',
      apiBaseUrl: 'https://flowx.example/api',
      flowxBin: '/bin/flowx-local',
      installService,
    });

    const cursorPrd = join(home, '.cursor', 'skills', 'flowx-product-prd', 'SKILL.md');
    const cursorIntake = join(home, '.cursor', 'skills', 'flowx-intake-requirement', 'SKILL.md');
    expect(existsSync(cursorPrd) || existsSync(cursorIntake)).toBe(true);

    const mcpPath = join(home, '.cursor', 'mcp.json');
    expect(existsSync(mcpPath)).toBe(true);
    const mcp = JSON.parse(readFileSync(mcpPath, 'utf8')) as {
      mcpServers?: { flowx?: { command?: string; env?: Record<string, string> } };
    };
    expect(mcp.mcpServers?.flowx?.command).toBe('/bin/flowx-local');
    expect(mcp.mcpServers?.flowx?.env?.FLOWX_API_TOKEN).toBeUndefined();
    expect(JSON.stringify(mcp)).not.toContain('FLOWX_API_TOKEN');
    expect(installService).toHaveBeenCalledWith({ homeDir: home, flowxBin: '/bin/flowx-local' });
  });

  it('rejects when API URL is a placeholder and prompt returns empty', async () => {
    const home = makeHome();
    saveConfig(
      {
        port: 3920,
        repositories: {},
        defaultIde: 'cursor',
        installationId: 'i',
        deviceId: 'd',
        apiBaseUrl: 'http://127.0.0.1:3000',
        protocolVersion: '1',
        openDesignCommand: '',
      },
      { homeDir: home },
    );

    await expect(
      runSetup({
        homeDir: home,
        promptApiBaseUrl: async () => '',
        flowxBin: '/bin/flowx-local',
        installService: vi.fn(),
      }),
    ).rejects.toThrow(/apiBaseUrl/i);
  });

  it('rejects when resolveBin throws and does not write mcp.json', async () => {
    const home = makeHome();

    await expect(
      runSetup({
        homeDir: home,
        apiBaseUrl: 'https://flowx.example/api',
        resolveBin: () => {
          throw new Error('Could not resolve flowx-local executable on PATH or from CLI entry');
        },
        installService: vi.fn(),
      }),
    ).rejects.toThrow(/flowx-local/);

    expect(existsSync(join(home, '.cursor', 'mcp.json'))).toBe(false);
  });
});
