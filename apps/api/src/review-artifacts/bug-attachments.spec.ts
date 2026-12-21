import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ReviewArtifactsService } from './review-artifacts.service';

describe('ReviewArtifactsService bug attachments', () => {
  let uploadRoot: string;
  let service: ReviewArtifactsService;
  const createAttachment = vi.fn();
  const remove = vi.fn().mockResolvedValue(undefined);

  beforeEach(async () => {
    uploadRoot = await mkdtemp(join(tmpdir(), 'flowx-bug-attachments-'));
    process.env.FLOWX_BUG_ATTACHMENT_UPLOAD_ROOT = uploadRoot;
    createAttachment.mockResolvedValue({ id: 'attachment-1', workItemId: 'bug-1', fileName: 'report.txt', sizeBytes: 5 * 1024 * 1024 + 2 });
    service = new ReviewArtifactsService(
      {
        workItem: { findFirst: vi.fn().mockResolvedValue({ id: 'bug-1', kind: 'BUG' }) },
        workItemAttachment: { create: createAttachment },
      } as never,
      {} as never,
      {
        defaultProviderName: 'local',
        write: vi.fn().mockImplementation(async (_provider: string, key: string, content: Buffer) => ({ storageKey: key, byteSize: content.byteLength, sha256: 'sha256' })),
        remove,
      } as never,
    );
  });

  afterEach(async () => {
    delete process.env.FLOWX_BUG_ATTACHMENT_UPLOAD_ROOT;
    await rm(uploadRoot, { recursive: true, force: true });
    vi.clearAllMocks();
  });

  it('supports retryable chunk upload and creates a bug-level attachment after completion', async () => {
    const first = Buffer.alloc(5 * 1024 * 1024, 1);
    const second = Buffer.from([2, 3]);
    const upload = await service.createBugAttachmentUpload('bug-1', {
      fileName: 'report.txt',
      contentType: 'text/plain',
      sizeBytes: first.length + second.length,
    }, 'user-1');

    await service.uploadBugAttachmentChunk('bug-1', upload.uploadId, '0', first, 'user-1');
    await service.uploadBugAttachmentChunk('bug-1', upload.uploadId, '0', first, 'user-1');
    await service.uploadBugAttachmentChunk('bug-1', upload.uploadId, '1', second, 'user-1');
    await expect(service.completeBugAttachmentUpload('bug-1', upload.uploadId, 'user-1')).resolves.toMatchObject({ id: 'attachment-1' });

    expect(createAttachment).toHaveBeenCalledWith({
      data: expect.objectContaining({ workItemId: 'bug-1', fileName: 'report.txt', sizeBytes: first.length + second.length }),
    });
    expect(createAttachment.mock.calls[0][0].data.commentId).toBeUndefined();
  });

  it('rejects a chunk from another user', async () => {
    const upload = await service.createBugAttachmentUpload('bug-1', { fileName: 'x.txt', sizeBytes: 1 }, 'user-1');
    await expect(service.uploadBugAttachmentChunk('bug-1', upload.uploadId, '0', Buffer.from('x'), 'user-2')).rejects.toThrow('无权操作');
  });
});
