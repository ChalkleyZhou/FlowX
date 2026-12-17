CREATE TABLE IF NOT EXISTS "WorkItemComment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workItemId" TEXT NOT NULL,
  "content" TEXT NOT NULL,
  "createdByUserId" TEXT,
  "createdByName" TEXT NOT NULL,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deletedAt" DATETIME,
  CONSTRAINT "WorkItemComment_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkItemComment_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "WorkItemComment_workItemId_createdAt_idx" ON "WorkItemComment" ("workItemId", "createdAt");
CREATE INDEX IF NOT EXISTS "WorkItemComment_createdByUserId_createdAt_idx" ON "WorkItemComment" ("createdByUserId", "createdAt");

CREATE TABLE IF NOT EXISTS "WorkItemAttachment" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "workItemId" TEXT NOT NULL,
  "commentId" TEXT,
  "fileName" TEXT NOT NULL,
  "contentType" TEXT NOT NULL,
  "sizeBytes" INTEGER NOT NULL,
  "storageProvider" TEXT NOT NULL,
  "storageKey" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "category" TEXT NOT NULL DEFAULT 'FILE',
  "createdByUserId" TEXT,
  "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WorkItemAttachment_workItemId_fkey" FOREIGN KEY ("workItemId") REFERENCES "WorkItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "WorkItemAttachment_commentId_fkey" FOREIGN KEY ("commentId") REFERENCES "WorkItemComment" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "WorkItemAttachment_createdByUserId_fkey" FOREIGN KEY ("createdByUserId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "WorkItemAttachment_workItemId_createdAt_idx" ON "WorkItemAttachment" ("workItemId", "createdAt");
CREATE INDEX IF NOT EXISTS "WorkItemAttachment_commentId_createdAt_idx" ON "WorkItemAttachment" ("commentId", "createdAt");
CREATE UNIQUE INDEX IF NOT EXISTS "WorkItemAttachment_storageProvider_storageKey_key" ON "WorkItemAttachment" ("storageProvider", "storageKey");
