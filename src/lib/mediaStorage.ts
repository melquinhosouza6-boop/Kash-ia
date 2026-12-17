import crypto from 'node:crypto';
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  mediaAssets,
  messages,
  workspaceFiles,
  type MessageAttachment,
} from '../db/schema.ts';

export type MediaAssetKind = 'generated_image' | 'attachment' | 'workspace_binary';

export interface StoredMediaResult {
  id: number;
  accessToken: string;
  url: string;
  sizeBytes: number;
  mimeType: string;
  filename: string;
}

export interface StorageAssetItem {
  id: number;
  source: 'media' | 'file';
  kind: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  projectName?: string;
  conversationId?: number | null;
  createdAt: string;
}

export interface StorageSummaryResult {
  totalBytes: number;
  limitBytes: number;
  limitMb: number;
  usedPercent: number;
  legacyInlineCount: number;
  breakdown: {
    imagesBytes: number;
    videosBytes: number;
    documentsBytes: number;
    codeBytes: number;
    attachmentsBytes: number;
  };
  counts: {
    images: number;
    videos: number;
    documents: number;
    code: number;
    attachments: number;
  };
  assets: StorageAssetItem[];
}

function generateAccessToken(): string {
  return crypto.randomBytes(24).toString('base64url');
}

function parseDataUrlOrBase64(
  input: string,
  fallbackMime = 'application/octet-stream'
): { mimeType: string; base64: string } {
  const trimmed = String(input || '').trim();
  const match = trimmed.match(/^data:([^;,]+)(?:;charset=[^;,]+)?;base64,([\s\S]+)$/i);
  if (match) {
    return {
      mimeType: match[1].trim().toLowerCase() || fallbackMime,
      base64: match[2].replace(/\s+/g, ''),
    };
  }
  return {
    mimeType: fallbackMime,
    base64: trimmed.replace(/\s+/g, ''),
  };
}

function sanitizeSafeName(name: string, fallback = 'arquivo'): string {
  const cleaned = String(name || fallback)
    .replace(/[\r\n\0/\\]+/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned || fallback;
}

function extFromMime(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('png')) return 'png';
  if (lower.includes('webp')) return 'webp';
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'jpg';
  if (lower.includes('gif')) return 'gif';
  if (lower.includes('mp4')) return 'mp4';
  if (lower.includes('webm')) return 'webm';
  if (lower.includes('quicktime')) return 'mov';
  if (lower.includes('pdf')) return 'pdf';
  if (lower.includes('zip')) return 'zip';
  if (lower.includes('mpeg') || lower.includes('mp3')) return 'mp3';
  if (lower.includes('wav')) return 'wav';
  return 'bin';
}

export async function storeMediaBuffer(params: {
  userId: number;
  conversationId?: number | null;
  messageId?: number | null;
  kind: MediaAssetKind;
  filename: string;
  mimeType: string;
  buffer: Buffer;
}): Promise<StoredMediaResult> {
  const safeName = sanitizeSafeName(params.filename, `media.${extFromMime(params.mimeType)}`);
  const mime = (params.mimeType || 'application/octet-stream').trim().toLowerCase();
  const sha256 = crypto.createHash('sha256').update(params.buffer).digest('hex');

  const [existing] = await db
    .select({
      id: mediaAssets.id,
      accessToken: mediaAssets.accessToken,
      sizeBytes: mediaAssets.sizeBytes,
      mimeType: mediaAssets.mimeType,
      filename: mediaAssets.filename,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.userId, params.userId),
        eq(mediaAssets.sha256, sha256),
        eq(mediaAssets.mimeType, mime)
      )
    )
    .limit(1);

  if (existing) {
    return {
      id: existing.id,
      accessToken: existing.accessToken,
      url: `/api/media/${existing.accessToken}`,
      sizeBytes: existing.sizeBytes,
      mimeType: existing.mimeType,
      filename: existing.filename,
    };
  }

  const accessToken = generateAccessToken();
  const dataBase64 = params.buffer.toString('base64');
  const sizeBytes = params.buffer.byteLength;

  const [created] = await db
    .insert(mediaAssets)
    .values({
      userId: params.userId,
      conversationId: params.conversationId ?? null,
      messageId: params.messageId ?? null,
      accessToken,
      kind: params.kind,
      filename: safeName,
      mimeType: mime,
      sizeBytes,
      sha256,
      dataBase64,
    })
    .returning({
      id: mediaAssets.id,
      accessToken: mediaAssets.accessToken,
      sizeBytes: mediaAssets.sizeBytes,
      mimeType: mediaAssets.mimeType,
      filename: mediaAssets.filename,
    });

  return {
    id: created.id,
    accessToken: created.accessToken,
    url: `/api/media/${created.accessToken}`,
    sizeBytes: created.sizeBytes,
    mimeType: created.mimeType,
    filename: created.filename,
  };
}

export async function storeMediaFromDataUrl(params: {
  userId: number;
  conversationId?: number | null;
  messageId?: number | null;
  kind: MediaAssetKind;
  filename?: string;
  dataUrlOrBase64: string;
  mimeType?: string;
}): Promise<StoredMediaResult> {
  const parsed = parseDataUrlOrBase64(
    params.dataUrlOrBase64,
    params.mimeType || 'application/octet-stream'
  );
  const buffer = Buffer.from(parsed.base64, 'base64');
  const name =
    params.filename ||
    `kash_${params.kind}_${Date.now().toString(36)}.${extFromMime(parsed.mimeType)}`;
  return storeMediaBuffer({
    userId: params.userId,
    conversationId: params.conversationId,
    messageId: params.messageId,
    kind: params.kind,
    filename: name,
    mimeType: parsed.mimeType,
    buffer,
  });
}

export async function offloadGeneratedImages(params: {
  userId: number;
  conversationId?: number | null;
  images: string[];
}): Promise<string[]> {
  if (!Array.isArray(params.images) || params.images.length === 0) return [];
  const results: string[] = [];
  for (let i = 0; i < params.images.length; i++) {
    const src = String(params.images[i] || '').trim();
    if (!src) continue;
    if (src.startsWith('/api/media/') || /^https?:\/\//i.test(src)) {
      results.push(src);
      continue;
    }
    try {
      const parsed = parseDataUrlOrBase64(src, 'image/png');
      const ext = extFromMime(parsed.mimeType);
      const safeExt = ext === 'bin' ? 'png' : ext;
      const stored = await storeMediaFromDataUrl({
        userId: params.userId,
        conversationId: params.conversationId,
        kind: 'generated_image',
        filename: `kash_imagem_${Date.now().toString(36)}_${i + 1}.${safeExt}`,
        dataUrlOrBase64: src,
        mimeType: parsed.mimeType || 'image/png',
      });
      results.push(stored.url);
    } catch {
      results.push(src);
    }
  }
  return results;
}

export async function offloadAttachments(params: {
  userId: number;
  conversationId?: number | null;
  attachments: MessageAttachment[];
}): Promise<MessageAttachment[]> {
  if (!Array.isArray(params.attachments) || params.attachments.length === 0) return [];
  const persisted: MessageAttachment[] = [];

  for (const att of params.attachments) {
    if (!att) continue;
    if (!att.dataBase64) {
      persisted.push({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        ...(att.textPreview ? { textPreview: att.textPreview } : {}),
        ...(att.mediaAssetId ? { mediaAssetId: att.mediaAssetId } : {}),
        ...(att.mediaUrl ? { mediaUrl: att.mediaUrl } : {}),
      });
      continue;
    }

    try {
      const cleanB64 = att.dataBase64.includes(',')
        ? att.dataBase64.split(',')[1]
        : att.dataBase64;
      const buf = Buffer.from(cleanB64, 'base64');
      const stored = await storeMediaBuffer({
        userId: params.userId,
        conversationId: params.conversationId,
        kind: 'attachment',
        filename: att.name || 'anexo',
        mimeType: att.mimeType || 'application/octet-stream',
        buffer: buf,
      });

      persisted.push({
        id: att.id,
        name: att.name,
        mimeType: att.mimeType || stored.mimeType,
        sizeBytes: att.sizeBytes || stored.sizeBytes,
        ...(att.textPreview ? { textPreview: att.textPreview.slice(0, 8000) } : {}),
        mediaAssetId: stored.id,
        mediaUrl: stored.url,
      });
    } catch {
      persisted.push(att);
    }
  }

  return persisted;
}

export async function hydrateAttachmentsForModel(
  attachments: MessageAttachment[],
  maxBytesPerItem = 28 * 1024 * 1024
): Promise<MessageAttachment[]> {
  if (!Array.isArray(attachments) || attachments.length === 0) return [];

  const missingIds = Array.from(
    new Set(
      attachments
        .filter(
          (a) =>
            !a.dataBase64 &&
            typeof a.mediaAssetId === 'number' &&
            (a.sizeBytes || 0) <= maxBytesPerItem
        )
        .map((a) => a.mediaAssetId as number)
    )
  );

  const missingTokens = Array.from(
    new Set(
      attachments
        .filter((a) => !a.dataBase64 && typeof a.mediaAssetId !== 'number' && typeof a.mediaUrl === 'string')
        .map((a) => {
          const m = a.mediaUrl?.match(/\/api\/media\/([a-zA-Z0-9_-]+)/);
          return m?.[1] || '';
        })
        .filter(Boolean)
    )
  );

  if (missingIds.length === 0 && missingTokens.length === 0) return attachments;

  const [rowsById, rowsByToken] = await Promise.all([
    missingIds.length > 0
      ? db
          .select({
            id: mediaAssets.id,
            accessToken: mediaAssets.accessToken,
            dataBase64: mediaAssets.dataBase64,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
          })
          .from(mediaAssets)
          .where(inArray(mediaAssets.id, missingIds))
      : Promise.resolve([]),
    missingTokens.length > 0
      ? db
          .select({
            id: mediaAssets.id,
            accessToken: mediaAssets.accessToken,
            dataBase64: mediaAssets.dataBase64,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
          })
          .from(mediaAssets)
          .where(inArray(mediaAssets.accessToken, missingTokens))
      : Promise.resolve([]),
  ]);

  const byId = new Map(rowsById.map((r) => [r.id, r]));
  const byToken = new Map(rowsByToken.map((r) => [r.accessToken, r]));

  return attachments.map((att) => {
    if (att.dataBase64) return att;
    let found = typeof att.mediaAssetId === 'number' ? byId.get(att.mediaAssetId) : undefined;
    if (!found && typeof att.mediaUrl === 'string') {
      const tokMatch = att.mediaUrl.match(/\/api\/media\/([a-zA-Z0-9_-]+)/);
      if (tokMatch?.[1]) {
        const tokenHit = byToken.get(tokMatch[1]);
        if (tokenHit && (tokenHit.sizeBytes || 0) <= maxBytesPerItem) {
          found = tokenHit;
        }
      }
    }
    if (!found) return att;
    return {
      ...att,
      mediaAssetId: att.mediaAssetId ?? found.id,
      dataBase64: found.dataBase64,
      mimeType: att.mimeType || found.mimeType,
    };
  });
}

export async function insertStoredWorkspaceFile(params: {
  userId: number;
  conversationId?: number | null;
  projectName: string;
  folderPath?: string;
  filename: string;
  mimeType: string;
  language: string;
  content: string;
  isBinary: boolean;
  sizeBytes: number;
}) {
  let storedContent = params.content;
  let mediaAssetId: number | null = null;
  let mediaUrl = '';

  if (params.isBinary && params.content) {
    const cleanB64 = params.content.includes(',')
      ? params.content.split(',')[1]
      : params.content;
    const buf = Buffer.from(cleanB64, 'base64');
    const stored = await storeMediaBuffer({
      userId: params.userId,
      conversationId: params.conversationId ?? null,
      kind: 'workspace_binary',
      filename: params.filename,
      mimeType: params.mimeType || 'application/octet-stream',
      buffer: buf,
    });
    mediaAssetId = stored.id;
    mediaUrl = stored.url;
    storedContent = '';
  }

  const [created] = await db
    .insert(workspaceFiles)
    .values({
      userId: params.userId,
      conversationId: params.conversationId ?? null,
      projectName: params.projectName,
      folderPath: params.folderPath || '/',
      filename: params.filename,
      mimeType: params.mimeType,
      language: params.language,
      content: storedContent,
      isBinary: params.isBinary,
      sizeBytes: params.sizeBytes,
      mediaAssetId,
      mediaUrl,
    })
    .returning();

  return created;
}

export async function readWorkspaceFileBuffer(file: {
  userId: number;
  mediaAssetId?: number | null;
  isBinary: boolean;
  content: string;
}): Promise<Buffer> {
  if (typeof file.mediaAssetId === 'number') {
    const [asset] = await db
      .select({ dataBase64: mediaAssets.dataBase64 })
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, file.mediaAssetId), eq(mediaAssets.userId, file.userId)))
      .limit(1);
    if (asset?.dataBase64) {
      return Buffer.from(asset.dataBase64, 'base64');
    }
  }
  return file.isBinary
    ? Buffer.from(file.content || '', 'base64')
    : Buffer.from(file.content || '', 'utf8');
}

export async function getMediaAssetByToken(accessToken: string) {
  if (!/^[A-Za-z0-9_-]{16,96}$/.test(accessToken)) return null;
  const [row] = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.accessToken, accessToken))
    .limit(1);
  return row || null;
}

export async function cleanupOrphanMediaAsset(userId: number, mediaAssetId: number | null) {
  if (!mediaAssetId) return;
  const [stillUsedFile] = await db
    .select({ id: workspaceFiles.id })
    .from(workspaceFiles)
    .where(
      and(eq(workspaceFiles.userId, userId), eq(workspaceFiles.mediaAssetId, mediaAssetId))
    )
    .limit(1);
  if (stillUsedFile) return;

  await db
    .delete(mediaAssets)
    .where(and(eq(mediaAssets.id, mediaAssetId), eq(mediaAssets.userId, userId)));
}

function classifyAssetCategory(mimeType: string, filename: string, kind: string):
  | 'images'
  | 'videos'
  | 'documents'
  | 'code'
  | 'attachments' {
  const mime = (mimeType || '').toLowerCase();
  const name = (filename || '').toLowerCase();
  if (kind === 'generated_image' || mime.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(name)) {
    return 'images';
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|mov)$/i.test(name)) {
    return 'videos';
  }
  if (
    mime.includes('pdf') ||
    mime.includes('wordprocessingml') ||
    mime.includes('spreadsheetml') ||
    mime.includes('presentationml') ||
    mime.includes('zip') ||
    /\.(pdf|docx|xlsx|pptx|zip)$/i.test(name)
  ) {
    return 'documents';
  }
  if (kind === 'attachment') {
    return 'attachments';
  }
  return 'code';
}

export async function getUserStorageSummary(
  userId: number,
  limitMb: number
): Promise<StorageSummaryResult> {
  const [mediaRows, fileRows, legacyMsgRows] = await Promise.all([
    db
      .select({
        id: mediaAssets.id,
        accessToken: mediaAssets.accessToken,
        kind: mediaAssets.kind,
        filename: mediaAssets.filename,
        mimeType: mediaAssets.mimeType,
        sizeBytes: mediaAssets.sizeBytes,
        conversationId: mediaAssets.conversationId,
        createdAt: mediaAssets.createdAt,
      })
      .from(mediaAssets)
      .where(eq(mediaAssets.userId, userId))
      .orderBy(desc(mediaAssets.createdAt)),
    db
      .select({
        id: workspaceFiles.id,
        filename: workspaceFiles.filename,
        mimeType: workspaceFiles.mimeType,
        sizeBytes: workspaceFiles.sizeBytes,
        isBinary: workspaceFiles.isBinary,
        mediaAssetId: workspaceFiles.mediaAssetId,
        mediaUrl: workspaceFiles.mediaUrl,
        projectName: workspaceFiles.projectName,
        conversationId: workspaceFiles.conversationId,
        createdAt: workspaceFiles.createdAt,
        updatedAt: workspaceFiles.updatedAt,
      })
      .from(workspaceFiles)
      .where(eq(workspaceFiles.userId, userId))
      .orderBy(desc(workspaceFiles.updatedAt)),
    db
      .select({
        cnt: sql<number>`count(*)::int`,
      })
      .from(messages)
      .where(
        and(
          eq(messages.userId, userId),
          sql`(${messages.generatedImages}::text LIKE '%data:image/%' OR ${messages.attachments}::text LIKE '%dataBase64%')`
        )
      ),
  ]);

  let imagesBytes = 0;
  let videosBytes = 0;
  let documentsBytes = 0;
  let codeBytes = 0;
  let attachmentsBytes = 0;

  let imagesCount = 0;
  let videosCount = 0;
  let documentsCount = 0;
  let codeCount = 0;
  let attachmentsCount = 0;

  const fileProjectByMediaId = new Map<number, string>();
  for (const f of fileRows) {
    if (typeof f.mediaAssetId === 'number' && !fileProjectByMediaId.has(f.mediaAssetId)) {
      fileProjectByMediaId.set(f.mediaAssetId, f.projectName);
    }
  }

  const assets: StorageAssetItem[] = [];

  for (const m of mediaRows) {
    const cat = classifyAssetCategory(m.mimeType, m.filename, m.kind);
    if (cat === 'images') {
      imagesBytes += m.sizeBytes;
      imagesCount += 1;
    } else if (cat === 'videos') {
      videosBytes += m.sizeBytes;
      videosCount += 1;
    } else if (cat === 'documents') {
      documentsBytes += m.sizeBytes;
      documentsCount += 1;
    } else if (cat === 'attachments') {
      attachmentsBytes += m.sizeBytes;
      attachmentsCount += 1;
    } else {
      codeBytes += m.sizeBytes;
      codeCount += 1;
    }

    assets.push({
      id: m.id,
      source: 'media',
      kind: m.kind,
      filename: m.filename,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      url: `/api/media/${m.accessToken}`,
      projectName: fileProjectByMediaId.get(m.id),
      conversationId: m.conversationId,
      createdAt: m.createdAt.toISOString(),
    });
  }

  let legacyInlineBinaryFiles = 0;
  for (const f of fileRows) {
    if (typeof f.mediaAssetId === 'number') {
      // Already counted via mediaAssets so there is zero double counting
      continue;
    }
    if (f.isBinary && f.sizeBytes > 0) {
      legacyInlineBinaryFiles += 1;
    }
    const cat = classifyAssetCategory(
      f.mimeType,
      f.filename,
      f.isBinary ? 'workspace_binary' : 'code'
    );
    if (cat === 'images') {
      imagesBytes += f.sizeBytes;
      imagesCount += 1;
    } else if (cat === 'videos') {
      videosBytes += f.sizeBytes;
      videosCount += 1;
    } else if (cat === 'documents') {
      documentsBytes += f.sizeBytes;
      documentsCount += 1;
    } else {
      codeBytes += f.sizeBytes;
      codeCount += 1;
    }

    assets.push({
      id: f.id,
      source: 'file',
      kind: f.isBinary ? 'workspace_binary' : 'workspace_code',
      filename: f.filename,
      mimeType: f.mimeType,
      sizeBytes: f.sizeBytes,
      url: f.mediaUrl || `/api/files/${f.id}/download`,
      projectName: f.projectName,
      conversationId: f.conversationId,
      createdAt: f.updatedAt.toISOString(),
    });
  }

  assets.sort((a, b) => b.sizeBytes - a.sizeBytes);

  const totalBytes =
    imagesBytes + videosBytes + documentsBytes + codeBytes + attachmentsBytes;
  const limitBytes = Math.max(1, limitMb) * 1024 * 1024;
  const usedPercent = Math.min(100, Math.round((totalBytes / limitBytes) * 100));

  return {
    totalBytes,
    limitBytes,
    limitMb,
    usedPercent,
    legacyInlineCount: (legacyMsgRows[0]?.cnt || 0) + legacyInlineBinaryFiles,
    breakdown: {
      imagesBytes,
      videosBytes,
      documentsBytes,
      codeBytes,
      attachmentsBytes,
    },
    counts: {
      images: imagesCount,
      videos: videosCount,
      documents: documentsCount,
      code: codeCount,
      attachments: attachmentsCount,
    },
    assets: assets.slice(0, 80),
  };
}

export async function compactUserLegacyStorage(userId: number): Promise<{
  migratedFiles: number;
  migratedMessages: number;
}> {
  let migratedFiles = 0;
  let migratedMessages = 0;

  const legacyFiles = await db
    .select()
    .from(workspaceFiles)
    .where(
      and(
        eq(workspaceFiles.userId, userId),
        eq(workspaceFiles.isBinary, true),
        isNull(workspaceFiles.mediaAssetId)
      )
    )
    .limit(80);

  for (const f of legacyFiles) {
    if (!f.content) continue;
    try {
      const cleanB64 = f.content.includes(',') ? f.content.split(',')[1] : f.content;
      const buf = Buffer.from(cleanB64, 'base64');
      const stored = await storeMediaBuffer({
        userId,
        conversationId: f.conversationId ?? null,
        kind: 'workspace_binary',
        filename: f.filename,
        mimeType: f.mimeType || 'application/octet-stream',
        buffer: buf,
      });
      await db
        .update(workspaceFiles)
        .set({
          mediaAssetId: stored.id,
          mediaUrl: stored.url,
          content: '',
          sizeBytes: stored.sizeBytes,
          updatedAt: new Date(),
        })
        .where(and(eq(workspaceFiles.id, f.id), eq(workspaceFiles.userId, userId)));
      migratedFiles += 1;
    } catch {
      // ignore corrupted legacy row
    }
  }

  const legacyMsgs = await db
    .select()
    .from(messages)
    .where(
      and(
        eq(messages.userId, userId),
        sql`(${messages.generatedImages}::text LIKE '%data:image/%' OR ${messages.attachments}::text LIKE '%dataBase64%')`
      )
    )
    .limit(100);

  for (const m of legacyMsgs) {
    let changed = false;
    let nextImages = m.generatedImages || [];
    if (nextImages.some((src) => src.startsWith('data:'))) {
      nextImages = await offloadGeneratedImages({
        userId,
        conversationId: m.conversationId,
        images: nextImages,
      });
      changed = true;
    }

    let nextAtts = m.attachments || [];
    if (nextAtts.some((a) => Boolean(a.dataBase64))) {
      nextAtts = await offloadAttachments({
        userId,
        conversationId: m.conversationId,
        attachments: nextAtts,
      });
      changed = true;
    }

    if (changed) {
      await db
        .update(messages)
        .set({
          generatedImages: nextImages,
          attachments: nextAtts,
        })
        .where(and(eq(messages.id, m.id), eq(messages.userId, userId)));
      migratedMessages += 1;
    }
  }

  return { migratedFiles, migratedMessages };
}

export async function deleteMediaAssetForUser(
  userId: number,
  assetId: number
): Promise<boolean> {
  const [asset] = await db
    .select({
      id: mediaAssets.id,
      accessToken: mediaAssets.accessToken,
      kind: mediaAssets.kind,
    })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.userId, userId)))
    .limit(1);

  if (!asset) return false;

  const targetUrl = `/api/media/${asset.accessToken}`;

  // Remove linked binary workspace files that depend strictly on this asset
  await db
    .delete(workspaceFiles)
    .where(
      and(
        eq(workspaceFiles.userId, userId),
        eq(workspaceFiles.mediaAssetId, assetId),
        eq(workspaceFiles.isBinary, true)
      )
    );

  // Clear references in any remaining workspace files
  await db
    .update(workspaceFiles)
    .set({ mediaAssetId: null, mediaUrl: '' })
    .where(and(eq(workspaceFiles.userId, userId), eq(workspaceFiles.mediaAssetId, assetId)));

  // Clean matching URLs/IDs from message JSON payloads
  const affectedMessages = await db
    .select({
      id: messages.id,
      generatedImages: messages.generatedImages,
      attachments: messages.attachments,
    })
    .from(messages)
    .where(
      and(
        eq(messages.userId, userId),
        sql`(${messages.generatedImages}::text LIKE ${'%' + asset.accessToken + '%'} OR ${messages.attachments}::text LIKE ${'%' + asset.accessToken + '%'})`
      )
    );

  for (const m of affectedMessages) {
    const nextImgs = (m.generatedImages || []).filter((url) => url !== targetUrl);
    const nextAtts = (m.attachments || []).map((att) =>
      att.mediaAssetId === assetId || att.mediaUrl === targetUrl
        ? { ...att, mediaAssetId: undefined, mediaUrl: undefined }
        : att
    );
    await db
      .update(messages)
      .set({ generatedImages: nextImgs, attachments: nextAtts })
      .where(and(eq(messages.id, m.id), eq(messages.userId, userId)));
  }

  await db
    .delete(mediaAssets)
    .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.userId, userId)));

  return true;
}
