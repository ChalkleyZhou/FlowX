import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'child_process';
import { access, mkdir, mkdtemp, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { delimiter, join } from 'path';
import { StringDecoder } from 'string_decoder';
import type {
  BrainstormInput,
  BrainstormOutput,
  GenerateDesignInput,
  GenerateDesignOptions,
  GenerateDesignOutput,
} from '../common/types';
import { assertDesignSpecOutput, assertStrictGenerateDesignOutput } from './design-output-validate';
import { type AIInvocationContext } from './ai-executor';
import { CodexAiExecutor, resolveOptionalTimeoutMs, type StructuredJsonStageOptions } from './codex-ai.executor';

const CURSOR_TIMEOUT_MS = Number(process.env.CURSOR_TIMEOUT_MS?.trim()) || 600_000;
/** Brainstorm outputs large JSON; allow longer wall time than generic stages (truncated stdout → parse errors). */
const CURSOR_BRAINSTORM_TIMEOUT_MS =
  Number(process.env.CURSOR_BRAINSTORM_TIMEOUT_MS?.trim()) || 900_000;
/** Design matches brainstorm output size (design+demo+demoPages); default aligned to reduce truncation parse failures. */
const CURSOR_DESIGN_TIMEOUT_MS =
  Number(process.env.CURSOR_DESIGN_TIMEOUT_MS?.trim()) || CURSOR_BRAINSTORM_TIMEOUT_MS;
/** Daily code review can run for a long time; `0` disables wall-clock timeout (default). */
const CURSOR_DAILY_CODE_REVIEW_TIMEOUT_MS = resolveOptionalTimeoutMs(
  process.env.CURSOR_DAILY_CODE_REVIEW_TIMEOUT_MS,
  0,
);
const CURSOR_NO_PROGRESS_TIMEOUT_MS = Number(process.env.CURSOR_NO_PROGRESS_TIMEOUT_MS?.trim()) || 0;
const CURSOR_DEBUG_ROOT = join(process.cwd(), '.flowx-data', 'cursor-debug');
const CURSOR_MODEL = process.env.CURSOR_MODEL?.trim();
const CURSOR_AUTH_ERROR_PATTERNS = [
  /starting login process/i,
  /secitemcopymatching failed/i,
  /not authenticated/i,
  /authentication failed/i,
  /run .*login/i,
];

type CursorStreamEvent = {
  type?: string;
  timestamp_ms?: number;
  model_call_id?: string;
  message?: { content?: Array<{ type?: string; text?: string }> };
};

/** 逐行解析 stream-json 输出，只转发新增文本，并保留最终的 result 事件。 */
function createCursorStreamReader(onTextDelta: (delta: string) => void) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  let result: CursorStreamEvent = {};

  const consume = (line: string) => {
    if (!line.trim()) return;
    let event: CursorStreamEvent;
    try {
      event = JSON.parse(line) as CursorStreamEvent;
    } catch {
      return;
    }
    if (!event || typeof event !== 'object') return;
    if (event.type === 'result') {
      result = event;
      return;
    }
    // 带 model_call_id 或缺少 timestamp_ms 的 assistant 事件是已输出内容的重复刷新。
    if (event.type !== 'assistant' || event.timestamp_ms === undefined || event.model_call_id !== undefined) return;
    const content = Array.isArray(event.message?.content) ? event.message.content : [];
    const delta = content
      .filter((part) => part?.type === 'text' && typeof part.text === 'string')
      .map((part) => part.text)
      .join('');
    if (!delta) return;
    try {
      onTextDelta(delta);
    } catch {
      // 增量消费失败不影响最终结果。
    }
  };

  return {
    write(chunk: Buffer) {
      buffer += decoder.write(chunk);
      let newline = buffer.indexOf('\n');
      while (newline >= 0) {
        consume(buffer.slice(0, newline));
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf('\n');
      }
    },
    end() {
      consume(buffer + decoder.end());
      buffer = '';
      return result;
    },
  };
}

@Injectable()
export class CursorAiExecutor extends CodexAiExecutor {
  private readonly cursorLogger = new Logger(CursorAiExecutor.name);
  protected override readonly providerName = 'cursor';
  protected override readonly providerLabel = 'Cursor';
  protected override readonly debugRoot = CURSOR_DEBUG_ROOT;

  /** Cursor CLI JSON envelope + validation aligned with Codex schema files. */
  override async generateDesign(
    input: GenerateDesignInput,
    context?: AIInvocationContext,
    options?: GenerateDesignOptions,
  ): Promise<GenerateDesignOutput> {
    if (options?.phase === 'design') {
      const prompt = this.buildDesignGenerationPrompt(input, options);
      const raw = await this.runJsonStage<unknown>(
        'design-spec.output.schema.json',
        prompt,
        'design artifact generation',
        [],
        context,
      );
      const parsed = assertDesignSpecOutput(raw);
      return {
        design: parsed.design,
        demo: parsed.demo,
        surfaces: parsed.surfaces,
        demoPages: parsed.demoPages ?? [],
      };
    }

    const prompt = this.buildDesignGenerationPrompt(input, options);
    const raw = await this.runJsonStage<unknown>(
      'design-generation.output.schema.json',
      prompt,
      'design generation',
      [],
      context,
    );
    return assertStrictGenerateDesignOutput(raw);
  }

  /** Cursor does not apply Codex's --output-schema; enforce shape here instead of coercing bad JSON. */
  override async brainstorm(input: BrainstormInput, context?: AIInvocationContext): Promise<BrainstormOutput> {
    const prompt = this.buildBrainstormPrompt(input);
    const raw = await this.runJsonStage<unknown>(
      'brainstorm.output.schema.json',
      prompt,
      'brainstorm',
      [],
      context,
    );
    return this.assertStrictBrainstormOutput(raw);
  }

  protected override async runJsonStage<T>(
    _schemaFile: string,
    prompt: string,
    stageName: string,
    addDirs: string[] = [],
    context?: AIInvocationContext,
    options?: StructuredJsonStageOptions,
  ): Promise<T> {
    const tempCwd = addDirs[0] ? null : await mkdtemp(join(tmpdir(), 'flowx-cursor-json-'));
    // Avoid using the FlowX service repo as implicit context when no target repo is provided.
    const cursorCwd = addDirs[0] ?? tempCwd!;
    // Always JSON envelope: design prompts mention "demoPages" but must not switch to text mode (breaks parsing).
    const onTextDelta = options?.onTextDelta;
    const args = onTextDelta
      ? ['-p', '--trust', '--output-format', 'stream-json', '--stream-partial-output']
      : ['-p', '--trust', '--output-format', 'json'];
    if (CURSOR_MODEL) {
      args.push('--model', CURSOR_MODEL);
    }
    args.push(prompt);

    try {
      const timeoutMs = options?.timeoutMs ?? this.resolveStageTimeoutMs(stageName, prompt);
      const stream = onTextDelta ? createCursorStreamReader(onTextDelta) : null;
      const { stdout, stderr } = await this.runCursorProcess(
        args,
        cursorCwd,
        stageName,
        timeoutMs,
        prompt,
        context,
        stream?.write,
      );
      const payload = (stream ? stream.end() : JSON.parse(stdout.trim())) as {
        result?: string;
        subtype?: string;
        is_error?: boolean;
      };

      if (payload.is_error || payload.subtype !== 'success' || !payload.result?.trim()) {
        throw new Error(`Cursor returned invalid JSON envelope. stderr=${stderr}`);
      }

      return this.parseCursorJsonResult<T>(payload.result);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Cursor error';
      this.cursorLogger.error(`Cursor ${stageName} failed: ${message}`);
      throw new Error(`Cursor ${stageName} failed: ${message}`);
    } finally {
      if (tempCwd) {
        await rm(tempCwd, { recursive: true, force: true });
      }
    }
  }

  protected override async runMutationStage(
    cwd: string,
    prompt: string,
    stageName: string,
    context?: AIInvocationContext,
  ) {
    const args = ['-p', '--trust', '--force', '--output-format', 'text'];
    if (CURSOR_MODEL) {
      args.push('--model', CURSOR_MODEL);
    }
    args.push(prompt);

    try {
      const timeoutMs = this.resolveStageTimeoutMs(stageName, prompt);
      await this.runCursorProcess(args, cwd, stageName, timeoutMs, prompt, context);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown Cursor mutation error';
      this.cursorLogger.error(`Cursor ${stageName} failed: ${message}`);
      throw new Error(`Cursor ${stageName} failed: ${message}`);
    }
  }

  private async runCursorProcess(
    args: string[],
    cwd: string,
    stageName: string,
    timeoutMs: number,
    prompt?: string,
    context?: AIInvocationContext,
    onStdout?: (chunk: Buffer) => void,
  ) {
    const invocation = await this.resolveCursorInvocation();

    return new Promise<{ stdout: string; stderr: string }>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let finished = false;
      let stdoutBytes = 0;
      let stderrBytes = 0;
      let firstOutputLogged = false;
      const createdAt = new Date().toISOString();
      const timestamp = createdAt.replace(/[:.]/g, '-');
      const stageSlug = stageName.replace(/[^a-z0-9-_]+/gi, '-');
      const artifactPath = join(this.debugRoot, `${timestamp}-${stageSlug}.json`);
      const persistArtifact = (payload: Record<string, unknown>) =>
        this.persistDebugArtifact(artifactPath, {
          provider: this.providerName,
          stageName,
          cwd,
          command: invocation.command,
          args: [...invocation.prefixArgs, ...args],
          prompt,
          createdAt,
          ...payload,
        });

      void persistArtifact({ status: 'STARTED' }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        this.cursorLogger.warn(`Failed to persist Cursor debug artifact: ${message}`);
      });

      const child = spawn(invocation.command, [...invocation.prefixArgs, ...args], {
        cwd,
        env: this.buildCursorInvocationEnv(context),
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let wallTimeout: ReturnType<typeof setTimeout> | undefined;
      const clearWallTimeout = () => {
        if (wallTimeout) {
          clearTimeout(wallTimeout);
          wallTimeout = undefined;
        }
      };
      if (timeoutMs > 0) {
        wallTimeout = setTimeout(() => {
          if (finished) {
            return;
          }
          finished = true;
          if (noProgressTimer) {
            clearTimeout(noProgressTimer);
          }
          child.kill('SIGTERM');
          void persistArtifact({
            status: 'TIMED_OUT',
            finishedAt: new Date().toISOString(),
            stdout,
            stderr,
            errorMessage: `Cursor ${stageName} timed out after ${timeoutMs}ms.`,
          }).catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            this.cursorLogger.warn(`Failed to persist timed out Cursor artifact: ${message}`);
          });
          reject(new Error(`Cursor ${stageName} timed out after ${timeoutMs}ms.`));
        }, timeoutMs);
      }


      let noProgressTimer: ReturnType<typeof setTimeout> | null = null;
      const resetNoProgressTimer = () => {
        if (CURSOR_NO_PROGRESS_TIMEOUT_MS <= 0) {
          return;
        }
        if (noProgressTimer) {
          clearTimeout(noProgressTimer);
        }
        noProgressTimer = setTimeout(() => {
          if (finished) {
            return;
          }
          finished = true;
          clearWallTimeout();
          if (noProgressTimer) {
            clearTimeout(noProgressTimer);
          }
          child.kill('SIGTERM');
          const errorMessage = `Cursor ${stageName} showed no progress for ${CURSOR_NO_PROGRESS_TIMEOUT_MS}ms (likely hung).`;
          void persistArtifact({
            status: 'FAILED',
            finishedAt: new Date().toISOString(),
            stdout,
            stderr,
            errorMessage,
          }).catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            this.cursorLogger.warn(`Failed to persist no-progress Cursor artifact: ${message}`);
          });
          reject(new Error(errorMessage));
        }, CURSOR_NO_PROGRESS_TIMEOUT_MS);
      };
      resetNoProgressTimer();

      const sanitizePreview = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, 180);
      const maybeLogProgress = () => {
        if ((stdoutBytes + stderrBytes) % 32768 < 2048) {
          this.cursorLogger.log(
            `Cursor ${stageName} streaming progress cwd=${cwd} stdoutBytes=${stdoutBytes} stderrBytes=${stderrBytes}`,
          );
        }
      };

      child.stdout.on('data', (chunk) => {
        const text = chunk.toString();
        stdout += text;
        stdoutBytes += Buffer.byteLength(text);
        if (!firstOutputLogged) {
          firstOutputLogged = true;
          // 流式输出会回显提示词，不记录内容预览。
          this.cursorLogger.log(
            onStdout
              ? `Cursor ${stageName} first stdout received cwd=${cwd}`
              : `Cursor ${stageName} first stdout received cwd=${cwd} preview="${sanitizePreview(text)}"`,
          );
        }
        if (onStdout) {
          const before = stdoutBytes - Buffer.byteLength(text);
          if (Math.floor(before / 32768) !== Math.floor(stdoutBytes / 32768)) {
            this.cursorLogger.log(
              `Cursor ${stageName} streaming progress cwd=${cwd} stdoutBytes=${stdoutBytes} stderrBytes=${stderrBytes}`,
            );
          }
        } else {
          maybeLogProgress();
        }
        resetNoProgressTimer();
        if (!finished) onStdout?.(chunk);
      });

      child.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        stderr += text;
        stderrBytes += Buffer.byteLength(text);
        if (!firstOutputLogged) {
          firstOutputLogged = true;
          this.cursorLogger.log(
            `Cursor ${stageName} first stderr received cwd=${cwd} preview="${sanitizePreview(text)}"`,
          );
        }
        maybeLogProgress();
        resetNoProgressTimer();
        if (this.isCursorAuthenticationError(stderr)) {
          if (finished) {
            return;
          }
          finished = true;
          clearWallTimeout();
          if (noProgressTimer) {
            clearTimeout(noProgressTimer);
          }
          child.kill('SIGTERM');
          const errorMessage = this.buildCursorAuthErrorMessage(context);
          void persistArtifact({
            status: 'FAILED',
            finishedAt: new Date().toISOString(),
            stdout,
            stderr,
            errorMessage,
          }).catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            this.cursorLogger.warn(`Failed to persist auth failure Cursor artifact: ${message}`);
          });
          reject(new Error(errorMessage));
        }
      });

      child.on('error', (error) => {
        if (finished) {
          return;
        }
        finished = true;
        clearWallTimeout();
        if (noProgressTimer) {
          clearTimeout(noProgressTimer);
        }
        void persistArtifact({
          status: 'ERROR',
          finishedAt: new Date().toISOString(),
          stdout,
          stderr,
          errorMessage: error.message,
        }).catch((persistError) => {
          const message =
            persistError instanceof Error ? persistError.message : String(persistError);
          this.cursorLogger.warn(`Failed to persist errored Cursor artifact: ${message}`);
        });
        reject(error);
      });

      child.on('close', (code) => {
        if (finished) {
          return;
        }
        finished = true;
        clearWallTimeout();
        if (noProgressTimer) {
          clearTimeout(noProgressTimer);
        }
        if (code === 0) {
          void persistArtifact({
            status: 'COMPLETED',
            finishedAt: new Date().toISOString(),
            exitCode: code,
            stdout,
            stderr,
          }).catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            this.cursorLogger.warn(`Failed to persist completed Cursor artifact: ${message}`);
          });
          resolve({ stdout, stderr });
          return;
        }

        void persistArtifact({
          status: 'FAILED',
          finishedAt: new Date().toISOString(),
          exitCode: code,
          stdout,
          stderr,
          errorMessage: `Cursor process exited with code ${code}. stderr=${stderr.trim() || 'empty'}`,
        }).catch((error) => {
          const message = error instanceof Error ? error.message : String(error);
          this.cursorLogger.warn(`Failed to persist failed Cursor artifact: ${message}`);
        });

        reject(
          new Error(
            `Cursor process exited with code ${code}. stderr=${stderr.trim() || 'empty'}`,
          ),
        );
      });
    });
  }

  private resolveStageTimeoutMs(stageName: string, _prompt?: string): number {
    const normalized = stageName.trim().toLowerCase();
    if (normalized.includes('brainstorm')) {
      return CURSOR_BRAINSTORM_TIMEOUT_MS;
    }
    if (normalized.includes('design')) {
      return CURSOR_DESIGN_TIMEOUT_MS;
    }
    if (normalized.includes('daily code review')) {
      return CURSOR_DAILY_CODE_REVIEW_TIMEOUT_MS;
    }
    return CURSOR_TIMEOUT_MS;
  }

  private async resolveCursorInvocation() {
    if (await this.commandExists('agent')) {
      return { command: 'agent', prefixArgs: [] as string[] };
    }

    if (await this.commandExists('cursor-agent')) {
      return { command: 'cursor-agent', prefixArgs: [] as string[] };
    }

    if (await this.commandExists('cursor')) {
      return { command: 'cursor', prefixArgs: ['agent'] };
    }

    throw new Error(
      'Cursor CLI is not installed. Expected one of `agent`, `cursor-agent`, or `cursor` to be available in PATH.',
    );
  }

  private async commandExists(command: string) {
    const pathValue = process.env.PATH ?? '';
    const candidates = pathValue
      .split(delimiter)
      .map((entry) => entry.trim())
      .filter(Boolean)
      .map((entry) => join(entry, command));

    for (const candidate of candidates) {
      try {
        await access(candidate);
        return true;
      } catch {
        continue;
      }
    }

    return false;
  }

  private isCursorAuthenticationError(stderr: string) {
    return CURSOR_AUTH_ERROR_PATTERNS.some((pattern) => pattern.test(stderr));
  }

  private buildCursorInvocationEnv(context?: AIInvocationContext) {
    if (!context?.cursorApiKey) {
      return process.env;
    }

    return {
      ...process.env,
      CURSOR_API_KEY: context.cursorApiKey,
    };
  }

  private buildCursorAuthErrorMessage(context?: AIInvocationContext) {
    if (context?.cursorCredentialSource === 'organization') {
      return 'CURSOR_AUTH_INVALID_ORG_KEY: Cursor authentication failed for organization-scoped credential. Please update your organization Cursor API Key.';
    }
    if (context?.cursorCredentialSource === 'instance') {
      return 'CURSOR_AUTH_INVALID_INSTANCE_KEY: Cursor authentication failed for instance CURSOR_API_KEY. Please rotate server credential.';
    }
    return 'CURSOR_AUTH_MISSING: Cursor authentication failed. 当前组织未配置可用的 Cursor 凭据，在线 AI 不可用。';
  }

  private stripMarkdownJsonFence(text: string): string {
    let t = text.trim();
    if (t.startsWith('\uFEFF')) {
      t = t.slice(1).trim();
    }
    const fenced =
      /^```(?:json)?\s*\r?\n([\s\S]*?)\r?\n```\s*$/im.exec(t) ?? /^```(?:json)?\s*([\s\S]*?)```\s*$/im.exec(t);
    if (fenced) {
      return fenced[1]!.trim();
    }
    return t;
  }

  private parseCursorJsonResult<T>(result: string): T {
    const trimmed = this.stripMarkdownJsonFence(result);

    let rootParseError: unknown;
    try {
      return JSON.parse(trimmed) as T;
    } catch (error) {
      rootParseError = error;
    }

    const candidates = this.extractJsonCandidates(trimmed);
    for (let index = candidates.length - 1; index >= 0; index -= 1) {
      try {
        return JSON.parse(candidates[index]!) as T;
      } catch {
        continue;
      }
    }

    const syntaxMsg =
      rootParseError instanceof SyntaxError ? ` ${rootParseError.message}.` : '';
    const looksTruncated =
      trimmed.includes('{') && !/\}\s*$/.test(trimmed) && candidates.length === 0;
    const truncationHint = looksTruncated
      ? ' Likely incomplete JSON (truncated). Raise CURSOR_BRAINSTORM_TIMEOUT_MS / CURSOR_DESIGN_TIMEOUT_MS (defaults 900000 ms), or shorten prompts / disable embedding huge blobs in user messages.'
      : '';

    throw new Error(
      `Cursor result did not contain valid JSON.${syntaxMsg}${truncationHint} length=${trimmed.length} preview=${trimmed.slice(0, 280)}`,
    );
  }

  private extractJsonCandidates(input: string) {
    const candidates: string[] = [];
    const stack: string[] = [];
    let start = -1;
    let inString = false;
    let escaped = false;

    for (let index = 0; index < input.length; index += 1) {
      const char = input[index]!;

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === '\\') {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }

      if (char === '"') {
        inString = true;
        continue;
      }

      if (char === '{' || char === '[') {
        if (stack.length === 0) {
          start = index;
        }
        stack.push(char);
        continue;
      }

      if (char === '}' || char === ']') {
        const expected = char === '}' ? '{' : '[';
        if (stack[stack.length - 1] !== expected) {
          stack.length = 0;
          start = -1;
          continue;
        }

        stack.pop();
        if (stack.length === 0 && start !== -1) {
          candidates.push(input.slice(start, index + 1));
          start = -1;
        }
      }
    }

    return candidates;
  }

  protected override async persistDebugArtifact(
    artifactPath: string,
    payload: Record<string, unknown>,
  ) {
    await mkdir(this.debugRoot, { recursive: true });
    await writeFile(artifactPath, JSON.stringify(payload, null, 2), 'utf8');
  }
}
