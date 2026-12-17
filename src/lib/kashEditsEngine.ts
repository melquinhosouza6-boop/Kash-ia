import { execFile } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ThinkingLevel } from '@google/genai';
import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { mediaAssets } from '../db/schema.ts';
import {
  resolveUniversalModel,
  runUniversalChatWithTools,
  type UniversalHistoryMessage,
} from './aiProviders.ts';
import {
  enhanceImageTo4kWithFfmpeg,
  removeBackgroundFromBuffer,
  stripBase64DataPrefix,
  type KashToolContext,
} from './kashToolsEngine.ts';

const execFileAsync = promisify(execFile);

export type EditAspectRatio = '9:16' | '16:9' | '1:1';
export type EditFilter =
  | 'original'
  | 'cinematografico'
  | 'vibrante'
  | 'pb'
  | 'neon'
  | 'vintage'
  | 'hdr'
  | 'quente'
  | 'frio'
  | 'noir'
  | 'suave';
export type EditTransition =
  | 'cut'
  | 'fade'
  | 'smoothleft'
  | 'wiperight'
  | 'fadeblack'
  | 'slideright';
export type EditCaptionStyle = 'modern_box' | 'bold_outline' | 'minimal_bar';
export type EditCaptionPosition = 'bottom' | 'center' | 'top';
export type EditPhotoMotion = 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'static';
export type EditSoundtrackPreset = 'none' | 'chill' | 'energetic' | 'cinematic';

export interface AudioTrackInput {
  mediaAssetId?: number;
  presetSoundtrack?: EditSoundtrackPreset;
  volume?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
}

export interface TimelineTakeInput {
  id: string;
  title?: string;
  mediaAssetId: number;
  mediaType: 'video' | 'image';
  trimStartSec?: number;
  trimEndSec?: number;
  speed?: number;
  filter?: EditFilter;
  transition?: EditTransition;
  volume?: number;
  muted?: boolean;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  motion?: EditPhotoMotion;
  fadeInSec?: number;
  fadeOutSec?: number;
}

export interface CaptionSegmentInput {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

export interface EditsMediaPoolItem {
  id: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  mediaType: 'video' | 'image' | 'audio';
  url: string;
  createdAt: string;
}

export type KashEditsAiMode = 'auto_caption' | 'plan_takes' | 'smart_cut' | 'auto_edit';

export interface KashEditsPlannedTake {
  title: string;
  prompt: string;
  durationSec: number;
  filter: EditFilter;
  transition: EditTransition;
  speed: number;
  caption: string;
}

export interface KashEditsSmartCutSuggestion {
  takeId: string;
  trimStartSec: number;
  trimEndSec: number;
  speed: number;
  filter: EditFilter;
  transition: EditTransition;
  motion?: EditPhotoMotion;
  reason: string;
}

export interface KashEditsAiResult {
  modelUsed: string;
  directorNotes: string;
  captions?: CaptionSegmentInput[];
  plannedTakes?: KashEditsPlannedTake[];
  cutSuggestions?: KashEditsSmartCutSuggestion[];
  recommendedSoundtrack?: EditSoundtrackPreset;
  recommendedCaptionStyle?: EditCaptionStyle;
}

const FONT_CANDIDATES = [
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
  '/usr/share/fonts/truetype/freefont/FreeSansBold.ttf',
];

async function resolveDrawtextFontPath(): Promise<string | null> {
  for (const candidate of FONT_CANDIDATES) {
    try {
      await fsp.access(candidate);
      return candidate;
    } catch {
      // try next
    }
  }
  return null;
}

function resolveDimensions(aspectRatio: EditAspectRatio): { width: number; height: number } {
  if (aspectRatio === '9:16') return { width: 720, height: 1280 };
  if (aspectRatio === '1:1') return { width: 960, height: 960 };
  return { width: 1280, height: 720 };
}

function buildColorFilterExpr(
  filter: EditFilter | undefined,
  adjust?: { brightness?: number; contrast?: number; saturation?: number }
): string {
  const parts: string[] = [];
  switch (filter) {
    case 'cinematografico':
      parts.push('eq=contrast=1.12:saturation=0.92:brightness=-0.02,colorbalance=rs=-0.02:gs=0.0:bs=0.04');
      break;
    case 'vibrante':
      parts.push('eq=contrast=1.10:saturation=1.35:brightness=0.02');
      break;
    case 'pb':
      parts.push('hue=s=0,eq=contrast=1.18:brightness=0.01');
      break;
    case 'neon':
      parts.push('eq=contrast=1.18:saturation=1.45,colorbalance=rs=0.05:gs=-0.03:bs=0.08');
      break;
    case 'vintage':
      parts.push('eq=contrast=0.94:saturation=0.78:brightness=0.02,colorbalance=rs=0.08:gs=0.03:bs=-0.06');
      break;
    case 'hdr':
      parts.push('eq=contrast=1.22:saturation=1.20:gamma=0.96,unsharp=5:5:0.75:5:5:0.0');
      break;
    case 'quente':
      parts.push('eq=contrast=1.06:saturation=1.16:brightness=0.02,colorbalance=rs=0.09:gs=0.03:bs=-0.07');
      break;
    case 'frio':
      parts.push('eq=contrast=1.08:saturation=1.05,colorbalance=rs=-0.07:gs=0.01:bs=0.09');
      break;
    case 'noir':
      parts.push('hue=s=0,eq=contrast=1.34:brightness=-0.04,unsharp=3:3:0.45:3:3:0.0');
      break;
    case 'suave':
      parts.push('eq=contrast=0.93:saturation=0.88:brightness=0.04:gamma=1.05');
      break;
    default:
      break;
  }

  const br = Math.max(-0.5, Math.min(0.5, Number(adjust?.brightness) || 0));
  const ct = Math.max(0.5, Math.min(1.8, Number(adjust?.contrast ?? 1) || 1));
  const sat = Math.max(0, Math.min(2.0, Number(adjust?.saturation ?? 1) || 1));
  if (Math.abs(br) > 0.01 || Math.abs(ct - 1) > 0.01 || Math.abs(sat - 1) > 0.01) {
    parts.push(`eq=brightness=${br.toFixed(2)}:contrast=${ct.toFixed(2)}:saturation=${sat.toFixed(2)}`);
  }

  return parts.join(',');
}

function buildPhotoMotionFilter(
  motion: EditPhotoMotion | undefined,
  index: number,
  width: number,
  height: number,
  totalFrames: number
): string[] {
  const chosen: EditPhotoMotion =
    motion || (index % 2 === 0 ? 'zoom_in' : 'zoom_out');
  if (chosen === 'static') {
    return [
      `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos`,
      `crop=${width}:${height}`,
      'setsar=1',
      'fps=30',
    ];
  }

  const frames = Math.max(24, totalFrames);
  let zoomPan = '';
  if (chosen === 'zoom_out') {
    zoomPan = `zoompan=z='if(lte(zoom,1.0),1.16,max(1.0,zoom-0.0015))':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=30`;
  } else if (chosen === 'pan_left') {
    zoomPan = `zoompan=z='1.14':d=${frames}:x='(iw-iw/zoom)*(1-on/${frames})':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=30`;
  } else if (chosen === 'pan_right') {
    zoomPan = `zoompan=z='1.14':d=${frames}:x='(iw-iw/zoom)*(on/${frames})':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=30`;
  } else {
    zoomPan = `zoompan=z='min(zoom+0.0016,1.16)':d=${frames}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${width}x${height}:fps=30`;
  }

  return [
    'format=rgb24',
    `scale=${width * 2}:${height * 2}:force_original_aspect_ratio=increase:flags=lanczos`,
    `crop=${width * 2}:${height * 2}`,
    'setsar=1',
    zoomPan,
  ];
}

function buildAtempoChain(speed: number): string {
  const clamped = Math.min(2.5, Math.max(0.5, speed));
  if (Math.abs(clamped - 1) < 0.01) return '';
  if (clamped >= 0.5 && clamped <= 2.0) {
    return `atempo=${clamped.toFixed(3)}`;
  }
  // > 2.0: split into two sequential atempo stages
  const first = Math.sqrt(clamped);
  return `atempo=${first.toFixed(3)},atempo=${first.toFixed(3)}`;
}

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, sec);
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(Math.min(999, Math.max(0, n))).padStart(3, '0');
  return `${pad2(hours)}:${pad2(mins)}:${pad2(secs)},${pad3(ms)}`;
}

export function buildSrtFromCaptions(captions: CaptionSegmentInput[]): string {
  if (!captions.length) return '';
  const sorted = [...captions]
    .filter((c) => String(c.text || '').trim().length > 0)
    .sort((a, b) => a.startSec - b.startSec);
  return sorted
    .map((cap, idx) => {
      const start = Math.max(0, Number(cap.startSec) || 0);
      const end = Math.max(start + 0.4, Number(cap.endSec) || start + 2);
      return `${idx + 1}\n${formatSrtTimestamp(start)} --> ${formatSrtTimestamp(end)}\n${cap.text.trim()}\n`;
    })
    .join('\n');
}

function escapeDrawtextText(raw: string): string {
  return String(raw || '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, '\u2019')
    .replace(/:/g, '\\:')
    .replace(/%/g, '\\%')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function wrapCaptionLines(raw: string, maxCharsPerLine = 28): string[] {
  const clean = String(raw || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 110);
  if (!clean) return [];
  if (clean.length <= maxCharsPerLine) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    if (!current) {
      current = w;
    } else if (current.length + 1 + w.length <= maxCharsPerLine) {
      current = `${current} ${w}`;
    } else {
      lines.push(current);
      current = w;
      if (lines.length >= 2) break;
    }
  }
  if (current && lines.length < 2) lines.push(current);
  return lines.slice(0, 2);
}

function buildDrawtextFilters(
  captions: CaptionSegmentInput[],
  style: EditCaptionStyle,
  fontPath: string | null,
  targetHeight: number,
  captionPosition: EditCaptionPosition = 'bottom'
): string[] {
  const filters: string[] = [];
  const baseFontSize = targetHeight >= 1100 ? 44 : targetHeight >= 900 ? 38 : 34;

  for (const seg of captions) {
    const lines = wrapCaptionLines(seg.text, 28);
    if (!lines.length) continue;
    const start = Math.max(0, Number(seg.startSec) || 0).toFixed(2);
    const end = Math.max(Number(start) + 0.4, Number(seg.endSec) || Number(start) + 2).toFixed(2);
    const fontPart = fontPath ? `fontfile='${fontPath}':` : '';
    const lineStep = Math.round(baseFontSize * 1.32);

    lines.forEach((line, lineIdx) => {
      const escaped = escapeDrawtextText(line);
      if (!escaped) return;
      const offsetPx =
        lines.length === 2
          ? lineIdx === 0
            ? -Math.round(lineStep * 0.55)
            : Math.round(lineStep * 0.55)
          : 0;
      const offsetSign = offsetPx >= 0 ? `+${offsetPx}` : `${offsetPx}`;

      let baseY = targetHeight >= 1100 ? 'h-h*0.18' : 'h-h*0.14';
      if (captionPosition === 'top') {
        baseY = targetHeight >= 1100 ? 'h*0.11' : 'h*0.09';
      } else if (captionPosition === 'center') {
        baseY = '(h-text_h)/2';
      } else if (style === 'minimal_bar') {
        baseY = 'h-h*0.11';
      }

      const yExpr = `${baseY}${offsetPx !== 0 ? offsetSign : ''}`;

      if (style === 'modern_box') {
        filters.push(
          `drawtext=${fontPart}text='${escaped}':fontsize=${baseFontSize}:fontcolor=white:box=1:boxcolor=black@0.68:boxborderw=14:x=(w-text_w)/2:y=${yExpr}:enable='between(t,${start},${end})'`
        );
      } else if (style === 'bold_outline') {
        filters.push(
          `drawtext=${fontPart}text='${escaped}':fontsize=${baseFontSize + 4}:fontcolor=#FFE84D:borderw=4:bordercolor=black:shadowx=2:shadowy=2:shadowcolor=black@0.8:x=(w-text_w)/2:y=${yExpr}:enable='between(t,${start},${end})'`
        );
      } else {
        filters.push(
          `drawtext=${fontPart}text='${escaped}':fontsize=${Math.max(26, baseFontSize - 4)}:fontcolor=white:box=1:boxcolor=#0b0f17@0.82:boxborderw=10:x=(w-text_w)/2:y=${yExpr}:enable='between(t,${start},${end})'`
        );
      }
    });
  }
  return filters;
}

async function probeHasAudioStream(filePath: string): Promise<boolean> {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-select_streams',
        'a',
        '-show_entries',
        'stream=codec_type',
        '-of',
        'csv=p=0',
        filePath,
      ],
      { timeout: 10_000 }
    );
    return stdout.trim().length > 0;
  } catch {
    return false;
  }
}

export async function probeMediaDurationSec(buffer: Buffer, mimeType: string): Promise<number> {
  if (!mimeType.startsWith('video/') && !mimeType.startsWith('audio/')) return 4;
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-probe-'));
  const ext = mimeType.includes('webm')
    ? 'webm'
    : mimeType.includes('quicktime')
    ? 'mov'
    : mimeType.includes('mpeg') || mimeType.includes('mp3')
    ? 'mp3'
    : mimeType.includes('wav')
    ? 'wav'
    : mimeType.includes('ogg')
    ? 'ogg'
    : mimeType.includes('m4a') || mimeType.includes('mp4')
    ? 'mp4'
    : 'mp4';
  const filePath = path.join(tmpDir, `clip.${ext}`);
  try {
    await fsp.writeFile(filePath, buffer);
    const { stdout } = await execFileAsync(
      'ffprobe',
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 10_000 }
    );
    const parsed = Number.parseFloat(stdout.trim());
    if (Number.isFinite(parsed) && parsed > 0.2) {
      return Number(Math.min(300, parsed).toFixed(2));
    }
    return 4;
  } catch {
    return 4;
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function listUserEditsMediaPool(userId: number): Promise<EditsMediaPoolItem[]> {
  const rows = await db
    .select({
      id: mediaAssets.id,
      filename: mediaAssets.filename,
      mimeType: mediaAssets.mimeType,
      sizeBytes: mediaAssets.sizeBytes,
      accessToken: mediaAssets.accessToken,
      createdAt: mediaAssets.createdAt,
    })
    .from(mediaAssets)
    .where(
      and(
        eq(mediaAssets.userId, userId),
        or(
          sql`${mediaAssets.mimeType} LIKE 'video/%'`,
          sql`${mediaAssets.mimeType} LIKE 'image/%'`,
          sql`${mediaAssets.mimeType} LIKE 'audio/%'`
        )
      )
    )
    .orderBy(desc(mediaAssets.createdAt))
    .limit(50);

  return rows.map((r) => ({
    id: r.id,
    filename: r.filename,
    mimeType: r.mimeType,
    sizeBytes: r.sizeBytes,
    mediaType: r.mimeType.startsWith('video/')
      ? 'video'
      : r.mimeType.startsWith('audio/')
      ? 'audio'
      : 'image',
    url: `/api/media/${r.accessToken}`,
    createdAt: r.createdAt.toISOString(),
  }));
}

export async function enhanceEditsPhotoAsset(params: {
  userId: number;
  mediaAssetId: number;
  mode?: 'enhance_4k' | 'remove_bg';
  prompt?: string;
}): Promise<{
  buffer: Buffer;
  mimeType: string;
  filename: string;
  caption: string;
  modelUsed: string;
}> {
  const [asset] = await db
    .select({
      id: mediaAssets.id,
      filename: mediaAssets.filename,
      mimeType: mediaAssets.mimeType,
      dataBase64: mediaAssets.dataBase64,
    })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.id, params.mediaAssetId), eq(mediaAssets.userId, params.userId)))
    .limit(1);

  if (!asset?.dataBase64) {
    throw new Error('Imagem não encontrada na sua biblioteca.');
  }
  if (!asset.mimeType.startsWith('image/')) {
    throw new Error('Esta edição visual no editor se aplica apenas a fotos/imagens.');
  }

  const rawBuf = Buffer.from(stripBase64DataPrefix(asset.dataBase64), 'base64');
  const isRemoveBg = params.mode === 'remove_bg';
  const result = isRemoveBg
    ? await removeBackgroundFromBuffer({
        imageBuffer: rawBuf,
        mimeType: asset.mimeType,
        prompt: params.prompt?.trim() || 'remover fundo com recorte transparente',
      })
    : await enhanceImageTo4kWithFfmpeg(
        rawBuf,
        asset.mimeType,
        params.prompt?.trim() || 'aprimorar foto em 4K nitidez contraste e cor natural'
      );

  const first = result.images[0];
  if (!first) {
    throw new Error(
      isRemoveBg
        ? 'Não foi possível remover o fundo desta imagem.'
        : 'Não foi possível processar a imagem aprimorada.'
    );
  }

  let outMime = isRemoveBg ? 'image/png' : 'image/jpeg';
  let outB64 = first;
  if (first.startsWith('data:')) {
    const match = first.match(/^data:([^;,]+);base64,([\s\S]+)$/i);
    if (match) {
      outMime = match[1].toLowerCase();
      outB64 = match[2];
    }
  }
  const outBuffer = Buffer.from(stripBase64DataPrefix(outB64), 'base64');
  const baseName = asset.filename.replace(/\.[a-z0-9]+$/i, '').slice(0, 40) || 'foto';
  const ext = isRemoveBg || outMime.includes('png') ? 'png' : 'jpg';
  const suffix = isRemoveBg ? 'sem_fundo' : '4k';
  return {
    buffer: outBuffer,
    mimeType: isRemoveBg ? 'image/png' : outMime,
    filename: `${baseName}_${suffix}_${Date.now().toString().slice(-4)}.${ext}`,
    caption: result.caption,
    modelUsed: result.modelUsed,
  };
}

export async function renderKashEditsTimeline(params: {
  userId: number;
  projectTitle?: string;
  aspectRatio: EditAspectRatio;
  takes: TimelineTakeInput[];
  captions: CaptionSegmentInput[];
  captionStyle: EditCaptionStyle;
  captionPosition?: EditCaptionPosition;
  burnCaptions: boolean;
  audioTrack?: AudioTrackInput;
  signal?: AbortSignal;
}): Promise<{
  videoBuffer: Buffer;
  filename: string;
  mimeType: string;
  durationSeconds: number;
  srtContent: string;
  srtFilename: string;
}> {
  if (!params.takes.length) {
    throw new Error('Adicione pelo menos 1 take na timeline para exportar.');
  }

  const assetIds = Array.from(
    new Set(
      [
        ...params.takes.map((t) => Number(t.mediaAssetId)),
        ...(params.audioTrack?.mediaAssetId ? [Number(params.audioTrack.mediaAssetId)] : []),
      ].filter(Boolean)
    )
  );
  const ownedAssets = await db
    .select({
      id: mediaAssets.id,
      mimeType: mediaAssets.mimeType,
      dataBase64: mediaAssets.dataBase64,
    })
    .from(mediaAssets)
    .where(and(eq(mediaAssets.userId, params.userId), inArray(mediaAssets.id, assetIds)));

  const assetMap = new Map(ownedAssets.map((a) => [a.id, a]));
  const { width, height } = resolveDimensions(params.aspectRatio);
  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'kash-edits-render-'));
  const execOpts = { timeout: 180_000, signal: params.signal };

  try {
    const renderedSegments: Array<{
      path: string;
      durationSec: number;
      transition: EditTransition;
    }> = [];

    for (let i = 0; i < params.takes.length; i++) {
      const take = params.takes[i];
      const asset = assetMap.get(Number(take.mediaAssetId));
      if (!asset?.dataBase64) {
        throw new Error(`Mídia do take ${i + 1} não encontrada ou sem permissão.`);
      }

      const rawBuf = Buffer.from(stripBase64DataPrefix(asset.dataBase64), 'base64');
      const isVideo = asset.mimeType.startsWith('video/');
      const ext = isVideo
        ? asset.mimeType.includes('webm')
          ? 'webm'
          : asset.mimeType.includes('quicktime')
          ? 'mov'
          : 'mp4'
        : asset.mimeType.includes('webp')
        ? 'webp'
        : asset.mimeType.includes('jpeg') || asset.mimeType.includes('jpg')
        ? 'jpg'
        : 'png';

      const inPath = path.join(tmpDir, `in_${i}.${ext}`);
      const segPath = path.join(tmpDir, `seg_${i}.mp4`);
      await fsp.writeFile(inPath, rawBuf);

      const trimStart = Math.max(0, Number(take.trimStartSec) || 0);
      const rawDur = isVideo
        ? await probeMediaDurationSec(rawBuf, asset.mimeType)
        : Math.max(1.5, Math.min(15, Number(take.trimEndSec) || 4));
      const trimEnd = Math.min(
        Math.max(trimStart + 0.6, Number(take.trimEndSec) || rawDur),
        isVideo ? rawDur : 15
      );
      const rawClipSpan = Math.max(0.6, trimEnd - trimStart);
      const speed = Math.min(2.0, Math.max(0.5, Number(take.speed) || 1));
      const effectiveDur = Number(Math.max(0.6, rawClipSpan / speed).toFixed(2));
      const colorExpr = buildColorFilterExpr(take.filter, {
        brightness: take.brightness,
        contrast: take.contrast,
        saturation: take.saturation,
      });
      const fadeInSec = Math.max(0, Math.min(2, Number(take.fadeInSec) || 0));
      const fadeOutSec = Math.max(0, Math.min(2, Number(take.fadeOutSec) || 0));
      const vFadeParts: string[] = [];
      const aFadeParts: string[] = [];
      if (fadeInSec > 0.05 && effectiveDur > fadeInSec + 0.15) {
        vFadeParts.push(`fade=t=in:st=0:d=${fadeInSec.toFixed(2)}`);
        aFadeParts.push(`afade=t=in:st=0:d=${fadeInSec.toFixed(2)}`);
      }
      if (fadeOutSec > 0.05 && effectiveDur > fadeOutSec + 0.15) {
        const stOut = Math.max(0.1, effectiveDur - fadeOutSec).toFixed(2);
        vFadeParts.push(`fade=t=out:st=${stOut}:d=${fadeOutSec.toFixed(2)}`);
        aFadeParts.push(`afade=t=out:st=${stOut}:d=${fadeOutSec.toFixed(2)}`);
      }

      if (!isVideo) {
        const totalFrames = Math.max(24, Math.round(effectiveDur * 30));
        const motionFilters = buildPhotoMotionFilter(
          take.motion,
          i,
          width,
          height,
          totalFrames
        );
        const vf = [
          ...motionFilters,
          ...(colorExpr ? [colorExpr] : []),
          ...vFadeParts,
          'format=yuv420p',
        ].join(',');

        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-loop',
            '1',
            '-i',
            inPath,
            '-f',
            'lavfi',
            '-i',
            'anullsrc=channel_layout=stereo:sample_rate=44100',
            '-vf',
            vf,
            '-t',
            String(effectiveDur),
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-shortest',
            segPath,
          ],
          execOpts
        );
      } else {
        const hasAudio = await probeHasAudioStream(inPath);
        const setPts = `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`;
        const vf = [
          `scale=${width}:${height}:force_original_aspect_ratio=increase:flags=lanczos`,
          `crop=${width}:${height}`,
          'setsar=1',
          'fps=30',
          setPts,
          ...(colorExpr ? [colorExpr] : []),
          ...vFadeParts,
          'format=yuv420p',
        ].join(',');

        const args = ['-y', '-ss', trimStart.toFixed(2), '-t', rawClipSpan.toFixed(2), '-i', inPath];

        if (hasAudio && !take.muted && (take.volume ?? 1) > 0) {
          const vol = Math.min(2, Math.max(0.05, Number(take.volume ?? 1)));
          const atempo = buildAtempoChain(speed);
          const afParts = [
            ...(atempo ? [atempo] : []),
            `volume=${vol.toFixed(2)}`,
            ...aFadeParts,
            'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo',
          ];
          args.push(
            '-vf',
            vf,
            '-af',
            afParts.join(','),
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-t',
            String(effectiveDur),
            segPath
          );
        } else {
          args.push(
            '-f',
            'lavfi',
            '-i',
            'anullsrc=channel_layout=stereo:sample_rate=44100',
            '-map',
            '0:v:0',
            '-map',
            '1:a:0',
            '-vf',
            vf,
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-t',
            String(effectiveDur),
            '-shortest',
            segPath
          );
        }

        await execFileAsync('ffmpeg', args, execOpts);
      }

      renderedSegments.push({
        path: segPath,
        durationSec: effectiveDur,
        transition: take.transition || 'cut',
      });
    }

    const joinedPath = path.join(tmpDir, 'joined.mp4');
    let totalDuration = 0;

    if (renderedSegments.length === 1) {
      await fsp.copyFile(renderedSegments[0].path, joinedPath);
      totalDuration = renderedSegments[0].durationSec;
    } else {
      const transitionDur = 0.35;
      const canXfade = renderedSegments.every((s) => s.durationSec > transitionDur + 0.35);
      let xfadeDone = false;

      if (canXfade) {
        try {
          const inputs: string[] = [];
          for (const seg of renderedSegments) {
            inputs.push('-i', seg.path);
          }

          const filterParts: string[] = [];
          let vPrev = '[0:v]';
          let aPrev = '[0:a]';
          let offset = renderedSegments[0].durationSec - transitionDur;

          for (let i = 1; i < renderedSegments.length; i++) {
            const tr = renderedSegments[i].transition;
            const xfadeTr = tr === 'cut' ? 'fade' : tr;
            const trDur = tr === 'cut' ? 0.04 : transitionDur;
            if (tr === 'cut') {
              offset += transitionDur - trDur;
            }
            const vOut = i === renderedSegments.length - 1 ? '[vout]' : `[vx${i}]`;
            const aOut = i === renderedSegments.length - 1 ? '[aout]' : `[ax${i}]`;
            filterParts.push(
              `${vPrev}[${i}:v]xfade=transition=${xfadeTr}:duration=${trDur.toFixed(2)}:offset=${Math.max(0.1, offset).toFixed(2)}${vOut}`
            );
            filterParts.push(
              `${aPrev}[${i}:a]acrossfade=d=${trDur.toFixed(2)}:c1=tri:c2=tri${aOut}`
            );
            vPrev = vOut;
            aPrev = aOut;
            offset += renderedSegments[i].durationSec - trDur;
          }

          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              ...inputs,
              '-filter_complex',
              filterParts.join(';'),
              '-map',
              '[vout]',
              '-map',
              '[aout]',
              '-c:v',
              'libx264',
              '-preset',
              'veryfast',
              '-crf',
              '21',
              '-c:a',
              'aac',
              '-b:a',
              '128k',
              '-movflags',
              '+faststart',
              joinedPath,
            ],
            execOpts
          );
          totalDuration = Math.max(
            1,
            Number((offset + transitionDur).toFixed(2))
          );
          xfadeDone = true;
        } catch {
          xfadeDone = false;
        }
      }

      if (!xfadeDone) {
        const listPath = path.join(tmpDir, 'concat.txt');
        await fsp.writeFile(
          listPath,
          renderedSegments.map((s) => `file '${s.path}'`).join('\n'),
          'utf8'
        );
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-f',
            'concat',
            '-safe',
            '0',
            '-i',
            listPath,
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-c:a',
            'aac',
            '-b:a',
            '128k',
            '-movflags',
            '+faststart',
            joinedPath,
          ],
          execOpts
        );
        totalDuration = Number(
          renderedSegments.reduce((acc, s) => acc + s.durationSec, 0).toFixed(2)
        );
      }
    }

    const cleanCaptions = (params.captions || []).filter((c) => String(c.text || '').trim());
    const srtContent = buildSrtFromCaptions(cleanCaptions);
    const captionedPath = path.join(tmpDir, 'captioned.mp4');

    if (params.burnCaptions && cleanCaptions.length > 0) {
      const fontPath = await resolveDrawtextFontPath();
      const drawFilters = buildDrawtextFilters(
        cleanCaptions,
        params.captionStyle,
        fontPath,
        height,
        params.captionPosition || 'bottom'
      );
      if (drawFilters.length > 0) {
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-i',
            joinedPath,
            '-vf',
            `${drawFilters.join(',')},format=yuv420p`,
            '-c:v',
            'libx264',
            '-preset',
            'veryfast',
            '-crf',
            '21',
            '-c:a',
            'copy',
            '-movflags',
            '+faststart',
            captionedPath,
          ],
          execOpts
        );
      } else {
        await fsp.copyFile(joinedPath, captionedPath);
      }
    } else {
      await fsp.copyFile(joinedPath, captionedPath);
    }

    // Track 3: Optional Background Soundtrack (uploaded audio asset OR preset mood synthesis)
    const outPath = path.join(tmpDir, 'final.mp4');
    const track = params.audioTrack;
    const trackVol = Math.min(1.5, Math.max(0.05, Number(track?.volume ?? 0.35)));
    const trackFadeIn = Math.max(0, Math.min(3, Number(track?.fadeInSec ?? 0.4)));
    const trackFadeOut = Math.max(0, Math.min(3, Number(track?.fadeOutSec ?? 0.6)));
    const fadeOutStart = Math.max(0.1, totalDuration - trackFadeOut).toFixed(2);

    let mixedDone = false;
    if (track?.mediaAssetId) {
      const bgAsset = assetMap.get(Number(track.mediaAssetId));
      if (bgAsset?.dataBase64) {
        const bgExt = bgAsset.mimeType.includes('wav')
          ? 'wav'
          : bgAsset.mimeType.includes('webm')
          ? 'webm'
          : bgAsset.mimeType.includes('ogg')
          ? 'ogg'
          : bgAsset.mimeType.includes('mp4')
          ? 'm4a'
          : 'mp3';
        const bgPath = path.join(tmpDir, `bg_music.${bgExt}`);
        await fsp.writeFile(
          bgPath,
          Buffer.from(stripBase64DataPrefix(bgAsset.dataBase64), 'base64')
        );
        const bgHasAudio = await probeHasAudioStream(bgPath);
        if (bgHasAudio) {
          const afFade =
            totalDuration > trackFadeIn + trackFadeOut + 0.4
              ? `,afade=t=in:st=0:d=${trackFadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart}:d=${trackFadeOut.toFixed(2)}`
              : '';
          try {
            await execFileAsync(
              'ffmpeg',
              [
                '-y',
                '-i',
                captionedPath,
                '-stream_loop',
                '-1',
                '-i',
                bgPath,
                '-filter_complex',
                `[1:a]atrim=0:${totalDuration.toFixed(2)},asetpts=PTS-STARTPTS,volume=${trackVol.toFixed(2)}${afFade},aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`,
                '-map',
                '0:v:0',
                '-map',
                '[aout]',
                '-c:v',
                'copy',
                '-c:a',
                'aac',
                '-b:a',
                '160k',
                '-shortest',
                '-movflags',
                '+faststart',
                outPath,
              ],
              execOpts
            );
            mixedDone = true;
          } catch {
            mixedDone = false;
          }
        }
      }
    } else if (track?.presetSoundtrack && track.presetSoundtrack !== 'none') {
      const moodExpr =
        track.presetSoundtrack === 'energetic'
          ? 'aevalsrc=0.22*sin(2*PI*130*t)*(0.5+0.5*sin(2*PI*2.2*t))+0.14*sin(2*PI*195*t)+0.08*sin(2*PI*260*t):s=44100:c=stereo'
          : track.presetSoundtrack === 'cinematic'
          ? 'aevalsrc=0.28*sin(2*PI*65*t)+0.16*sin(2*PI*98*t)*(0.65+0.35*sin(2*PI*0.35*t))+0.10*sin(2*PI*146.8*t):s=44100:c=stereo'
          : 'aevalsrc=0.20*sin(2*PI*110*t)+0.15*sin(2*PI*164.8*t)*(0.7+0.3*sin(2*PI*0.5*t))+0.09*sin(2*PI*220*t):s=44100:c=stereo';
      const afFade =
        totalDuration > trackFadeIn + trackFadeOut + 0.4
          ? `,afade=t=in:st=0:d=${trackFadeIn.toFixed(2)},afade=t=out:st=${fadeOutStart}:d=${trackFadeOut.toFixed(2)}`
          : '';
      try {
        await execFileAsync(
          'ffmpeg',
          [
            '-y',
            '-i',
            captionedPath,
            '-f',
            'lavfi',
            '-t',
            totalDuration.toFixed(2),
            '-i',
            moodExpr,
            '-filter_complex',
            `[1:a]lowpass=f=1800,volume=${(trackVol * 0.45).toFixed(2)}${afFade},aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[aout]`,
            '-map',
            '0:v:0',
            '-map',
            '[aout]',
            '-c:v',
            'copy',
            '-c:a',
            'aac',
            '-b:a',
            '160k',
            '-shortest',
            '-movflags',
            '+faststart',
            outPath,
          ],
          execOpts
        );
        mixedDone = true;
      } catch {
        mixedDone = false;
      }
    }

    if (!mixedDone) {
      await fsp.copyFile(captionedPath, outPath);
    }

    const videoBuffer = await fsp.readFile(outPath);
    const slug = (params.projectTitle || 'kash_edits')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 32) || 'kash_edits';
    const stamp = Date.now().toString().slice(-6);

    return {
      videoBuffer,
      filename: `${slug}_${stamp}.mp4`,
      mimeType: 'video/mp4',
      durationSeconds: Math.max(1, Math.round(totalDuration)),
      srtContent,
      srtFilename: `${slug}_${stamp}.srt`,
    };
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

function extractJsonBlock(raw: string): Record<string, unknown> {
  const withoutThink = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : withoutThink;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('A IA não retornou estrutura JSON válida.');
  }
  const rawSlice = candidate.slice(start, end + 1);
  try {
    return JSON.parse(rawSlice) as Record<string, unknown>;
  } catch {
    const repaired = rawSlice
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/\r?\n/g, (m, offset, str) => {
        const prefix = str.slice(0, offset);
        const quotes = (prefix.match(/(?<!\\)"/g) || []).length;
        return quotes % 2 === 1 ? '\\n' : m;
      });
    try {
      return JSON.parse(repaired) as Record<string, unknown>;
    } catch {
      throw new Error('A IA retornou JSON malformado. Tente novamente.');
    }
  }
}

export async function runKashEditsAiDirector(params: {
  userId: number;
  modelId: string;
  mode: KashEditsAiMode;
  prompt: string;
  aspectRatio?: EditAspectRatio;
  takesSummary?: Array<{ id: string; title: string; mediaType: 'video' | 'image'; durationSec: number }>;
  signal?: AbortSignal;
}): Promise<KashEditsAiResult> {
  const safeModelId = resolveUniversalModel(params.modelId || 'gemini-4-hydrogen-thinking').id;
  const aspectRatio = params.aspectRatio || '9:16';
  const takesJson = JSON.stringify(params.takesSummary || [], null, 2);

  let modeInstruction = '';
  if (params.mode === 'auto_caption') {
    modeInstruction = `Modo: LEGENDAS AUTOMÁTICAS DE ALTA RETENÇÃO (${aspectRatio}).
Crie legendas curtas, magnéticas e perfeitamente sincronizadas com a duração real de cada take na timeline (sem ultrapassar a duração total e sem sobreposição de tempos).
Cada legenda deve ter no máximo 6 palavras fortes (ideal 2 a 5 palavras) em português natural, começando com um gancho forte em 0.0s.
Retorne JSON estrito neste formato:
{
  "directorNotes": "Resumo estratégico das legendas e retenção criadas",
  "captions": [
    { "id": "cap_1", "startSec": 0.0, "endSec": 1.8, "text": "Texto curto impactante" }
  ]
}`;
  } else if (params.mode === 'plan_takes') {
    modeInstruction = `Modo: DIRETOR DE ROTEIRO & STORYBOARD DE TAKES (${aspectRatio}).
Transforme a ideia do usuário em 3 a 4 takes cinematográficos coesos para Reels/TikTok/YouTube, começando pelo Take 1 como gancho visual irresistível.
Em cada take:
- Escreva \`prompt\` em inglês técnico de cinema/vídeo (sujeito específico, ação física contínua, luz, lente e movimento suave de câmera como dolly push-in, tracking lateral ou tilt lento) para o gerador produzir movimentos limpos e zero distorção.
- Varie os ângulos entre takes (ex: detalhe macro -> plano médio dinâmico -> plano aberto épico).
- Escolha \`filter\` entre: original, cinematografico, vibrante, pb, neon, vintage, hdr, quente, frio, noir, suave.
- Escolha \`transition\` entre: cut, fade, smoothleft, wiperight, fadeblack, slideright.
- Crie \`caption\` curta em português (2 a 5 palavras) com força narrativa.
Retorne JSON estrito neste formato:
{
  "directorNotes": "Visão criativa, gancho de abertura e ritmo sugerido",
  "plannedTakes": [
    {
      "title": "Take 1 - Gancho Visual",
      "prompt": "Detailed English visual prompt with continuous motion and steady camera movement",
      "durationSec": 3,
      "filter": "cinematografico",
      "transition": "fade",
      "speed": 1,
      "caption": "Legenda curta de impacto"
    }
  ]
}`;
  } else if (params.mode === 'auto_edit') {
    modeInstruction = `Modo: EDIÇÃO MÁGICA COMPLETA EM 1 CLIQUE (Auto Edit Pro · ${aspectRatio}).
Analise todos os takes da timeline e aplique um pacote completo de direção profissional:
1. Para cada take existente (\`cutSuggestions\`), ajuste \`trimStartSec\`, \`trimEndSec\` dentro da duração real, velocidade (\`speed\` 0.85..1.35), \`filter\` (entre original, cinematografico, vibrante, pb, neon, vintage, hdr, quente, frio, noir, suave), \`transition\`, e \`motion\` para fotos (entre zoom_in, zoom_out, pan_left, pan_right, static).
2. Crie \`captions\` curtas e sincronizadas ao longo da duração editada total em português natural.
3. Recomende \`recommendedSoundtrack\` (entre: chill, energetic, cinematic, none) e \`recommendedCaptionStyle\` (entre: modern_box, bold_outline, minimal_bar).
Retorne JSON estrito neste formato:
{
  "directorNotes": "Explicação do estilo cinematográfico, cortes, trilha e legendas aplicados",
  "recommendedSoundtrack": "cinematic",
  "recommendedCaptionStyle": "bold_outline",
  "cutSuggestions": [
    {
      "takeId": "id_existente",
      "trimStartSec": 0.1,
      "trimEndSec": 3.0,
      "speed": 1.1,
      "filter": "cinematografico",
      "transition": "smoothleft",
      "motion": "zoom_in",
      "reason": "Motivo objetivo do ajuste"
    }
  ],
  "captions": [
    { "id": "cap_1", "startSec": 0.0, "endSec": 1.8, "text": "Gancho inicial forte" }
  ]
}`;
  } else {
    modeInstruction = `Modo: CORTES INTELIGENTES & RITMO PROFISSIONAL (Smart Cut · ${aspectRatio}).
Analise cuidadosamente a lista de takes existentes na timeline (ids e durationSec reais).
Para cada take, calcule \`trimStartSec\` e \`trimEndSec\` válidos dentro de \`0 <= trimStartSec < trimEndSec <= durationSec\` (removendo pausas mortas no início/fim), ajuste \`speed\` (entre 0.85 para câmera lenta dramática e 1.3 para energia), escolha paleta de \`filter\` coesa (entre original, cinematografico, vibrante, pb, neon, vintage, hdr, quente, frio, noir, suave), \`transition\` fluida e \`motion\` para fotos (zoom_in, zoom_out, pan_left, pan_right, static).
Retorne JSON estrito neste formato:
{
  "directorNotes": "Diagnóstico técnico do ritmo, cortes e estética aplicada",
  "cutSuggestions": [
    {
      "takeId": "id_existente",
      "trimStartSec": 0.2,
      "trimEndSec": 2.8,
      "speed": 1.15,
      "filter": "vibrante",
      "transition": "smoothleft",
      "motion": "zoom_in",
      "reason": "Motivo objetivo do corte e ritmo"
    }
  ]
}`;
  }

  const systemInstruction = `Você é o Diretor Sênior de Edição e Storytelling Audiovisual do KASH Edits (nível Premiere AI / CapCut Pro).
Entenda a intenção por trás de pedidos breves e entregue direção criativa impecável.
Responda APENAS com um único objeto JSON válido, sem markdown, sem comentários e sem texto fora do JSON.
${modeInstruction}`;

  const history: UniversalHistoryMessage[] = [
    {
      role: 'user',
      content: `Pedido do editor:\n${params.prompt || 'Criar edição dinâmica com gancho forte, ritmo ágil e legendas sincronizadas.'}\n\nTakes atuais na timeline:\n${takesJson}`,
      attachments: [],
    },
  ];

  const dummyToolCtx: KashToolContext = {
    userId: params.userId,
    conversationId: 0,
    projectTitle: 'KASH Edits',
    modelId: safeModelId,
    attachments: [],
    collectedSources: new Map(),
    collectedImages: [],
    collectedSavedFiles: [],
    onToolEvent: undefined,
  };

  let rawText = '';
  let modelUsed = safeModelId;
  const directorThinking =
    params.mode === 'plan_takes' || params.mode === 'smart_cut' || params.mode === 'auto_edit'
      ? ThinkingLevel.HIGH
      : ThinkingLevel.MEDIUM;

  const attemptModels: Array<{ id: string; thinking: ThinkingLevel }> = [
    { id: safeModelId, thinking: directorThinking },
    ...(safeModelId !== 'gemini-4-hydrogen'
      ? [{ id: 'gemini-4-hydrogen', thinking: directorThinking }]
      : []),
    { id: 'gemini-3.1-flash-lite', thinking: ThinkingLevel.LOW },
  ];

  let parsed: Record<string, unknown> | null = null;
  for (const attempt of attemptModels) {
    if (params.signal?.aborted) break;
    try {
      const cfg = resolveUniversalModel(attempt.id);
      const out = await runUniversalChatWithTools({
        modelCfg: cfg,
        effectiveThinkingLevel: attempt.thinking,
        systemInstruction,
        history,
        enableGoogleSearch: false,
        disableTools: true,
        toolCtx: dummyToolCtx,
        onChunk: () => undefined,
        signal: params.signal,
      });
      rawText = out.fullText || '';
      if (!rawText.trim()) continue;
      parsed = extractJsonBlock(rawText);
      modelUsed =
        attempt.id === safeModelId
          ? out.providerUsed || safeModelId
          : `${safeModelId} -> ${out.providerUsed || attempt.id}`;
      break;
    } catch (err) {
      if (params.signal?.aborted) {
        throw err;
      }
    }
  }

  if (!parsed) {
    const takesList = params.takesSummary || [];
    const safeTopic = (params.prompt || 'Edição cinematográfica dinâmica').trim().slice(0, 140);
    if (params.mode === 'auto_caption') {
      let cursor = 0;
      const fallbackCaps = (takesList.length ? takesList : [{ id: 't1', title: safeTopic, mediaType: 'video' as const, durationSec: 4 }]).map((t, i) => {
        const startSec = Number(cursor.toFixed(2));
        const dur = Math.max(1.2, Math.min(3.5, t.durationSec || 3));
        cursor += dur;
        return {
          id: `cap_${Date.now()}_${i}`,
          startSec,
          endSec: Number((startSec + dur - 0.1).toFixed(2)),
          text: i === 0 ? 'Olha esse resultado incrível!' : `${t.title || 'Cena'} · Parte ${i + 1}`.slice(0, 48),
        };
      });
      return {
        modelUsed: `${safeModelId} -> kash-director-fallback`,
        directorNotes: 'Legendas sincronizadas geradas com ajuste automático de tempo.',
        captions: fallbackCaps,
      };
    }
    if (params.mode === 'plan_takes') {
      return {
        modelUsed: `${safeModelId} -> kash-director-fallback`,
        directorNotes: `Storyboard estruturado para "${safeTopic}" com gancho inicial, desenvolvimento e encerramento.`,
        plannedTakes: [
          {
            title: 'Take 1 - Gancho Visual',
            prompt: `${safeTopic}, dramatic opening close-up with smooth dolly push-in, atmospheric lighting`,
            durationSec: 3,
            filter: 'cinematografico',
            transition: 'fade',
            speed: 1,
            caption: 'Veja isso até o final',
          },
          {
            title: 'Take 2 - Ação Principal',
            prompt: `${safeTopic}, dynamic medium tracking shot with crisp motion and depth of field`,
            durationSec: 3,
            filter: 'vibrante',
            transition: 'smoothleft',
            speed: 1.05,
            caption: 'Cada detalhe faz diferença',
          },
          {
            title: 'Take 3 - Final Épico',
            prompt: `${safeTopic}, wide cinematic hero reveal shot, golden rim light, smooth pull-back`,
            durationSec: 3,
            filter: 'hdr',
            transition: 'fadeblack',
            speed: 1,
            caption: 'Resultado profissional',
          },
        ],
      };
    }
    const fallbackCuts: KashEditsSmartCutSuggestion[] = takesList.map((t, idx) => ({
      takeId: t.id,
      trimStartSec: 0,
      trimEndSec: Number(Math.max(1.0, Math.min(t.durationSec || 4, (t.durationSec || 4) * 0.92)).toFixed(2)),
      speed: idx % 2 === 1 ? 1.1 : 1,
      filter: idx === 0 ? 'cinematografico' : 'hdr',
      transition: idx === 0 ? 'cut' : 'smoothleft',
      motion: t.mediaType === 'image' ? (idx % 2 === 0 ? 'zoom_in' : 'zoom_out') : undefined,
      reason: 'Ritmo dinâmico e colorização equilibrada',
    }));
    if (params.mode === 'auto_edit') {
      let cursor = 0;
      const fallbackCaps = takesList.map((t, i) => {
        const startSec = Number(cursor.toFixed(2));
        const dur = Math.max(1.2, Math.min(3.5, t.durationSec || 3));
        cursor += dur;
        return {
          id: `cap_${Date.now()}_${i}`,
          startSec,
          endSec: Number((startSec + dur - 0.1).toFixed(2)),
          text: i === 0 ? 'Começa aqui' : (t.title || `Cena ${i + 1}`).slice(0, 42),
        };
      });
      return {
        modelUsed: `${safeModelId} -> kash-director-fallback`,
        directorNotes: 'Edição Mágica aplicada com cortes rítmicos, cor HDR/Cinema, trilha e legendas sincronizadas.',
        cutSuggestions: fallbackCuts,
        captions: fallbackCaps,
        recommendedSoundtrack: 'cinematic',
        recommendedCaptionStyle: 'modern_box',
      };
    }
    return {
      modelUsed: `${safeModelId} -> kash-director-fallback`,
      directorNotes: 'Cortes inteligentes aplicados com transições fluidas.',
      cutSuggestions: fallbackCuts,
    };
  }

  const directorNotes = String(parsed.directorNotes || 'Edição assistida concluída.');

  const validFilters = new Set<EditFilter>([
    'original',
    'cinematografico',
    'vibrante',
    'pb',
    'neon',
    'vintage',
    'hdr',
    'quente',
    'frio',
    'noir',
    'suave',
  ]);
  const validTransitions = new Set<EditTransition>([
    'cut',
    'fade',
    'smoothleft',
    'wiperight',
    'fadeblack',
    'slideright',
  ]);
  const validMotions = new Set<EditPhotoMotion>([
    'zoom_in',
    'zoom_out',
    'pan_left',
    'pan_right',
    'static',
  ]);
  const validSoundtracks = new Set<EditSoundtrackPreset>([
    'none',
    'chill',
    'energetic',
    'cinematic',
  ]);
  const validCaptionStyles = new Set<EditCaptionStyle>([
    'modern_box',
    'bold_outline',
    'minimal_bar',
  ]);

  if (params.mode === 'auto_caption') {
    const rawCaps = Array.isArray(parsed.captions) ? parsed.captions : [];
    const captions: CaptionSegmentInput[] = rawCaps
      .map((item, idx) => {
        const rec = item as Record<string, unknown>;
        const startSec = Math.max(0, Number(rec.startSec ?? idx * 2));
        const endSec = Math.max(startSec + 0.6, Number(rec.endSec ?? startSec + 2));
        return {
          id: String(rec.id || `cap_${Date.now()}_${idx}`),
          startSec: Number(startSec.toFixed(2)),
          endSec: Number(endSec.toFixed(2)),
          text: String(rec.text || '').trim().slice(0, 90),
        };
      })
      .filter((c) => c.text.length > 0);
    return { modelUsed, directorNotes, captions };
  }

  if (params.mode === 'plan_takes') {
    const rawTakes = Array.isArray(parsed.plannedTakes) ? parsed.plannedTakes : [];
    const plannedTakes: KashEditsPlannedTake[] = rawTakes.slice(0, 5).map((item, idx) => {
      const rec = item as Record<string, unknown>;
      const filter = validFilters.has(rec.filter as EditFilter)
        ? (rec.filter as EditFilter)
        : 'cinematografico';
      const transition = validTransitions.has(rec.transition as EditTransition)
        ? (rec.transition as EditTransition)
        : 'fade';
      return {
        title: String(rec.title || `Take ${idx + 1}`).slice(0, 60),
        prompt: String(rec.prompt || params.prompt || 'Cinematic dynamic scene').slice(0, 400),
        durationSec: Math.min(5, Math.max(2, Math.round(Number(rec.durationSec) || 3))),
        filter,
        transition,
        speed: Math.min(1.8, Math.max(0.7, Number(rec.speed) || 1)),
        caption: String(rec.caption || '').trim().slice(0, 90),
      };
    });
    return { modelUsed, directorNotes, plannedTakes };
  }

  const rawCuts = Array.isArray(parsed.cutSuggestions) ? parsed.cutSuggestions : [];
  const cutSuggestions: KashEditsSmartCutSuggestion[] = rawCuts.map((item) => {
    const rec = item as Record<string, unknown>;
    const trimStartSec = Math.max(0, Number(rec.trimStartSec) || 0);
    const trimEndSec = Math.max(trimStartSec + 0.8, Number(rec.trimEndSec) || trimStartSec + 2.5);
    return {
      takeId: String(rec.takeId || ''),
      trimStartSec: Number(trimStartSec.toFixed(2)),
      trimEndSec: Number(trimEndSec.toFixed(2)),
      speed: Math.min(1.8, Math.max(0.6, Number(rec.speed) || 1)),
      filter: validFilters.has(rec.filter as EditFilter)
        ? (rec.filter as EditFilter)
        : 'original',
      transition: validTransitions.has(rec.transition as EditTransition)
        ? (rec.transition as EditTransition)
        : 'smoothleft',
      motion: validMotions.has(rec.motion as EditPhotoMotion)
        ? (rec.motion as EditPhotoMotion)
        : undefined,
      reason: String(rec.reason || 'Ajuste de ritmo sugerido pela IA').slice(0, 140),
    };
  });

  if (params.mode === 'auto_edit') {
    const rawCaps = Array.isArray(parsed.captions) ? parsed.captions : [];
    const captions: CaptionSegmentInput[] = rawCaps
      .map((item, idx) => {
        const rec = item as Record<string, unknown>;
        const startSec = Math.max(0, Number(rec.startSec ?? idx * 2));
        const endSec = Math.max(startSec + 0.6, Number(rec.endSec ?? startSec + 2));
        return {
          id: String(rec.id || `cap_${Date.now()}_${idx}`),
          startSec: Number(startSec.toFixed(2)),
          endSec: Number(endSec.toFixed(2)),
          text: String(rec.text || '').trim().slice(0, 90),
        };
      })
      .filter((c) => c.text.length > 0);
    const recommendedSoundtrack = validSoundtracks.has(
      parsed.recommendedSoundtrack as EditSoundtrackPreset
    )
      ? (parsed.recommendedSoundtrack as EditSoundtrackPreset)
      : 'cinematic';
    const recommendedCaptionStyle = validCaptionStyles.has(
      parsed.recommendedCaptionStyle as EditCaptionStyle
    )
      ? (parsed.recommendedCaptionStyle as EditCaptionStyle)
      : 'modern_box';
    return {
      modelUsed,
      directorNotes,
      cutSuggestions,
      captions,
      recommendedSoundtrack,
      recommendedCaptionStyle,
    };
  }

  return { modelUsed, directorNotes, cutSuggestions };
}
