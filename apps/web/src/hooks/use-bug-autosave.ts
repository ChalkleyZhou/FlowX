import { useEffect, useReducer, useRef } from 'react';
import { api } from '../api';
import { getVerifier } from '../components/BugVerifier';
import type { Bug, ProjectLabelSummary } from '../types';

type BugUpdate = Parameters<typeof api.updateBug>[1];

export interface BugMeta {
  versionId: string;
  ownerUserId: string;
  verifierUserId: string;
  participantUserIds: string[];
  priority: string;
  severity: string;
  labels: ProjectLabelSummary[];
}

type MetaKey = keyof BugMeta;

export interface BugAutosaveError {
  kind: 'failed' | 'conflict' | 'reloaded';
  message: string;
}

export type BugAutosaveState = 'idle' | 'saving' | 'saved' | 'error';

export function readBugMeta(bug: Bug): BugMeta {
  return {
    versionId: bug.versionId ?? '',
    ownerUserId: bug.ownerUserId ?? '',
    verifierUserId: getVerifier(bug)?.id ?? '',
    participantUserIds: (bug.members ?? []).filter(member => member.role === 'PARTICIPANT').map(member => member.user.id),
    priority: bug.priority,
    severity: bug.severity ?? '',
    labels: bug.labels ?? [],
  };
}

function sameIds(left: string[], right: string[]) {
  return left.length === right.length && left.every(id => right.includes(id));
}

function sameValue<K extends MetaKey>(key: K, left: BugMeta[K], right: BugMeta[K]) {
  if (key === 'labels') return sameIds((left as ProjectLabelSummary[]).map(item => item.id), (right as ProjectLabelSummary[]).map(item => item.id));
  if (key === 'participantUserIds') return sameIds(left as string[], right as string[]);
  return left === right;
}

function toPayload(changes: Partial<BugMeta>): BugUpdate {
  const { labels, versionId, ownerUserId, verifierUserId, ...rest } = changes;
  return {
    ...rest,
    ...(versionId !== undefined ? { versionId: versionId || null } : {}),
    ...(ownerUserId !== undefined ? { ownerUserId: ownerUserId || null } : {}),
    ...(verifierUserId !== undefined ? { verifierUserId: verifierUserId || null } : {}),
    ...(labels !== undefined ? { labelIds: labels.map(label => label.id) } : {}),
  };
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

// 直接读取状态码，避免依赖各页面测试中被裁剪的 api 模块导出。
function isConflict(error: unknown) {
  return typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 409;
}

interface SessionCallbacks {
  onChange: (session: BugSaveSession) => void;
  onBackgroundError: (message: string) => void;
}

/** 单个缺陷的串行写入队列。每次请求使用上一次响应的 updatedAt，避免自身并发冲突。 */
class BugSaveSession {
  readonly id: string;
  bug: Bug;
  pending: Partial<BugMeta> = {};
  heldParticipants: string[] | null = null;
  error: BugAutosaveError | null = null;
  saved = false;
  active = true;
  abandoned = false;
  private tail: Promise<unknown> = Promise.resolve();
  private scheduled = 0;
  private callbacks: SessionCallbacks;

  constructor(id: string, bug: Bug, callbacks: SessionCallbacks) {
    this.id = id;
    this.bug = bug;
    this.callbacks = callbacks;
  }

  get saving() { return this.scheduled > 0; }

  get dirty() { return this.saving || this.heldParticipants !== null; }

  get meta(): BugMeta {
    const meta = { ...readBugMeta(this.bug), ...this.pending };
    return this.heldParticipants ? { ...meta, participantUserIds: this.heldParticipants } : meta;
  }

  private notify() { this.callbacks.onChange(this); }

  private enqueue<T>(task: () => Promise<T>) {
    const run = this.tail.then(task);
    this.tail = run.catch(() => undefined);
    return run;
  }

  private diff() {
    const current = readBugMeta(this.bug);
    const changes: Partial<BugMeta> = {};
    for (const key of Object.keys(this.pending) as MetaKey[]) {
      if (!sameValue(key, this.pending[key]!, current[key])) Object.assign(changes, { [key]: this.pending[key] });
    }
    return changes;
  }

  private dropUnchanged() {
    this.pending = this.diff();
    if (Object.keys(this.pending).length === 0 && this.error && this.error.kind !== 'conflict') this.error = null;
  }

  update<K extends MetaKey>(key: K, value: BugMeta[K]) {
    this.commitParticipants();
    this.stage(key, value);
  }

  private stage<K extends MetaKey>(key: K, value: BugMeta[K]) {
    if (sameValue(key, this.meta[key], value)) return;
    this.pending = { ...this.pending, [key]: value };
    // 冲突或刚刷新时等待用户确认，不自动覆盖他人的修改。
    if (this.error && this.error.kind !== 'failed') this.dropUnchanged();
    else this.schedule();
    this.notify();
  }

  holdParticipants(ids: string[]) {
    this.heldParticipants = ids;
    this.notify();
  }

  commitParticipants() {
    const ids = this.heldParticipants;
    if (!ids) return;
    this.heldParticipants = null;
    this.stage('participantUserIds', ids);
    this.notify();
  }

  private schedule() {
    this.error = null;
    this.scheduled += 1;
    void this.enqueue(async () => {
      try {
        if (this.abandoned || this.error) return;
        const changes = this.diff();
        const sent = { ...this.pending };
        if (Object.keys(changes).length === 0) {
          this.pending = {};
          return;
        }
        try {
          this.bug = await api.updateBug(this.id, { ...toPayload(changes), updatedAt: this.bug.updatedAt });
          const rest = { ...this.pending };
          for (const key of Object.keys(sent) as MetaKey[]) {
            if (rest[key] === sent[key]) delete rest[key];
          }
          this.pending = rest;
          this.saved = true;
        } catch (error) {
          const message = errorMessage(error, '保存工作项信息失败');
          this.error = { kind: isConflict(error) ? 'conflict' : 'failed', message };
          if (!this.active) this.callbacks.onBackgroundError(`「${this.bug.title}」的工作项信息未保存：${message}`);
        }
      } finally {
        this.scheduled -= 1;
        this.notify();
      }
    });
  }

  retry() {
    if (this.saving) return;
    this.commitParticipants();
    this.schedule();
    this.notify();
  }

  discard() {
    this.pending = {};
    this.heldParticipants = null;
    this.error = null;
    this.notify();
  }

  reload() {
    if (this.saving) return;
    this.scheduled += 1;
    this.notify();
    void this.enqueue(async () => {
      try {
        this.bug = await api.getBug(this.id);
        this.error = { kind: 'reloaded', message: '已加载最新内容，请确认后重试，或还原为最新值。' };
        this.dropUnchanged();
      } catch (error) {
        this.error = { kind: 'conflict', message: errorMessage(error, '刷新缺陷详情失败') };
      } finally {
        this.scheduled -= 1;
        this.notify();
      }
    });
  }

  /** 等待已排队的写入完成，返回工作项信息是否全部保存成功。 */
  async settle() {
    this.commitParticipants();
    await this.tail;
    return Object.keys(this.diff()).length === 0;
  }

  /** 状态切换、正文保存等其他写入进入同一队列。 */
  write(task: (latest: Bug) => Promise<Bug>) {
    this.commitParticipants();
    return this.enqueue(async () => {
      this.bug = await task(this.bug);
      this.notify();
      return this.bug;
    });
  }

  detach() {
    this.commitParticipants();
    this.active = false;
  }
}

export function useBugAutosave(bugId: string, onSaved: (bug: Bug) => void, onBackgroundError: (message: string) => void) {
  const sessionRef = useRef<BugSaveSession | null>(null);
  const routeRef = useRef(bugId);
  const callbacksRef = useRef({ onSaved, onBackgroundError });
  callbacksRef.current = { onSaved, onBackgroundError };
  routeRef.current = bugId;
  const [, rerender] = useReducer((count: number) => count + 1, 0);

  useEffect(() => {
    const current = sessionRef.current;
    if (current?.id === bugId) current.active = true;
    return () => sessionRef.current?.detach();
  }, [bugId]);

  const session = sessionRef.current;
  const dirty = session?.dirty ?? false;
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  function load(id: string, bug: Bug) {
    // 快速切换时丢弃上一条缺陷迟到的响应。
    if (id !== routeRef.current) return false;
    sessionRef.current?.detach();
    sessionRef.current = new BugSaveSession(id, bug, {
      onChange: changed => {
        if (sessionRef.current !== changed) return;
        callbacksRef.current.onSaved(changed.bug);
        rerender();
      },
      onBackgroundError: message => callbacksRef.current.onBackgroundError(message),
    });
    rerender();
    return true;
  }

  const state: BugAutosaveState = !session ? 'idle'
    : session.saving ? 'saving'
      : session.error ? 'error'
        : session.saved ? 'saved' : 'idle';

  return {
    load,
    meta: session?.meta ?? null,
    state,
    error: session?.saving ? null : session?.error ?? null,
    editable: Boolean(session && session.id === bugId),
    update: <K extends MetaKey>(key: K, value: BugMeta[K]) => {
      if (session?.id === routeRef.current) session.update(key, value);
    },
    holdParticipants: (ids: string[]) => {
      if (session?.id === routeRef.current) session.holdParticipants(ids);
    },
    commitParticipants: () => session?.commitParticipants(),
    retry: () => session?.retry(),
    discard: () => session?.discard(),
    reload: () => session?.reload(),
    settle: () => sessionRef.current?.settle() ?? Promise.resolve(true),
    write: (task: (latest: Bug) => Promise<Bug>) => {
      const target = sessionRef.current;
      if (!target || target.id !== routeRef.current) return Promise.reject(new Error('缺陷详情正在加载，请稍后再试'));
      return target.write(task);
    },
    abandon: () => { if (sessionRef.current) sessionRef.current.abandoned = true; },
  };
}
