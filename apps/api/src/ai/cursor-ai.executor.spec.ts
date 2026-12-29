import { EventEmitter } from 'events';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const accessMock = vi.fn();
const mkdirMock = vi.fn();
const writeFileMock = vi.fn();
const spawnMock = vi.fn();

vi.mock('fs/promises', () => ({
  access: accessMock,
  mkdir: mkdirMock,
  writeFile: writeFileMock,
}));

vi.mock('child_process', async () => {
  const actual = await vi.importActual<typeof import('child_process')>('child_process');
  return {
    ...actual,
    spawn: spawnMock,
  };
});

class FakeChildProcess extends EventEmitter {
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill = vi.fn();
}

describe('CursorAiExecutor', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    process.env.PATH = '/mock/bin';
    mkdirMock.mockResolvedValue(undefined);
    writeFileMock.mockResolvedValue(undefined);
  });

  it('falls back to `cursor agent` when legacy `cursor-agent` binary is unavailable', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/cursor') {
        return;
      }
      throw new Error('missing');
    });

    spawnMock.mockImplementation((command: string, args: string[]) => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from(JSON.stringify({ subtype: 'success', is_error: false, result: '{"ok":true}' })),
        );
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    const result = await (executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs?: string[]) => Promise<T>;
    }).runJsonStage<{ ok: boolean }>('schema.json', 'hello', 'task split', ['/tmp/workspace']);

    expect(result).toEqual({ ok: true });
    expect(spawnMock).toHaveBeenCalledWith(
      'cursor',
      ['agent', '-p', '--trust', '--output-format', 'json', 'hello'],
      expect.objectContaining({ cwd: '/tmp/workspace' }),
    );
  });

  it('uses standalone `agent` command when available', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/agent') {
        return;
      }
      throw new Error('missing');
    });

    spawnMock.mockImplementation((command: string, args: string[]) => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from(JSON.stringify({ subtype: 'success', is_error: false, result: '{"ok":true}' })),
        );
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    const result = await (executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs?: string[]) => Promise<T>;
    }).runJsonStage<{ ok: boolean }>('schema.json', 'hello', 'task split', ['/tmp/workspace']);

    expect(result).toEqual({ ok: true });
    expect(spawnMock).toHaveBeenCalledWith(
      'agent',
      ['-p', '--trust', '--output-format', 'json', 'hello'],
      expect.objectContaining({ cwd: '/tmp/workspace' }),
    );
  });

  it('fails fast when Cursor reports an authentication error on stderr', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/cursor-agent') {
        return;
      }
      throw new Error('missing');
    });

    const child = new FakeChildProcess();
    spawnMock.mockReturnValue(child);

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    const promise = (executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs?: string[]) => Promise<T>;
    }).runJsonStage<{ ok: boolean }>('schema.json', 'hello', 'task split', ['/tmp/workspace']);

    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(spawnMock).toHaveBeenCalledTimes(1);
    child.stderr.emit('data', Buffer.from('Starting login process...\n'));

    await expect(promise).rejects.toThrow(/authentication failed/i);
    expect(child.kill).toHaveBeenCalledWith('SIGTERM');
  });

  it('parses the JSON object from Cursor result even when the result includes leading commentary', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/cursor') {
        return;
      }
      throw new Error('missing');
    });

    spawnMock.mockImplementation(() => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from(
            JSON.stringify({
              subtype: 'success',
              is_error: false,
              result: 'Exploring repo structure first.\\n\\n{"summary":"ok","stages":[]}',
            }),
          ),
        );
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    const result = await (executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs?: string[]) => Promise<T>;
    }).runJsonStage<{ summary: string; stages: unknown[] }>(
      'schema.json',
      'hello',
      'technical plan',
      ['/tmp/workspace'],
    );

    expect(result).toEqual({ summary: 'ok', stages: [] });
  });

  it('prefers the last valid JSON object when Cursor emits a corrected result after commentary', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/cursor') {
        return;
      }
      throw new Error('missing');
    });

    spawnMock.mockImplementation(() => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from(
            JSON.stringify({
              subtype: 'success',
              is_error: false,
              result:
                'First draft invalid.\\n' +
                '{"issues":["x"],"bugs":[],"missingTests":[],"suggestions":"wrong","impactScope":[]}\\n' +
                'Correction follows.\\n' +
                '{"issues":["x"],"bugs":[],"missingTests":[],"suggestions":["ok"],"impactScope":[]}',
            }),
          ),
        );
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    const result = await (executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs?: string[]) => Promise<T>;
    }).runJsonStage<{
      issues: string[];
      bugs: string[];
      missingTests: string[];
      suggestions: string[];
      impactScope: string[];
    }>('schema.json', 'hello', 'review', ['/tmp/workspace']);

    expect(result).toEqual({
      issues: ['x'],
      bugs: [],
      missingTests: [],
      suggestions: ['ok'],
      impactScope: [],
    });
  });

  it('passes workspace trust flag for mutation stages too', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/cursor-agent') {
        return;
      }
      throw new Error('missing');
    });

    spawnMock.mockImplementation((command: string, args: string[]) => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    await (executor as unknown as {
      runMutationStage: (cwd: string, prompt: string, stageName: string) => Promise<void>;
    }).runMutationStage('/tmp/workspace', 'apply fix', 'execution-ai');

    expect(spawnMock).toHaveBeenCalledWith(
      'cursor-agent',
      ['-p', '--trust', '--force', '--output-format', 'text', 'apply fix'],
      expect.objectContaining({ cwd: '/tmp/workspace' }),
    );
  });

  it('injects per-invocation cursor api key into child env', async () => {
    process.env.CURSOR_API_KEY = 'instance-key';
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/agent') {
        return;
      }
      throw new Error('missing');
    });

    spawnMock.mockImplementation((command: string, args: string[], options: { env?: Record<string, string> }) => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from(JSON.stringify({ subtype: 'success', is_error: false, result: '{"ok":true}' })),
        );
        child.emit('close', 0);
      });
      expect(options.env?.CURSOR_API_KEY).toBe('user-key');
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();

    await (executor as unknown as {
      runJsonStage: <T>(
        schemaFile: string,
        prompt: string,
        stageName: string,
        addDirs?: string[],
        context?: { cursorApiKey?: string },
      ) => Promise<T>;
    }).runJsonStage<{ ok: boolean }>('schema.json', 'hello', 'task split', ['/tmp/workspace'], {
      cursorApiKey: 'user-key',
    });

    expect(process.env.CURSOR_API_KEY).toBe('instance-key');
  });

  it('uses json output format for design generation prompts that mention demoPages', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/cursor') {
        return;
      }
      throw new Error('missing');
    });

    let seenArgs: string[] = [];
    spawnMock.mockImplementation((command: string, args: string[]) => {
      seenArgs = args;
      const child = new FakeChildProcess();
      const inner = JSON.stringify({
        design: {
          overview: 'o',
          pages: [
            {
              name: 'p',
              route: '/p',
              layout: 'l',
              keyComponents: [],
              interactions: [],
            },
          ],
          demoScenario: 'd',
          designRationale: 'r',
        },
        demo: {
          summary: 's',
          flows: [{ name: 'n', goal: 'g', entry: 'e', states: [] }],
          scope: { included: [], excluded: [] },
          knownGaps: [],
        },
      });
      queueMicrotask(() => {
        child.stdout.emit(
          'data',
          Buffer.from(JSON.stringify({ subtype: 'success', is_error: false, result: inner })),
        );
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();
    const prompt = (executor as unknown as { buildDesignGenerationPrompt: (i: unknown) => string })
      .buildDesignGenerationPrompt({
        requirementTitle: 't',
        requirementDescription: 'd',
        confirmedBrief: {
          expandedDescription: 'e',
          userStories: [
            { role: 'r', action: 'a', benefit: 'b' },
            { role: 'r2', action: 'a2', benefit: 'b2' },
            { role: 'r3', action: 'a3', benefit: 'b3' },
          ],
          edgeCases: ['1', '2', '3'],
          successMetrics: [],
          openQuestions: [],
          assumptions: [],
          outOfScope: [],
        },
      });

    await (executor as unknown as {
      runJsonStage: <T>(
        schemaFile: string,
        p: string,
        stageName: string,
        addDirs: string[],
      ) => Promise<T>;
    }).runJsonStage<Record<string, unknown>>('schema.json', prompt, 'design generation', ['/tmp/workspace']);

    expect(seenArgs).toContain('--output-format');
    expect(seenArgs).toContain('json');
    expect(seenArgs[seenArgs.length - 1]).toContain('demoPages');
  });

  it('parseCursorJsonResult accepts ```json fences around the payload', async () => {
    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();
    const parse = (executor as unknown as { parseCursorJsonResult: <T>(s: string) => T }).parseCursorJsonResult.bind(
      executor,
    );

    expect(parse<{ x: number }>('```json\n{"x":1}\n```')).toEqual({ x: 1 });
  });

  it('does not apply default wall-clock timeout for daily code review', async () => {
    vi.useFakeTimers();
    delete process.env.CURSOR_DAILY_CODE_REVIEW_TIMEOUT_MS;

    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/agent') {
        return;
      }
      throw new Error('missing');
    });

    let child: FakeChildProcess | undefined;
    spawnMock.mockImplementation(() => {
      child = new FakeChildProcess();
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();
    const pending = (executor as unknown as {
      runJsonStage: <T>(
        schemaFile: string,
        prompt: string,
        stageName: string,
        addDirs?: string[],
      ) => Promise<T>;
    }).runJsonStage<{ ok: boolean }>('schema.json', 'review prompt', 'daily code review', ['/tmp/workspace']);

    await vi.advanceTimersByTimeAsync(600_000);
    expect(child?.kill).not.toHaveBeenCalled();

    child?.stdout.emit(
      'data',
      Buffer.from(JSON.stringify({ subtype: 'success', is_error: false, result: '{"ok":true}' })),
    );
    child?.emit('close', 0);

    await expect(pending).resolves.toEqual({ ok: true });
    vi.useRealTimers();
  });

  it('streams only new assistant deltas when onTextDelta is provided', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/agent') return;
      throw new Error('missing');
    });
    const assistant = (text: string, extra: Record<string, unknown> = {}) => ({
      type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] }, ...extra,
    });
    const result = '{"answer":"你好"}';
    const lines = [
      { type: 'system', subtype: 'init' },
      { type: 'user', message: { content: [{ type: 'text', text: 'hello' }] } },
      assistant('{"answer":"你', { timestamp_ms: 1 }),
      assistant('{"answer":"你', { timestamp_ms: 2, model_call_id: 'call-1' }),
      assistant('好"}', { timestamp_ms: 3 }),
      assistant(result),
      { type: 'result', subtype: 'success', is_error: false, result },
    ].map((line) => JSON.stringify(line)).join('\n');
    const bytes = Buffer.from(lines);
    const split = bytes.indexOf(Buffer.from('你')) + 1;
    spawnMock.mockImplementation(() => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit('data', bytes.subarray(0, split));
        child.stdout.emit('data', bytes.subarray(split));
        child.emit('close', 0);
      });
      return child;
    });

    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();
    const deltas: string[] = [];
    const output = await (executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs: string[], context: undefined, options: { onTextDelta: (delta: string) => void }) => Promise<T>;
    }).runJsonStage('schema.json', 'hello', 'task split', ['/tmp/workspace'], undefined, {
      onTextDelta: (delta) => {
        deltas.push(delta);
        throw new Error('consumer failed');
      },
    });

    expect(output).toEqual({ answer: '你好' });
    expect(deltas.join('')).toBe(result);
    expect(spawnMock).toHaveBeenCalledWith(
      'agent',
      ['-p', '--trust', '--output-format', 'stream-json', '--stream-partial-output', 'hello'],
      expect.objectContaining({ cwd: '/tmp/workspace' }),
    );
  });

  it('fails streaming when the terminal result event is missing', async () => {
    accessMock.mockImplementation(async (targetPath: string) => {
      if (targetPath === '/mock/bin/agent') return;
      throw new Error('missing');
    });
    spawnMock.mockImplementation(() => {
      const child = new FakeChildProcess();
      queueMicrotask(() => {
        child.stdout.emit('data', Buffer.from(`${JSON.stringify({ type: 'system', subtype: 'init' })}\n`));
        child.emit('close', 0);
      });
      return child;
    });
    const { CursorAiExecutor } = await import('./cursor-ai.executor');
    const executor = new CursorAiExecutor();
    await expect((executor as unknown as {
      runJsonStage: <T>(schemaFile: string, prompt: string, stageName: string, addDirs: string[], context: undefined, options: { onTextDelta: (delta: string) => void }) => Promise<T>;
    }).runJsonStage('schema.json', 'hello', 'task split', ['/tmp/workspace'], undefined, { onTextDelta: () => undefined }))
      .rejects.toThrow(/invalid JSON envelope/);
  });
});
