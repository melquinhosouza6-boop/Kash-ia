import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Brain,
  Captions,
  Check,
  Clapperboard,
  Copy,
  Cpu,
  Download,
  Eraser,
  Film,
  FolderOpen,
  ImagePlus,
  Loader2,
  Music,
  Pause,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { apiFetch, resolveApiUrl } from '../lib/api.ts';
import type { ModelDefinition } from '../types/kash.ts';
import { GlassSelect, type GlassSelectOption } from './GlassSelect.tsx';

type EditAspectRatio = '9:16' | '16:9' | '1:1';
type EditFilter =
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
type EditTransition =
  | 'cut'
  | 'fade'
  | 'smoothleft'
  | 'wiperight'
  | 'fadeblack'
  | 'slideright';
type EditCaptionStyle = 'modern_box' | 'bold_outline' | 'minimal_bar';
type EditCaptionPosition = 'bottom' | 'center' | 'top';
type EditPhotoMotion = 'zoom_in' | 'zoom_out' | 'pan_left' | 'pan_right' | 'static';
type EditSoundtrackPreset = 'none' | 'chill' | 'energetic' | 'cinematic';

interface MediaPoolItem {
  id: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  mediaType: 'video' | 'image' | 'audio';
  url: string;
  durationSec?: number;
  createdAt: string;
}

interface EditsQuota {
  used: number;
  limit: number;
  remaining: number;
  planId: string;
  planName: string;
}

interface TimelineTake {
  id: string;
  title: string;
  mediaType: 'video' | 'image';
  mediaAssetId: number;
  url: string;
  mimeType: string;
  rawDurationSec: number;
  trimStartSec: number;
  trimEndSec: number;
  speed: number;
  filter: EditFilter;
  transition: EditTransition;
  volume: number;
  muted: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  motion: EditPhotoMotion;
  fadeInSec: number;
  fadeOutSec: number;
}

interface CaptionSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
}

interface PlannedTakeIdea {
  title: string;
  prompt: string;
  durationSec: number;
  filter: EditFilter;
  transition: EditTransition;
  speed: number;
  caption: string;
}

interface ExportedOutput {
  id: number;
  fileId: number;
  filename: string;
  mimeType: string;
  sizeBytes: number;
  url: string;
  durationSeconds: number;
  srtContent: string;
  srtFilename: string;
}

interface KashEditsViewProps {
  models?: ModelDefinition[];
  onMediaCreated?: () => void;
  onOpenPremium?: () => void;
}

const DRAFT_STORAGE_KEY = 'kash_edits_draft_v2';

const FALLBACK_EDITS_AI_MODELS: Array<GlassSelectOption<string>> = [
  {
    value: 'gemini-4-hydrogen-thinking',
    label: 'Gemini 4 Hydrogen · Raciocínio',
    description: 'Planejamento avançado de takes, cortes e estrutura narrativa',
    icon: Brain,
  },
  {
    value: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen · Equilibrado',
    description: 'Direção rápida de legendas, ganchos e ritmo editorial',
    icon: Sparkles,
  },
  {
    value: 'gemini-4-hydrogen-xhigh',
    label: 'Gemini 4 Hydrogen · Máximo',
    description: 'Raciocínio profundo para roteiros complexos e montagem',
    icon: Cpu,
  },
  {
    value: 'gemini-3-flash-preview',
    label: 'Gemini 3 Flash Preview',
    description: 'Edição ágil, legendas automáticas e resposta veloz',
    icon: Zap,
  },
  {
    value: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash Lite',
    description: 'Geração instantânea para ajustes rápidos na timeline',
    icon: Zap,
  },
];

const ASPECT_OPTIONS: Array<{ id: EditAspectRatio; label: string; sub: string }> = [
  { id: '9:16', label: '9:16', sub: 'Reels / Shorts' },
  { id: '16:9', label: '16:9', sub: 'YouTube / Widescreen' },
  { id: '1:1', label: '1:1', sub: 'Feed Quadrado' },
];

const FILTER_OPTIONS: Array<{ id: EditFilter; label: string; css: string }> = [
  { id: 'original', label: 'Original', css: '' },
  { id: 'cinematografico', label: 'Cinema', css: 'contrast(1.12) saturate(0.92) brightness(0.96)' },
  { id: 'vibrante', label: 'Vibrante', css: 'contrast(1.1) saturate(1.35) brightness(1.03)' },
  { id: 'pb', label: 'P&B', css: 'grayscale(1) contrast(1.18)' },
  { id: 'neon', label: 'Neon', css: 'contrast(1.18) saturate(1.45) hue-rotate(-6deg)' },
  { id: 'vintage', label: 'Vintage', css: 'sepia(0.28) contrast(0.95) saturate(0.82)' },
  { id: 'hdr', label: 'HDR Pro', css: 'contrast(1.22) saturate(1.2) brightness(1.02)' },
  { id: 'quente', label: 'Quente', css: 'sepia(0.18) saturate(1.18) brightness(1.03)' },
  { id: 'frio', label: 'Frio', css: 'contrast(1.08) saturate(1.04) hue-rotate(8deg)' },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.36) brightness(0.95)' },
  { id: 'suave', label: 'Suave', css: 'contrast(0.93) saturate(0.88) brightness(1.05)' },
];

const TRANSITION_OPTIONS: Array<{ id: EditTransition; label: string }> = [
  { id: 'cut', label: 'Corte seco' },
  { id: 'fade', label: 'Dissolve' },
  { id: 'smoothleft', label: 'Deslizar Esq.' },
  { id: 'wiperight', label: 'Cortina Dir.' },
  { id: 'fadeblack', label: 'Fade Preto' },
  { id: 'slideright', label: 'Slide Dir.' },
];

const MOTION_OPTIONS: Array<{ id: EditPhotoMotion; label: string }> = [
  { id: 'zoom_in', label: 'Zoom In' },
  { id: 'zoom_out', label: 'Zoom Out' },
  { id: 'pan_left', label: 'Pan Esq.' },
  { id: 'pan_right', label: 'Pan Dir.' },
  { id: 'static', label: 'Estático' },
];

const SOUNDTRACK_OPTIONS: Array<{ id: EditSoundtrackPreset; label: string }> = [
  { id: 'none', label: 'Sem trilha' },
  { id: 'chill', label: 'Chill Lo-Fi' },
  { id: 'energetic', label: 'Energético' },
  { id: 'cinematic', label: 'Cinematográfico' },
];

const CAPTION_STYLE_OPTIONS: Array<{ id: EditCaptionStyle; label: string }> = [
  { id: 'modern_box', label: 'Caixa Moderna' },
  { id: 'bold_outline', label: 'Contorno Amarelo' },
  { id: 'minimal_bar', label: 'Barra Discreta' },
];

const CAPTION_POSITION_OPTIONS: Array<{ id: EditCaptionPosition; label: string }> = [
  { id: 'bottom', label: 'Base' },
  { id: 'center', label: 'Centro' },
  { id: 'top', label: 'Topo' },
];

const QUICK_TEMPLATES: Array<{
  id: string;
  label: string;
  subtitle: string;
  aspectRatio: EditAspectRatio;
  filter: EditFilter;
  transition: EditTransition;
  captionStyle: EditCaptionStyle;
  soundtrack: EditSoundtrackPreset;
  speed: number;
}> = [
  {
    id: 'reels_viral',
    label: 'Reels Viral',
    subtitle: '9:16 · Ritmo ágil · Vibrante',
    aspectRatio: '9:16',
    filter: 'vibrante',
    transition: 'smoothleft',
    captionStyle: 'bold_outline',
    soundtrack: 'energetic',
    speed: 1.15,
  },
  {
    id: 'cinema_epico',
    label: 'Cinema Épico',
    subtitle: '16:9 · Dissolve · Trilha Cinema',
    aspectRatio: '16:9',
    filter: 'cinematografico',
    transition: 'fadeblack',
    captionStyle: 'modern_box',
    soundtrack: 'cinematic',
    speed: 0.95,
  },
  {
    id: 'tutorial_clean',
    label: 'Tutorial Dinâmico',
    subtitle: '9:16 · HDR Pro · Chill',
    aspectRatio: '9:16',
    filter: 'hdr',
    transition: 'fade',
    captionStyle: 'minimal_bar',
    soundtrack: 'chill',
    speed: 1.05,
  },
];

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  const tenths = Math.floor((s - Math.floor(s)) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

function takeEffectiveDuration(take: TimelineTake): number {
  const span = Math.max(0.5, take.trimEndSec - take.trimStartSec);
  return Number((span / Math.max(0.5, take.speed || 1)).toFixed(2));
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo selecionado.'));
    reader.readAsDataURL(file);
  });
}

function buildClientSrt(captions: CaptionSegment[]): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(Math.min(999, Math.max(0, n))).padStart(3, '0');
  const fmt = (sec: number) => {
    const safe = Math.max(0, sec);
    const h = Math.floor(safe / 3600);
    const m = Math.floor((safe % 3600) / 60);
    const s = Math.floor(safe % 60);
    const ms = Math.round((safe - Math.floor(safe)) * 1000);
    return `${pad2(h)}:${pad2(m)}:${pad2(s)},${pad3(ms)}`;
  };
  return [...captions]
    .filter((c) => c.text.trim().length > 0)
    .sort((a, b) => a.startSec - b.startSec)
    .map(
      (c, i) =>
        `${i + 1}\n${fmt(c.startSec)} --> ${fmt(Math.max(c.startSec + 0.4, c.endSec))}\n${c.text.trim()}\n`
    )
    .join('\n');
}

function normalizeTake(raw: Partial<TimelineTake> & { id: string; mediaAssetId: number; url: string }): TimelineTake {
  const rawDur = Math.max(1.5, Number(raw.rawDurationSec) || 4);
  return {
    id: raw.id,
    title: raw.title || 'Take',
    mediaType: raw.mediaType === 'image' ? 'image' : 'video',
    mediaAssetId: raw.mediaAssetId,
    url: raw.url,
    mimeType: raw.mimeType || 'video/mp4',
    rawDurationSec: rawDur,
    trimStartSec: Math.max(0, Number(raw.trimStartSec) || 0),
    trimEndSec: Math.max(0.6, Number(raw.trimEndSec) || rawDur),
    speed: Math.min(2, Math.max(0.5, Number(raw.speed) || 1)),
    filter: raw.filter || 'original',
    transition: raw.transition || 'cut',
    volume: typeof raw.volume === 'number' ? raw.volume : 1,
    muted: Boolean(raw.muted),
    brightness: typeof raw.brightness === 'number' ? raw.brightness : 0,
    contrast: typeof raw.contrast === 'number' ? raw.contrast : 1,
    saturation: typeof raw.saturation === 'number' ? raw.saturation : 1,
    motion: raw.motion || 'zoom_in',
    fadeInSec: typeof raw.fadeInSec === 'number' ? raw.fadeInSec : 0,
    fadeOutSec: typeof raw.fadeOutSec === 'number' ? raw.fadeOutSec : 0,
  };
}

export const KashEditsView: React.FC<KashEditsViewProps> = ({
  models,
  onMediaCreated,
}) => {
  const editsModelOptions = useMemo<Array<GlassSelectOption<string>>>(() => {
    if (!Array.isArray(models) || models.length === 0) {
      return FALLBACK_EDITS_AI_MODELS;
    }
    return models.map((m) => ({
      value: m.id,
      label: m.label,
      description: m.description,
      icon: m.tier === 'raciocinio' ? Brain : m.tier === 'rapido' ? Zap : Cpu,
    }));
  }, [models]);

  const [projectTitle, setProjectTitle] = useState('Meu Projeto KASH Edits');
  const [aspectRatio, setAspectRatio] = useState<EditAspectRatio>('9:16');
  const [directorModel, setDirectorModel] = useState<string>('gemini-4-hydrogen-thinking');

  useEffect(() => {
    if (editsModelOptions.length > 0 && !editsModelOptions.some((o) => o.value === directorModel)) {
      const preferred =
        editsModelOptions.find((o) => o.value === 'gemini-4-hydrogen-thinking') ||
        editsModelOptions[0];
      setDirectorModel(preferred.value);
    }
  }, [editsModelOptions, directorModel]);
  const [activeInspectorTab, setActiveInspectorTab] = useState<'create' | 'edit' | 'captions'>('create');

  const [mediaPool, setMediaPool] = useState<MediaPoolItem[]>([]);
  const [poolFilter, setPoolFilter] = useState<'all' | 'video' | 'image' | 'audio'>('all');
  const [quota, setQuota] = useState<EditsQuota>({
    used: 0,
    limit: 500,
    remaining: 500,
    planId: 'free',
    planName: 'FREE',
  });
  const [loadingLibrary, setLoadingLibrary] = useState(true);

  const [takes, setTakes] = useState<TimelineTake[]>([]);
  const [selectedTakeId, setSelectedTakeId] = useState<string | null>(null);
  const [undoStack, setUndoStack] = useState<TimelineTake[][]>([]);
  const [redoStack, setRedoStack] = useState<TimelineTake[][]>([]);

  const [captions, setCaptions] = useState<CaptionSegment[]>([]);
  const [captionStyle, setCaptionStyle] = useState<EditCaptionStyle>('modern_box');
  const [captionPosition, setCaptionPosition] = useState<EditCaptionPosition>('bottom');
  const [burnCaptions, setBurnCaptions] = useState(true);

  // Track 3: Soundtrack & Audio
  const [soundtrackPreset, setSoundtrackPreset] = useState<EditSoundtrackPreset>('none');
  const [soundtrackAssetId, setSoundtrackAssetId] = useState<number | null>(null);
  const [soundtrackVolume, setSoundtrackVolume] = useState(0.38);
  const [soundtrackFadeIn, setSoundtrackFadeIn] = useState(0.4);
  const [soundtrackFadeOut, setSoundtrackFadeOut] = useState(0.6);

  // Timeline view
  const [timelineZoom, setTimelineZoom] = useState(1);

  // Playback monitor state
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [globalMuted, setGlobalMuted] = useState(false);

  // Creation / AI Assistant state
  const [scenePrompt, setScenePrompt] = useState('');
  const [genDurationSec, setGenDurationSec] = useState(3);
  const [genFilter, setGenFilter] = useState<EditFilter>('cinematografico');
  const [genRefAssetId, setGenRefAssetId] = useState<number | null>(null);
  const [plannedTakes, setPlannedTakes] = useState<PlannedTakeIdea[]>([]);
  const [directorNotes, setDirectorNotes] = useState<string | null>(null);
  const [captionContextPrompt, setCaptionContextPrompt] = useState('');
  const [removeBgTargetPrompt, setRemoveBgTargetPrompt] = useState('');

  // Busy / Error / Export state
  const [busyAction, setBusyAction] = useState<
    null | 'upload' | 'generate' | 'plan' | 'smart_cut' | 'auto_edit' | 'auto_caption' | 'enhance' | 'remove_bg' | 'render'
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exportedOutput, setExportedOutput] = useState<ExportedOutput | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const bgAudioPreviewRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTimeRef = useRef<number>(0);
  const draftHydratedRef = useRef(false);

  // Restore saved draft on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (typeof parsed.projectTitle === 'string' && parsed.projectTitle.trim()) {
          setProjectTitle(parsed.projectTitle);
        }
        if (
          parsed.aspectRatio === '9:16' ||
          parsed.aspectRatio === '16:9' ||
          parsed.aspectRatio === '1:1'
        ) {
          setAspectRatio(parsed.aspectRatio);
        }
        if (Array.isArray(parsed.takes) && parsed.takes.length > 0) {
          const restored = parsed.takes
            .filter((t) => t && typeof t === 'object' && (t as TimelineTake).mediaAssetId)
            .map((t) => normalizeTake(t as TimelineTake));
          setTakes(restored);
          setSelectedTakeId(restored[0]?.id || null);
        }
        if (Array.isArray(parsed.captions)) {
          setCaptions(parsed.captions as CaptionSegment[]);
        }
        if (
          parsed.captionStyle === 'modern_box' ||
          parsed.captionStyle === 'bold_outline' ||
          parsed.captionStyle === 'minimal_bar'
        ) {
          setCaptionStyle(parsed.captionStyle);
        }
        if (
          parsed.captionPosition === 'bottom' ||
          parsed.captionPosition === 'center' ||
          parsed.captionPosition === 'top'
        ) {
          setCaptionPosition(parsed.captionPosition);
        }
        if (typeof parsed.burnCaptions === 'boolean') {
          setBurnCaptions(parsed.burnCaptions);
        }
        if (
          parsed.soundtrackPreset === 'none' ||
          parsed.soundtrackPreset === 'chill' ||
          parsed.soundtrackPreset === 'energetic' ||
          parsed.soundtrackPreset === 'cinematic'
        ) {
          setSoundtrackPreset(parsed.soundtrackPreset);
        }
        if (typeof parsed.soundtrackAssetId === 'number') {
          setSoundtrackAssetId(parsed.soundtrackAssetId);
        }
        if (typeof parsed.soundtrackVolume === 'number') {
          setSoundtrackVolume(parsed.soundtrackVolume);
        }
      }
    } catch {
      // ignore corrupted draft
    } finally {
      draftHydratedRef.current = true;
    }
  }, []);

  // Auto-save project draft
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    try {
      window.localStorage.setItem(
        DRAFT_STORAGE_KEY,
        JSON.stringify({
          projectTitle,
          aspectRatio,
          takes,
          captions,
          captionStyle,
          captionPosition,
          burnCaptions,
          soundtrackPreset,
          soundtrackAssetId,
          soundtrackVolume,
        })
      );
    } catch {
      // ignore quota errors
    }
  }, [
    projectTitle,
    aspectRatio,
    takes,
    captions,
    captionStyle,
    captionPosition,
    burnCaptions,
    soundtrackPreset,
    soundtrackAssetId,
    soundtrackVolume,
  ]);

  const loadLibrary = useCallback(async () => {
    setLoadingLibrary(true);
    try {
      const res = await apiFetch<{ media: MediaPoolItem[]; quota: EditsQuota }>(
        '/api/edits/library'
      );
      setMediaPool(Array.isArray(res.media) ? res.media : []);
      if (res.quota) setQuota(res.quota);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao carregar biblioteca do KASH Edits.'
      );
    } finally {
      setLoadingLibrary(false);
    }
  }, []);

  useEffect(() => {
    void loadLibrary();
  }, [loadLibrary]);

  // Compute timeline layout (start/end offsets for each take)
  const timelineSegments = useMemo(() => {
    let cursor = 0;
    return takes.map((take) => {
      const dur = takeEffectiveDuration(take);
      const startSec = cursor;
      const endSec = Number((cursor + dur).toFixed(2));
      cursor = endSec;
      return { take, startSec, endSec, durationSec: dur };
    });
  }, [takes]);

  const totalDurationSec = useMemo(
    () =>
      timelineSegments.length > 0
        ? timelineSegments[timelineSegments.length - 1].endSec
        : 0,
    [timelineSegments]
  );

  const selectedTake = useMemo(
    () => takes.find((t) => t.id === selectedTakeId) || takes[0] || null,
    [takes, selectedTakeId]
  );

  const activeSegment = useMemo(() => {
    if (!timelineSegments.length) return null;
    const found = timelineSegments.find(
      (seg) => playheadSec >= seg.startSec && playheadSec <= seg.endSec + 0.001
    );
    return found || timelineSegments[timelineSegments.length - 1];
  }, [timelineSegments, playheadSec]);

  const activeCaptions = useMemo(
    () =>
      captions.filter(
        (c) =>
          c.text.trim() &&
          playheadSec >= c.startSec &&
          playheadSec <= Math.max(c.startSec + 0.3, c.endSec)
      ),
    [captions, playheadSec]
  );

  const audioPoolItems = useMemo(
    () => mediaPool.filter((m) => m.mediaType === 'audio'),
    [mediaPool]
  );

  const activeSoundtrackItem = useMemo(
    () => audioPoolItems.find((a) => a.id === soundtrackAssetId) || null,
    [audioPoolItems, soundtrackAssetId]
  );

  const filteredMediaPool = useMemo(() => {
    if (poolFilter === 'all') return mediaPool;
    return mediaPool.filter((m) => m.mediaType === poolFilter);
  }, [mediaPool, poolFilter]);

  const pushUndoSnapshot = useCallback((snapshot: TimelineTake[]) => {
    setUndoStack((prev) => [...prev.slice(-14), snapshot.map((t) => ({ ...t }))]);
    setRedoStack([]);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (!prev.length) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-14), takes.map((t) => ({ ...t }))]);
      setTakes(last);
      setSelectedTakeId(last[0]?.id || null);
      return prev.slice(0, -1);
    });
  }, [takes]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (!prev.length) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-14), takes.map((t) => ({ ...t }))]);
      setTakes(next);
      setSelectedTakeId(next[0]?.id || null);
      return prev.slice(0, -1);
    });
  }, [takes]);

  // High-frame-rate timeline playback loop
  useEffect(() => {
    if (!isPlaying || totalDurationSec <= 0) {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      return;
    }
    lastFrameTimeRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastFrameTimeRef.current) / 1000);
      lastFrameTimeRef.current = now;
      setPlayheadSec((prev) => {
        const next = prev + dt;
        if (next >= totalDurationSec) {
          setIsPlaying(false);
          return 0;
        }
        return Number(next.toFixed(3));
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [isPlaying, totalDurationSec]);

  // Sync preview <video> with playhead
  useEffect(() => {
    const vid = videoPreviewRef.current;
    if (!vid || !activeSegment || activeSegment.take.mediaType !== 'video') return;
    const { take, startSec } = activeSegment;
    const localElapsed = Math.max(0, playheadSec - startSec);
    const targetMediaTime = Math.min(
      take.trimEndSec,
      take.trimStartSec + localElapsed * (take.speed || 1)
    );
    if (Math.abs(vid.currentTime - targetMediaTime) > 0.25) {
      vid.currentTime = targetMediaTime;
    }
    vid.playbackRate = Math.min(2, Math.max(0.5, take.speed || 1));
    vid.muted = globalMuted || take.muted;
    vid.volume = Math.min(1, Math.max(0, take.volume ?? 1));
    if (isPlaying && vid.paused) {
      void vid.play().catch(() => undefined);
    } else if (!isPlaying && !vid.paused) {
      vid.pause();
    }
  }, [activeSegment, playheadSec, isPlaying, globalMuted]);

  // Sync uploaded background soundtrack <audio> preview with playhead
  useEffect(() => {
    const audioEl = bgAudioPreviewRef.current;
    if (!audioEl || !activeSoundtrackItem) return;
    audioEl.muted = globalMuted;
    audioEl.volume = Math.min(1, Math.max(0, soundtrackVolume));
    if (isPlaying) {
      if (Math.abs(audioEl.currentTime - (playheadSec % Math.max(1, audioEl.duration || 60))) > 0.4) {
        audioEl.currentTime = playheadSec % Math.max(1, audioEl.duration || 60);
      }
      if (audioEl.paused) {
        void audioEl.play().catch(() => undefined);
      }
    } else if (!audioEl.paused) {
      audioEl.pause();
    }
  }, [activeSoundtrackItem, isPlaying, playheadSec, globalMuted, soundtrackVolume]);

  const addMediaToTimeline = useCallback(
    (item: MediaPoolItem, opts?: { title?: string; filter?: EditFilter }) => {
      if (item.mediaType === 'audio') {
        setSoundtrackAssetId(item.id);
        setSoundtrackPreset('none');
        setStatusMsg(`Trilha sonora "${item.filename}" aplicada na Faixa de Áudio.`);
        setErrorMsg(null);
        return;
      }
      const dur = Math.max(1.5, item.durationSec || 4);
      const newTake = normalizeTake({
        id: `take_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: opts?.title || item.filename.replace(/\.[a-z0-9]+$/i, '').slice(0, 32),
        mediaType: item.mediaType,
        mediaAssetId: item.id,
        url: resolveApiUrl(item.url),
        mimeType: item.mimeType,
        rawDurationSec: dur,
        trimStartSec: 0,
        trimEndSec: dur,
        speed: 1,
        filter: opts?.filter || 'original',
        transition: takes.length > 0 ? 'fade' : 'cut',
        volume: 1,
        muted: false,
        motion: takes.length % 2 === 0 ? 'zoom_in' : 'zoom_out',
      });
      pushUndoSnapshot(takes);
      setTakes((prev) => [...prev, newTake]);
      setSelectedTakeId(newTake.id);
      setStatusMsg(`Take "${newTake.title}" adicionado à timeline.`);
      setErrorMsg(null);
    },
    [pushUndoSnapshot, takes]
  );

  const handleUploadMedia = async (e: React.ChangeEvent<HTMLInputElement>, forceAudio = false) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyAction('upload');
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const dataUrl = await fileToBase64(file);
      const fallbackMime = forceAudio ? 'audio/mpeg' : 'video/mp4';
      const res = await apiFetch<{ item: MediaPoolItem }>('/api/edits/upload-media', {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          filename: file.name,
          mimeType: file.type || fallbackMime,
          dataBase64: dataUrl,
        }),
      });
      setMediaPool((prev) => [res.item, ...prev.filter((m) => m.id !== res.item.id)]);
      addMediaToTimeline(res.item);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao importar mídia.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleEnhancePhotoTake = async (
    take: TimelineTake,
    mode: 'enhance_4k' | 'remove_bg' = 'enhance_4k'
  ) => {
    if (take.mediaType !== 'image') return;
    const isRemoveBg = mode === 'remove_bg';
    setBusyAction(isRemoveBg ? 'remove_bg' : 'enhance');
    setErrorMsg(null);
    setStatusMsg(
      isRemoveBg
        ? 'Removendo fundo com recorte neural de alta precisão...'
        : 'Aprimorando foto em 4K com nitidez e contraste...'
    );
    try {
      const res = await apiFetch<{
        item: MediaPoolItem;
        caption: string;
      }>('/api/edits/enhance-media', {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          mediaAssetId: take.mediaAssetId,
          mode,
          prompt: isRemoveBg
            ? removeBgTargetPrompt.trim()
              ? `remover fundo deixando apenas: ${removeBgTargetPrompt.trim()}`
              : 'remover fundo com recorte transparente limpo'
            : 'aprimorar foto em 4K nitidez contraste e cor natural',
        }),
      });
      setMediaPool((prev) => [res.item, ...prev.filter((m) => m.id !== res.item.id)]);
      pushUndoSnapshot(takes);
      setTakes((prev) =>
        prev.map((t) =>
          t.id === take.id
            ? {
                ...t,
                mediaAssetId: res.item.id,
                url: resolveApiUrl(res.item.url),
                mimeType: res.item.mimeType,
                title: isRemoveBg
                  ? t.title.includes('Sem Fundo')
                    ? t.title
                    : `${t.title} · Sem Fundo`
                  : t.title.includes('4K')
                  ? t.title
                  : `${t.title} · 4K`,
              }
            : t
        )
      );
      setStatusMsg(
        isRemoveBg
          ? 'Fundo removido com recorte transparente e aplicado ao take!'
          : 'Foto aprimorada em 4K e atualizada diretamente no take!'
      );
      onMediaCreated?.();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRemoveBg
          ? 'Não foi possível remover o fundo da foto agora.'
          : 'Não foi possível aprimorar a foto agora.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleGenerateClip = async (
    customPrompt?: string,
    customDuration?: number,
    customFilter?: EditFilter,
    customCaption?: string
  ) => {
    const promptToUse = (customPrompt ?? scenePrompt).trim();
    if (!promptToUse && !genRefAssetId) {
      setErrorMsg('Descreva a cena do vídeo ou selecione uma imagem base para animar.');
      return;
    }
    setBusyAction('generate');
    setErrorMsg(null);
    setStatusMsg('Gerando take com IA e adicionando à timeline...');
    try {
      const res = await apiFetch<{
        take: MediaPoolItem;
        quota: EditsQuota;
      }>('/api/edits/generate-clip', {
        method: 'POST',
        timeoutMs: 210_000,
        body: JSON.stringify({
          prompt: promptToUse,
          aspectRatio,
          durationSeconds: customDuration ?? genDurationSec,
          filter: customFilter ?? genFilter,
          speed: 1,
          captionText: customCaption || '',
          referenceMediaAssetId: genRefAssetId ?? undefined,
          directorModelId: directorModel,
        }),
      });

      if (res.quota) setQuota(res.quota);
      setMediaPool((prev) => [res.take, ...prev.filter((m) => m.id !== res.take.id)]);
      const startCursor = totalDurationSec;
      addMediaToTimeline(res.take, {
        title: promptToUse.slice(0, 28) || 'Take IA',
        filter: customFilter ?? genFilter,
      });
      if (customCaption) {
        setCaptions((prev) => [
          ...prev,
          {
            id: `cap_${Date.now()}`,
            startSec: Number(startCursor.toFixed(2)),
            endSec: Number((startCursor + (res.take.durationSec || 3)).toFixed(2)),
            text: customCaption,
          },
        ]);
      }
      if (!customPrompt) setScenePrompt('');
      onMediaCreated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao criar vídeo IA.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAiPlanTakes = async () => {
    if (!scenePrompt.trim()) {
      setErrorMsg('Descreva a ideia do vídeo para o modelo planejar os takes.');
      return;
    }
    setBusyAction('plan');
    setErrorMsg(null);
    setStatusMsg('Roteirizando takes com o modelo selecionado...');
    try {
      const res = await apiFetch<{
        modelUsed: string;
        directorNotes: string;
        plannedTakes?: PlannedTakeIdea[];
      }>('/api/edits/ai-assist', {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          modelId: directorModel,
          mode: 'plan_takes',
          prompt: scenePrompt.trim(),
          aspectRatio,
          takesSummary: takes.map((t) => ({
            id: t.id,
            title: t.title,
            mediaType: t.mediaType,
            durationSec: takeEffectiveDuration(t),
          })),
        }),
      });
      setDirectorNotes(`${res.directorNotes} (${res.modelUsed})`);
      setPlannedTakes(Array.isArray(res.plannedTakes) ? res.plannedTakes : []);
      setStatusMsg('Plano de takes criado! Clique em "Gerar e Inserir Take" em qualquer cena.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao planejar takes.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAiSmartCut = async () => {
    if (!takes.length) {
      setErrorMsg('Adicione takes na timeline antes de aplicar Cortes Inteligentes.');
      return;
    }
    setBusyAction('smart_cut');
    setErrorMsg(null);
    setStatusMsg('Analisando cortes, ritmo e transições com IA...');
    try {
      const res = await apiFetch<{
        modelUsed: string;
        directorNotes: string;
        cutSuggestions?: Array<{
          takeId: string;
          trimStartSec: number;
          trimEndSec: number;
          speed: number;
          filter: EditFilter;
          transition: EditTransition;
          motion?: EditPhotoMotion;
        }>;
      }>('/api/edits/ai-assist', {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          modelId: directorModel,
          mode: 'smart_cut',
          prompt: scenePrompt.trim() || 'Otimizar cortes dinâmicos estilo Reels/CapCut',
          aspectRatio,
          takesSummary: takes.map((t) => ({
            id: t.id,
            title: t.title,
            mediaType: t.mediaType,
            durationSec: takeEffectiveDuration(t),
          })),
        }),
      });

      if (Array.isArray(res.cutSuggestions) && res.cutSuggestions.length > 0) {
        pushUndoSnapshot(takes);
        const byId = new Map(res.cutSuggestions.map((s) => [s.takeId, s]));
        setTakes((prev) =>
          prev.map((t, idx) => {
            const sug = byId.get(t.id) || res.cutSuggestions![idx];
            if (!sug) return t;
            const maxEnd = t.rawDurationSec;
            const trimStart = Math.max(0, Math.min(maxEnd - 0.6, sug.trimStartSec));
            const trimEnd = Math.min(maxEnd, Math.max(trimStart + 0.6, sug.trimEndSec));
            return {
              ...t,
              trimStartSec: Number(trimStart.toFixed(2)),
              trimEndSec: Number(trimEnd.toFixed(2)),
              speed: sug.speed || t.speed,
              filter: sug.filter || t.filter,
              transition: idx === 0 ? 'cut' : sug.transition || t.transition,
              motion: sug.motion || t.motion,
            };
          })
        );
      }
      setDirectorNotes(`${res.directorNotes} (${res.modelUsed})`);
      setStatusMsg('Cortes inteligentes aplicados na timeline.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro nos cortes inteligentes.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAiAutoEdit = async () => {
    if (!takes.length) {
      setErrorMsg('Adicione pelo menos 1 take na timeline para rodar a Edição Mágica IA.');
      return;
    }
    setBusyAction('auto_edit');
    setErrorMsg(null);
    setStatusMsg('Aplicando Edição Mágica completa: cortes, cor, movimento, trilha e legendas...');
    try {
      const res = await apiFetch<{
        modelUsed: string;
        directorNotes: string;
        recommendedSoundtrack?: EditSoundtrackPreset;
        recommendedCaptionStyle?: EditCaptionStyle;
        captions?: CaptionSegment[];
        cutSuggestions?: Array<{
          takeId: string;
          trimStartSec: number;
          trimEndSec: number;
          speed: number;
          filter: EditFilter;
          transition: EditTransition;
          motion?: EditPhotoMotion;
        }>;
      }>('/api/edits/ai-assist', {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          modelId: directorModel,
          mode: 'auto_edit',
          prompt:
            scenePrompt.trim() ||
            captionContextPrompt.trim() ||
            `Editar projeto "${projectTitle}" com máxima retenção e visual cinematográfico`,
          aspectRatio,
          takesSummary: takes.map((t) => ({
            id: t.id,
            title: t.title,
            mediaType: t.mediaType,
            durationSec: takeEffectiveDuration(t),
          })),
        }),
      });

      if (Array.isArray(res.cutSuggestions) && res.cutSuggestions.length > 0) {
        pushUndoSnapshot(takes);
        const byId = new Map(res.cutSuggestions.map((s) => [s.takeId, s]));
        setTakes((prev) =>
          prev.map((t, idx) => {
            const sug = byId.get(t.id) || res.cutSuggestions![idx];
            if (!sug) return t;
            const maxEnd = t.rawDurationSec;
            const trimStart = Math.max(0, Math.min(maxEnd - 0.6, sug.trimStartSec));
            const trimEnd = Math.min(maxEnd, Math.max(trimStart + 0.6, sug.trimEndSec));
            return {
              ...t,
              trimStartSec: Number(trimStart.toFixed(2)),
              trimEndSec: Number(trimEnd.toFixed(2)),
              speed: sug.speed || t.speed,
              filter: sug.filter || t.filter,
              transition: idx === 0 ? 'cut' : sug.transition || t.transition,
              motion: sug.motion || t.motion,
              fadeInSec: idx === 0 ? 0.25 : 0,
              fadeOutSec: idx === takes.length - 1 ? 0.35 : 0,
            };
          })
        );
      }

      if (Array.isArray(res.captions) && res.captions.length > 0) {
        setCaptions(res.captions);
      }
      if (res.recommendedCaptionStyle) {
        setCaptionStyle(res.recommendedCaptionStyle);
      }
      if (res.recommendedSoundtrack && !soundtrackAssetId) {
        setSoundtrackPreset(res.recommendedSoundtrack);
      }
      setDirectorNotes(`${res.directorNotes} (${res.modelUsed})`);
      setStatusMsg('Edição Mágica IA aplicada em toda a timeline!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro na Edição Mágica IA.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleAiAutoCaptions = async () => {
    if (!takes.length) {
      setErrorMsg('Adicione takes na timeline antes de gerar legendas automáticas.');
      return;
    }
    setBusyAction('auto_caption');
    setErrorMsg(null);
    setStatusMsg('Gerando legendas automáticas sincronizadas com IA...');
    try {
      const res = await apiFetch<{
        modelUsed: string;
        directorNotes: string;
        captions?: CaptionSegment[];
      }>('/api/edits/ai-assist', {
        method: 'POST',
        timeoutMs: 120_000,
        body: JSON.stringify({
          modelId: directorModel,
          mode: 'auto_caption',
          prompt:
            captionContextPrompt.trim() ||
            scenePrompt.trim() ||
            `Legendar vídeo "${projectTitle}" com duração total de ${totalDurationSec.toFixed(1)}s`,
          aspectRatio,
          takesSummary: takes.map((t) => ({
            id: t.id,
            title: t.title,
            mediaType: t.mediaType,
            durationSec: takeEffectiveDuration(t),
          })),
        }),
      });
      if (Array.isArray(res.captions)) {
        setCaptions(
          res.captions.map((c, idx) => ({
            id: c.id || `cap_${Date.now()}_${idx}`,
            startSec: Math.min(Math.max(0, c.startSec), Math.max(0.5, totalDurationSec - 0.5)),
            endSec: Math.min(Math.max(0.6, c.endSec), Math.max(1, totalDurationSec)),
            text: c.text,
          }))
        );
      }
      setDirectorNotes(`${res.directorNotes} (${res.modelUsed})`);
      setStatusMsg('Legendas automáticas aplicadas!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao gerar legendas automáticas.');
    } finally {
      setBusyAction(null);
    }
  };

  const applyQuickTemplate = (tpl: (typeof QUICK_TEMPLATES)[number]) => {
    setAspectRatio(tpl.aspectRatio);
    setGenFilter(tpl.filter);
    setCaptionStyle(tpl.captionStyle);
    if (!soundtrackAssetId) setSoundtrackPreset(tpl.soundtrack);
    if (takes.length > 0) {
      pushUndoSnapshot(takes);
      setTakes((prev) =>
        prev.map((t, i) => ({
          ...t,
          filter: tpl.filter,
          transition: i === 0 ? 'cut' : tpl.transition,
          speed: tpl.speed,
        }))
      );
      setStatusMsg(`Template "${tpl.label}" aplicado em ${takes.length} take(s).`);
    } else {
      setStatusMsg(`Template "${tpl.label}" preparado para seus próximos takes.`);
    }
    setErrorMsg(null);
  };

  const handleResetProject = () => {
    if (takes.length > 0) pushUndoSnapshot(takes);
    setProjectTitle('Novo Projeto KASH Edits');
    setTakes([]);
    setSelectedTakeId(null);
    setCaptions([]);
    setPlannedTakes([]);
    setDirectorNotes(null);
    setExportedOutput(null);
    setSoundtrackAssetId(null);
    setSoundtrackPreset('none');
    setPlayheadSec(0);
    setIsPlaying(false);
    setStatusMsg('Novo projeto iniciado em branco.');
    setErrorMsg(null);
  };

  const updateSelectedTake = useCallback(
    (patch: Partial<TimelineTake>, recordUndo = false) => {
      if (!selectedTake) return;
      if (recordUndo) pushUndoSnapshot(takes);
      setTakes((prev) =>
        prev.map((t) => (t.id === selectedTake.id ? { ...t, ...patch } : t))
      );
    },
    [pushUndoSnapshot, selectedTake, takes]
  );

  const handleSplitAtPlayhead = useCallback(() => {
    if (!activeSegment) return;
    const { take, startSec, endSec } = activeSegment;
    const localElapsed = playheadSec - startSec;
    if (localElapsed <= 0.35 || endSec - playheadSec <= 0.35) {
      setErrorMsg('Posicione o cursor mais ao centro de um take para dividir em 2 partes.');
      return;
    }
    const splitRawPoint = Number(
      (take.trimStartSec + localElapsed * (take.speed || 1)).toFixed(2)
    );
    if (splitRawPoint <= take.trimStartSec + 0.3 || splitRawPoint >= take.trimEndSec - 0.3) {
      return;
    }
    pushUndoSnapshot(takes);
    const firstPart: TimelineTake = { ...take, trimEndSec: splitRawPoint, fadeOutSec: 0 };
    const secondPart: TimelineTake = {
      ...take,
      id: `take_${Date.now()}_split`,
      title: `${take.title} (Pt. 2)`,
      trimStartSec: splitRawPoint,
      transition: 'cut',
      fadeInSec: 0,
    };
    setTakes((prev) => prev.flatMap((t) => (t.id === take.id ? [firstPart, secondPart] : [t])));
    setSelectedTakeId(secondPart.id);
    setStatusMsg('Take dividido exatamente no cursor!');
    setErrorMsg(null);
  }, [activeSegment, playheadSec, pushUndoSnapshot, takes]);

  const handleMoveTake = (id: string, dir: -1 | 1) => {
    const idx = takes.findIndex((t) => t.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= takes.length) return;
    pushUndoSnapshot(takes);
    const copy = [...takes];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setTakes(copy);
  };

  const handleDuplicateTake = (take: TimelineTake) => {
    pushUndoSnapshot(takes);
    const clone: TimelineTake = {
      ...take,
      id: `take_${Date.now()}_dup`,
      title: `${take.title} (Cópia)`,
    };
    setTakes((prev) => [...prev, clone]);
    setSelectedTakeId(clone.id);
  };

  const handleDeleteTake = (id: string) => {
    pushUndoSnapshot(takes);
    setTakes((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (selectedTakeId === id) {
        setSelectedTakeId(next[0]?.id || null);
      }
      return next;
    });
  };

  const handleRenderExport = async () => {
    if (!takes.length) {
      setErrorMsg('Adicione pelo menos 1 take na timeline para exportar o vídeo.');
      return;
    }
    setBusyAction('render');
    setErrorMsg(null);
    setStatusMsg('Renderizando cortes, cor, trilha sonora e legendas em MP4...');
    setIsPlaying(false);
    try {
      const res = await apiFetch<{ output: ExportedOutput; quota: EditsQuota }>(
        '/api/edits/render',
        {
          method: 'POST',
          timeoutMs: 240_000,
          body: JSON.stringify({
            projectTitle,
            aspectRatio,
            takes: takes.map((t) => ({
              id: t.id,
              title: t.title,
              mediaAssetId: t.mediaAssetId,
              mediaType: t.mediaType,
              trimStartSec: t.trimStartSec,
              trimEndSec: t.trimEndSec,
              speed: t.speed,
              filter: t.filter,
              transition: t.transition,
              volume: t.volume,
              muted: t.muted,
              brightness: t.brightness,
              contrast: t.contrast,
              saturation: t.saturation,
              motion: t.motion,
              fadeInSec: t.fadeInSec,
              fadeOutSec: t.fadeOutSec,
            })),
            captions,
            captionStyle,
            captionPosition,
            burnCaptions,
            audioTrack:
              soundtrackAssetId || soundtrackPreset !== 'none'
                ? {
                    mediaAssetId: soundtrackAssetId ?? undefined,
                    presetSoundtrack: soundtrackAssetId ? undefined : soundtrackPreset,
                    volume: soundtrackVolume,
                    fadeInSec: soundtrackFadeIn,
                    fadeOutSec: soundtrackFadeOut,
                  }
                : undefined,
            directorModelId: directorModel,
          }),
        }
      );
      if (res.quota) setQuota(res.quota);
      setExportedOutput(res.output);
      setStatusMsg(`Vídeo "${res.output.filename}" exportado e salvo no KASH Cloud!`);
      onMediaCreated?.();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao exportar vídeo editado.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSrt = () => {
    const content = exportedOutput?.srtContent || buildClientSrt(captions);
    if (!content.trim()) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportedOutput?.srtFilename || 'kash_edits_legendas.srt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const activeFilterCss = useMemo(() => {
    if (!activeSegment) return 'none';
    const { take } = activeSegment;
    const presetCss = FILTER_OPTIONS.find((opt) => opt.id === take.filter)?.css || '';
    const extraParts: string[] = [];
    if (Math.abs(take.brightness) > 0.01) {
      extraParts.push(`brightness(${(1 + take.brightness).toFixed(2)})`);
    }
    if (Math.abs(take.contrast - 1) > 0.01) {
      extraParts.push(`contrast(${take.contrast.toFixed(2)})`);
    }
    if (Math.abs(take.saturation - 1) > 0.01) {
      extraParts.push(`saturate(${take.saturation.toFixed(2)})`);
    }
    return [presetCss, ...extraParts].filter(Boolean).join(' ') || 'none';
  }, [activeSegment]);

  // Subtle live Ken Burns / Fade preview transform on active photo/take
  const activePreviewMotionStyle = useMemo(() => {
    if (!activeSegment) return {};
    const { take, startSec, durationSec } = activeSegment;
    const localElapsed = Math.max(0, playheadSec - startSec);
    const progress = Math.min(1, Math.max(0, localElapsed / Math.max(0.2, durationSec)));

    let opacity = 1;
    if (take.fadeInSec > 0.05 && localElapsed < take.fadeInSec) {
      opacity = Math.min(opacity, localElapsed / take.fadeInSec);
    }
    const remaining = durationSec - localElapsed;
    if (take.fadeOutSec > 0.05 && remaining < take.fadeOutSec) {
      opacity = Math.min(opacity, Math.max(0, remaining / take.fadeOutSec));
    }

    let transform = 'scale(1)';
    if (take.mediaType === 'image') {
      if (take.motion === 'zoom_in') {
        transform = `scale(${(1 + progress * 0.14).toFixed(3)})`;
      } else if (take.motion === 'zoom_out') {
        transform = `scale(${(1.14 - progress * 0.14).toFixed(3)})`;
      } else if (take.motion === 'pan_left') {
        transform = `scale(1.12) translateX(${(4 - progress * 8).toFixed(2)}%)`;
      } else if (take.motion === 'pan_right') {
        transform = `scale(1.12) translateX(${(-4 + progress * 8).toFixed(2)}%)`;
      }
    }

    return {
      filter: activeFilterCss,
      opacity: Number(opacity.toFixed(2)),
      transform,
      transition: isPlaying ? 'none' : 'transform 180ms ease-out',
    };
  }, [activeSegment, playheadSec, activeFilterCss, isPlaying]);

  const monitorBoxClass =
    aspectRatio === '9:16'
      ? 'h-full w-auto max-w-full aspect-[9/16]'
      : aspectRatio === '1:1'
      ? 'h-full w-auto max-w-full aspect-square'
      : 'w-full max-w-[680px] max-h-full aspect-video';

  const captionOverlayPosClass =
    captionPosition === 'top'
      ? 'top-5 justify-start'
      : captionPosition === 'center'
      ? 'inset-y-0 justify-center'
      : 'bottom-5 justify-end';

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#050608] text-slate-100">
      <input
        ref={fileInputRef}
        type="file"
        accept="video/mp4,video/webm,video/quicktime,image/*,audio/*"
        onChange={(e) => void handleUploadMedia(e, false)}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => void handleUploadMedia(e, true)}
        className="hidden"
      />
      {activeSoundtrackItem && (
        <audio
          ref={bgAudioPreviewRef}
          src={resolveApiUrl(activeSoundtrackItem.url)}
          loop
          preload="auto"
          className="hidden"
        />
      )}

      {/* Top Toolbar (Opaque Preto Carbono ChatGPT iOS) */}
      <div className="px-3 sm:px-5 py-2.5 border-b border-white/[0.08] bg-[#0b0d11] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-[#161920] border border-white/[0.08] text-emerald-400 flex items-center justify-center shrink-0">
            <Clapperboard className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <input
              type="text"
              value={projectTitle}
              onChange={(e) => setProjectTitle(e.target.value)}
              aria-label="Nome do projeto"
              className="bg-transparent text-sm font-semibold text-white focus:outline-none border-b border-transparent focus:border-emerald-400/50 truncate max-w-[180px] sm:max-w-[240px]"
            />
            <div className="flex items-center gap-2 text-[11px] text-slate-400 tabular-nums">
              <span>{takes.length} take(s)</span>
              <span aria-hidden="true">·</span>
              <span>{formatClock(totalDurationSec)}</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-400 font-medium">
                {quota.remaining}/{quota.limit.toLocaleString('pt-BR')} hoje
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto">
          {/* Aspect Ratio Switch */}
          <div className="inline-flex rounded-xl bg-[#14171d] border border-white/[0.07] p-0.5 gap-0.5 shrink-0">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setAspectRatio(opt.id)}
                title={opt.sub}
                className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  aspectRatio === opt.id
                    ? 'bg-white text-[#08090c]'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* AI Director Model Picker */}
          <div className="flex-1 min-w-[148px] sm:flex-initial sm:w-[205px]">
            <GlassSelect
              value={directorModel}
              options={editsModelOptions}
              onChange={setDirectorModel}
              ariaLabel="Modelo IA do KASH Edits"
              align="right"
              menuWidthClass="w-[290px]"
              triggerClassName="w-full min-h-[38px]"
            />
          </div>

          <button
            type="button"
            onClick={handleResetProject}
            disabled={busyAction !== null}
            title="Iniciar novo projeto em branco"
            className="kash-glass-control min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Novo</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={busyAction !== null}
            aria-label="Importar Mídia"
            className="kash-glass-control min-h-[38px] px-3 rounded-xl text-xs font-medium text-slate-100 hover:text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busyAction === 'upload' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Upload className="w-3.5 h-3.5" />
            )}
            <span className="hidden sm:inline">Importar</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRenderExport()}
            disabled={busyAction !== null || takes.length === 0}
            className="min-h-[38px] px-3.5 sm:px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#050806] text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            {busyAction === 'render' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>Exportar MP4</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {(errorMsg || statusMsg) && (
        <div
          className={`px-4 py-2 text-xs flex items-center justify-between gap-3 border-b shrink-0 ${
            errorMsg
              ? 'bg-[#251215] border-red-500/30 text-red-200'
              : 'bg-[#0e221b] border-emerald-500/25 text-emerald-200'
          }`}
        >
          <span className="truncate">{errorMsg || statusMsg}</span>
          <button
            type="button"
            onClick={() => {
              setErrorMsg(null);
              setStatusMsg(null);
            }}
            className="text-[11px] opacity-80 hover:opacity-100 cursor-pointer shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Main Studio Body */}
      <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_395px] xl:grid-cols-[minmax(0,1fr)_425px] lg:grid-rows-[minmax(0,1fr)_auto] overflow-y-auto lg:overflow-hidden kash-scroll">
        {/* Pane 1: Video Preview Monitor + Transport */}
        <div className="order-1 lg:col-start-1 lg:row-start-1 shrink-0 lg:shrink lg:min-h-0 flex flex-col items-center justify-center gap-3 p-3 sm:p-4 bg-[#050608]">
          <div className="w-full h-[265px] sm:h-[340px] lg:h-auto lg:flex-1 lg:min-h-0 flex items-center justify-center overflow-hidden">
            <div
              className={`relative ${monitorBoxClass} rounded-2xl bg-[#000000] border border-white/[0.08] overflow-hidden flex items-center justify-center`}
            >
              {activeSegment ? (
                activeSegment.take.mediaType === 'video' ? (
                  <video
                    ref={videoPreviewRef}
                    key={activeSegment.take.id}
                    src={activeSegment.take.url}
                    playsInline
                    preload="auto"
                    style={activePreviewMotionStyle}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <img
                    src={activeSegment.take.url}
                    alt={activeSegment.take.title}
                    style={activePreviewMotionStyle}
                    className="w-full h-full object-cover"
                  />
                )
              ) : (
                <div className="text-center px-6 py-8 space-y-2.5 max-w-xs">
                  <div className="w-12 h-12 rounded-2xl bg-[#161920] border border-white/[0.08] text-emerald-400 flex items-center justify-center mx-auto">
                    <Film className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold text-white">Timeline vazia</p>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Crie cenas com IA ao lado, importe vídeos/fotos/músicas ou escolha um template pronto para editar.
                  </p>
                </div>
              )}

              {/* Live Caption Preview Overlay */}
              {activeCaptions.length > 0 && (
                <div
                  className={`absolute inset-x-4 ${captionOverlayPosClass} flex flex-col items-center pointer-events-none gap-1`}
                >
                  {activeCaptions.map((cap) => (
                    <span
                      key={cap.id}
                      className={`max-w-[90%] text-balance leading-snug ${
                        captionStyle === 'bold_outline'
                          ? 'px-2 py-1 text-center text-base sm:text-lg font-extrabold text-yellow-300 drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]'
                          : captionStyle === 'minimal_bar'
                          ? 'px-3 py-1 rounded-md bg-[#0b0d11]/95 text-center text-xs sm:text-sm font-semibold text-white'
                          : 'px-3.5 py-1.5 rounded-xl bg-[#0b0d11]/90 text-center text-sm sm:text-base font-bold text-white shadow-lg'
                      }`}
                    >
                      {cap.text}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Playback & Quick Cut Transport */}
          <div className="w-full max-w-xl rounded-2xl kash-glass-panel border-0 px-3 py-2 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  if (!takes.length) return;
                  setIsPlaying((p) => !p);
                }}
                disabled={takes.length === 0}
                aria-label={isPlaying ? 'Pausar' : 'Reproduzir'}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-white text-[#08090c] flex items-center justify-center cursor-pointer disabled:opacity-40"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadSec(0);
                }}
                disabled={takes.length === 0}
                aria-label="Voltar ao início"
                className="kash-glass-control min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-200 cursor-pointer disabled:opacity-40"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setGlobalMuted((m) => !m)}
                aria-label={globalMuted ? 'Ativar som' : 'Silenciar'}
                className="kash-glass-control min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-200 cursor-pointer"
              >
                {globalMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </button>
            </div>

            <span className="text-[11px] sm:text-xs font-semibold text-slate-200 tabular-nums whitespace-nowrap shrink-0">
              {formatClock(playheadSec)} / {formatClock(totalDurationSec)}
            </span>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSplitAtPlayhead}
                disabled={!activeSegment}
                title="Dividir take no cursor"
                className="kash-glass-control min-h-[38px] px-2.5 rounded-xl text-xs font-medium text-slate-100 flex items-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Scissors className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden sm:inline">Cortar</span>
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={undoStack.length === 0}
                title="Desfazer"
                aria-label="Desfazer"
                className="kash-glass-control min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-100 cursor-pointer disabled:opacity-40"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={redoStack.length === 0}
                title="Refazer"
                aria-label="Refazer"
                className="kash-glass-control min-h-[38px] min-w-[38px] rounded-xl flex items-center justify-center text-slate-100 cursor-pointer disabled:opacity-40"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Exported Output Download Card */}
          {exportedOutput && (
            <div className="w-full max-w-xl rounded-2xl border border-emerald-500/35 bg-[#0e221b] p-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-200 truncate">
                  Pronto para baixar: {exportedOutput.filename}
                </p>
                <p className="text-[11px] text-emerald-300/80 tabular-nums">
                  {exportedOutput.durationSeconds}s · {(exportedOutput.sizeBytes / (1024 * 1024)).toFixed(2)} MB · Salvo no KASH Cloud
                </p>
              </div>
              <div className="flex items-center gap-2">
                {exportedOutput.srtContent && (
                  <button
                    type="button"
                    onClick={handleDownloadSrt}
                    className="min-h-[36px] px-3 rounded-xl bg-[#182c25] hover:bg-[#1e372e] text-white text-xs font-semibold cursor-pointer"
                  >
                    Baixar .SRT
                  </button>
                )}
                <a
                  href={resolveApiUrl(exportedOutput.url)}
                  download={exportedOutput.filename}
                  className="min-h-[36px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#04100a] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar MP4</span>
                </a>
              </div>
            </div>
          )}
        </div>

        {/* Pane 3: Inspector Tabs */}
        <div className="order-3 lg:col-start-2 lg:row-start-1 shrink-0 lg:min-h-0 lg:border-l border-white/[0.08] bg-[#0b0d11] flex flex-col lg:overflow-hidden">
          <div className="sticky top-0 z-10 lg:static p-2 border-b border-white/[0.08] grid grid-cols-3 gap-1 bg-[#0b0d11] shrink-0">
            <button
              type="button"
              onClick={() => setActiveInspectorTab('create')}
              className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                activeInspectorTab === 'create'
                  ? 'bg-white text-[#08090c]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Criar & IA</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveInspectorTab('edit')}
              className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                activeInspectorTab === 'edit'
                  ? 'bg-white text-[#08090c]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Cortes & Som</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveInspectorTab('captions')}
              className={`min-h-[38px] rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
                activeInspectorTab === 'captions'
                  ? 'bg-white text-[#08090c]'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Captions className="w-3.5 h-3.5" />
              <span>Legendas IA</span>
            </button>
          </div>

          <div className="lg:flex-1 lg:overflow-y-auto kash-scroll p-3.5 pb-6 space-y-4">
            {directorNotes && (
              <div className="rounded-2xl bg-[#111c18] border border-emerald-500/25 p-3 text-xs text-emerald-100 leading-relaxed">
                <p className="font-semibold text-emerald-300 mb-0.5">Diretor IA</p>
                <p>{directorNotes}</p>
              </div>
            )}

            {/* TAB 1: CREATE VIDEO, AUTO EDIT, TEMPLATES & MEDIA LIBRARY */}
            {activeInspectorTab === 'create' && (
              <>
                {/* 1-Click Magic Auto Edit */}
                <button
                  type="button"
                  onClick={() => void handleAiAutoEdit()}
                  disabled={busyAction !== null || takes.length === 0}
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-[#050806] text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45"
                >
                  {busyAction === 'auto_edit' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Wand2 className="w-4 h-4" />
                  )}
                  <span>Edição Mágica IA (Cortes + Cor + Som + Legendas)</span>
                </button>

                <div className="rounded-2xl kash-glass-panel border-0 p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-white">
                      Criar Cena ou Roteiro de Takes
                    </span>
                    <span className="text-[11px] text-emerald-400 font-medium">IA Liberada</span>
                  </div>

                  <textarea
                    value={scenePrompt}
                    onChange={(e) => setScenePrompt(e.target.value)}
                    rows={3}
                    placeholder="Ex: Drone sobrevoando cidade futurista à noite, depois close em pessoa trabalhando no notebook..."
                    className="w-full rounded-xl bg-[#080a0d] border border-white/[0.08] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400/50 resize-none"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[11px] text-slate-300 space-y-1">
                      <span>Duração ({genDurationSec}s)</span>
                      <input
                        type="range"
                        min={2}
                        max={5}
                        step={1}
                        value={genDurationSec}
                        onChange={(e) => setGenDurationSec(Number(e.target.value))}
                        className="w-full accent-emerald-500"
                      />
                    </label>
                    <label className="text-[11px] text-slate-300 space-y-1">
                      <span>Filtro Visual</span>
                      <select
                        value={genFilter}
                        onChange={(e) => setGenFilter(e.target.value as EditFilter)}
                        className="w-full min-h-[34px] rounded-lg bg-[#080a0d] border border-white/[0.1] px-2 text-xs text-white"
                      >
                        {FILTER_OPTIONS.map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  {mediaPool.some((m) => m.mediaType !== 'audio') && (
                    <label className="block text-[11px] text-slate-300 space-y-1">
                      <span>Mídia base opcional (foto/vídeo da biblioteca)</span>
                      <select
                        value={genRefAssetId ?? ''}
                        onChange={(e) =>
                          setGenRefAssetId(e.target.value ? Number(e.target.value) : null)
                        }
                        className="w-full min-h-[34px] rounded-lg bg-[#080a0d] border border-white/[0.1] px-2 text-xs text-white"
                      >
                        <option value="">Criar do zero com IA</option>
                        {mediaPool
                          .filter((m) => m.mediaType !== 'audio')
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.mediaType === 'video' ? 'Vídeo' : 'Foto'}: {m.filename}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleGenerateClip()}
                      disabled={busyAction !== null}
                      className="min-h-[40px] px-3 rounded-xl bg-white text-[#08090c] hover:bg-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'generate' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Film className="w-3.5 h-3.5" />
                      )}
                      <span>Gerar Take MP4</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleAiPlanTakes()}
                      disabled={busyAction !== null}
                      className="kash-glass-control min-h-[40px] px-3 rounded-xl text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {busyAction === 'plan' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Wand2 className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                      <span>Planejar Takes</span>
                    </button>
                  </div>
                </div>

                {/* Quick Style Templates */}
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-slate-200">
                    Templates Rápidos
                  </span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {QUICK_TEMPLATES.map((tpl) => (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyQuickTemplate(tpl)}
                        className="rounded-xl bg-[#14171d] hover:bg-[#1c2028] border border-white/[0.07] p-2 text-left cursor-pointer transition-colors"
                      >
                        <p className="text-[11px] font-semibold text-white truncate">
                          {tpl.label}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate mt-0.5">
                          {tpl.subtitle}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>

                {/* AI Planned Storyboard Takes */}
                {plannedTakes.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-slate-200">
                      Roteiro de Takes Sugerido
                    </p>
                    {plannedTakes.map((pt, idx) => (
                      <div
                        key={`${pt.title}_${idx}`}
                        className="rounded-2xl bg-[#14171d] border border-white/[0.08] p-3 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {pt.title}
                          </span>
                          <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                            {pt.durationSec}s · {pt.filter}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed">
                          {pt.prompt}
                        </p>
                        {pt.caption && (
                          <p className="text-[11px] text-emerald-300">
                            Legenda: "{pt.caption}"
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            void handleGenerateClip(
                              pt.prompt,
                              pt.durationSec,
                              pt.filter,
                              pt.caption
                            )
                          }
                          disabled={busyAction !== null}
                          className="w-full min-h-[34px] rounded-xl bg-[#1f242d] hover:bg-[#272d38] text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Gerar e Inserir Take</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Media Pool Library */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                      <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
                      <span>Sua Biblioteca</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      + Upload
                    </button>
                  </div>

                  {/* Pool Filter Tabs */}
                  <div className="flex items-center gap-1 bg-[#14171d] rounded-lg p-0.5">
                    {(
                      [
                        { id: 'all', label: 'Todos' },
                        { id: 'video', label: 'Vídeos' },
                        { id: 'image', label: 'Fotos' },
                        { id: 'audio', label: 'Áudios' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setPoolFilter(tab.id)}
                        className={`flex-1 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                          poolFilter === tab.id
                            ? 'bg-[#222731] text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {loadingLibrary ? (
                    <div className="py-6 flex items-center justify-center text-slate-400 text-xs gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Carregando mídias...</span>
                    </div>
                  ) : filteredMediaPool.length === 0 ? (
                    <p className="text-xs text-slate-400 py-3">
                      Nenhuma mídia encontrada neste filtro. Faça upload ou gere takes com IA.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      {filteredMediaPool.slice(0, 14).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => addMediaToTimeline(item)}
                          className="rounded-xl bg-[#14171d] hover:bg-[#1c2028] border border-white/[0.07] p-2 text-left space-y-1.5 cursor-pointer transition-colors"
                        >
                          <div className="flex items-center justify-between text-[10px] text-slate-400">
                            <span className="uppercase font-semibold text-emerald-400">
                              {item.mediaType === 'video'
                                ? 'MP4'
                                : item.mediaType === 'audio'
                                ? 'ÁUDIO'
                                : 'IMG'}
                            </span>
                            <Plus className="w-3 h-3 text-slate-300" />
                          </div>
                          <p className="text-[11px] font-medium text-white truncate">
                            {item.filename}
                          </p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {/* TAB 2: CUTS, COLOR GRADING, PHOTO MOTION, FADES & SOUNDTRACK */}
            {activeInspectorTab === 'edit' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleAiSmartCut()}
                    disabled={busyAction !== null || takes.length === 0}
                    className="min-h-[40px] px-3 rounded-xl bg-white text-[#08090c] hover:bg-slate-200 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === 'smart_cut' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Scissors className="w-3.5 h-3.5" />
                    )}
                    <span>Cortes IA</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleAiAutoEdit()}
                    disabled={busyAction !== null || takes.length === 0}
                    className="min-h-[40px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#050806] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === 'auto_edit' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="w-3.5 h-3.5" />
                    )}
                    <span>Edição Mágica</span>
                  </button>
                </div>

                {selectedTake ? (
                  <div className="rounded-2xl kash-glass-panel border-0 p-3.5 space-y-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white truncate">
                        Editando: {selectedTake.title}
                      </span>
                      <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                        {takeEffectiveDuration(selectedTake)}s
                      </span>
                    </div>

                    {/* 1-Click 4K Photo Enhance & Selective Background Removal when selected take is an image */}
                    {selectedTake.mediaType === 'image' && (
                      <div className="space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => void handleEnhancePhotoTake(selectedTake, 'enhance_4k')}
                            disabled={busyAction !== null}
                            className="min-h-[38px] px-2.5 rounded-xl bg-[#162720] hover:bg-[#1c3329] border border-emerald-500/35 text-emerald-200 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {busyAction === 'enhance' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <ImagePlus className="w-3.5 h-3.5" />
                            )}
                            <span>Aprimorar 4K</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleEnhancePhotoTake(selectedTake, 'remove_bg')}
                            disabled={busyAction !== null}
                            className="min-h-[38px] px-2.5 rounded-xl bg-[#18202c] hover:bg-[#202b3c] border border-white/[0.14] text-slate-100 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            {busyAction === 'remove_bg' ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Eraser className="w-3.5 h-3.5" />
                            )}
                            <span>Remover Fundo</span>
                          </button>
                        </div>
                        <input
                          type="text"
                          value={removeBgTargetPrompt}
                          onChange={(e) => setRemoveBgTargetPrompt(e.target.value)}
                          placeholder="Foco do recorte (opcional): ex. só a pessoa da direita"
                          disabled={busyAction !== null}
                          className="w-full rounded-lg bg-[#0d1118] border border-white/[0.08] px-2.5 py-1.5 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/50"
                        />
                      </div>
                    )}

                    {/* Trim In / Trim Out */}
                    <div className="space-y-2">
                      <label className="block text-[11px] text-slate-300">
                        <div className="flex justify-between mb-1">
                          <span>Início do corte</span>
                          <span className="tabular-nums">{selectedTake.trimStartSec.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={Math.max(0.2, selectedTake.trimEndSec - 0.6)}
                          step={0.1}
                          value={selectedTake.trimStartSec}
                          onChange={(e) =>
                            updateSelectedTake({ trimStartSec: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </label>

                      <label className="block text-[11px] text-slate-300">
                        <div className="flex justify-between mb-1">
                          <span>Fim do corte / Duração</span>
                          <span className="tabular-nums">{selectedTake.trimEndSec.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          min={Math.min(selectedTake.rawDurationSec, selectedTake.trimStartSec + 0.6)}
                          max={Math.max(selectedTake.rawDurationSec, 12)}
                          step={0.1}
                          value={selectedTake.trimEndSec}
                          onChange={(e) =>
                            updateSelectedTake({ trimEndSec: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </label>
                    </div>

                    {/* Speed & Volume */}
                    <div className="grid grid-cols-2 gap-3">
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <div className="flex justify-between">
                          <span>Velocidade</span>
                          <span className="tabular-nums">{selectedTake.speed.toFixed(2)}x</span>
                        </div>
                        <input
                          type="range"
                          min={0.5}
                          max={2.0}
                          step={0.05}
                          value={selectedTake.speed}
                          onChange={(e) =>
                            updateSelectedTake({ speed: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </label>

                      <label className="text-[11px] text-slate-300 space-y-1">
                        <div className="flex justify-between">
                          <span>Áudio do Take</span>
                          <span className="tabular-nums">
                            {selectedTake.muted ? 'Mudo' : `${Math.round(selectedTake.volume * 100)}%`}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.5}
                          step={0.05}
                          value={selectedTake.muted ? 0 : selectedTake.volume}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            updateSelectedTake({ volume: v, muted: v === 0 });
                          }}
                          className="w-full accent-emerald-500"
                        />
                      </label>
                    </div>

                    {/* Fade In / Fade Out */}
                    <div className="grid grid-cols-2 gap-3">
                      <label className="text-[11px] text-slate-300 space-y-1">
                        <div className="flex justify-between">
                          <span>Fade In</span>
                          <span className="tabular-nums">{selectedTake.fadeInSec.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2}
                          step={0.1}
                          value={selectedTake.fadeInSec}
                          onChange={(e) =>
                            updateSelectedTake({ fadeInSec: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </label>

                      <label className="text-[11px] text-slate-300 space-y-1">
                        <div className="flex justify-between">
                          <span>Fade Out</span>
                          <span className="tabular-nums">{selectedTake.fadeOutSec.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2}
                          step={0.1}
                          value={selectedTake.fadeOutSec}
                          onChange={(e) =>
                            updateSelectedTake({ fadeOutSec: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </label>
                    </div>

                    {/* Photo Ken Burns Motion */}
                    {selectedTake.mediaType === 'image' && (
                      <div className="space-y-1.5">
                        <span className="text-[11px] text-slate-300">Movimento da Foto</span>
                        <div className="grid grid-cols-3 gap-1.5">
                          {MOTION_OPTIONS.map((mo) => (
                            <button
                              key={mo.id}
                              type="button"
                              onClick={() => updateSelectedTake({ motion: mo.id }, true)}
                              className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium cursor-pointer border ${
                                selectedTake.motion === mo.id
                                  ? 'bg-[#162720] border-emerald-400/60 text-white'
                                  : 'bg-[#14171d] border-white/[0.07] text-slate-300 hover:text-white'
                              }`}
                            >
                              {mo.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Color Filter Grid */}
                    <div className="space-y-1.5">
                      <span className="text-[11px] text-slate-300">Filtros de Cor</span>
                      <div className="grid grid-cols-3 gap-1.5">
                        {FILTER_OPTIONS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => updateSelectedTake({ filter: f.id }, true)}
                            className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium cursor-pointer border ${
                              selectedTake.filter === f.id
                                ? 'bg-[#162720] border-emerald-400/60 text-white'
                                : 'bg-[#14171d] border-white/[0.07] text-slate-300 hover:text-white'
                            }`}
                          >
                            {f.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Fine Color Grading Sliders */}
                    <div className="space-y-2 pt-1 border-t border-white/[0.06]">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-medium text-slate-300">
                          Ajuste Fino de Cor
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateSelectedTake(
                              { brightness: 0, contrast: 1, saturation: 1 },
                              true
                            )
                          }
                          className="text-[10px] text-emerald-400 hover:text-emerald-300 cursor-pointer"
                        >
                          Resetar Cor
                        </button>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <label className="text-[10px] text-slate-400 space-y-1">
                          <div className="flex justify-between">
                            <span>Brilho</span>
                            <span className="tabular-nums">
                              {Math.round(selectedTake.brightness * 100)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-0.35}
                            max={0.35}
                            step={0.05}
                            value={selectedTake.brightness}
                            onChange={(e) =>
                              updateSelectedTake({ brightness: Number(e.target.value) })
                            }
                            className="w-full accent-emerald-500"
                          />
                        </label>

                        <label className="text-[10px] text-slate-400 space-y-1">
                          <div className="flex justify-between">
                            <span>Contraste</span>
                            <span className="tabular-nums">
                              {selectedTake.contrast.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={1.6}
                            step={0.05}
                            value={selectedTake.contrast}
                            onChange={(e) =>
                              updateSelectedTake({ contrast: Number(e.target.value) })
                            }
                            className="w-full accent-emerald-500"
                          />
                        </label>

                        <label className="text-[10px] text-slate-400 space-y-1">
                          <div className="flex justify-between">
                            <span>Saturação</span>
                            <span className="tabular-nums">
                              {selectedTake.saturation.toFixed(2)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1.8}
                            step={0.05}
                            value={selectedTake.saturation}
                            onChange={(e) =>
                              updateSelectedTake({ saturation: Number(e.target.value) })
                            }
                            className="w-full accent-emerald-500"
                          />
                        </label>
                      </div>
                    </div>

                    {/* Transition Picker */}
                    <label className="block text-[11px] text-slate-300 space-y-1">
                      <span>Transição de entrada do take</span>
                      <select
                        value={selectedTake.transition}
                        onChange={(e) =>
                          updateSelectedTake({ transition: e.target.value as EditTransition }, true)
                        }
                        className="w-full min-h-[36px] rounded-xl bg-[#080a0d] border border-white/[0.1] px-2.5 text-xs text-white"
                      >
                        {TRANSITION_OPTIONS.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    {/* Take Order / Duplicate / Delete */}
                    <div className="pt-1 flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleMoveTake(selectedTake.id, -1)}
                          aria-label="Mover take para esquerda"
                          className="kash-glass-control min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-slate-200 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveTake(selectedTake.id, 1)}
                          aria-label="Mover take para direita"
                          className="kash-glass-control min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-slate-200 cursor-pointer"
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleDuplicateTake(selectedTake)}
                          className="kash-glass-control min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium text-slate-100 flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          <span>Duplicar</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTake(selectedTake.id)}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#2a1518] hover:bg-[#381b1f] text-red-300 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Remover</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">
                    Selecione ou adicione um take na timeline para ajustar cortes, cor, velocidade e movimento.
                  </p>
                )}

                {/* Track 3: Background Soundtrack Controls */}
                <div className="rounded-2xl kash-glass-panel border-0 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Music className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Trilha Sonora / Música de Fundo</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 font-medium cursor-pointer"
                    >
                      + Enviar MP3
                    </button>
                  </div>

                  {/* Built-in moods */}
                  <div className="grid grid-cols-2 gap-1.5">
                    {SOUNDTRACK_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          setSoundtrackAssetId(null);
                          setSoundtrackPreset(opt.id);
                        }}
                        className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium cursor-pointer border ${
                          !soundtrackAssetId && soundtrackPreset === opt.id
                            ? 'bg-[#162720] border-emerald-400/60 text-white'
                            : 'bg-[#14171d] border-white/[0.07] text-slate-300 hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  {audioPoolItems.length > 0 && (
                    <label className="block text-[11px] text-slate-300 space-y-1">
                      <span>Ou usar áudio enviado da sua biblioteca</span>
                      <select
                        value={soundtrackAssetId ?? ''}
                        onChange={(e) => {
                          const v = e.target.value ? Number(e.target.value) : null;
                          setSoundtrackAssetId(v);
                          if (v) setSoundtrackPreset('none');
                        }}
                        className="w-full min-h-[34px] rounded-lg bg-[#080a0d] border border-white/[0.1] px-2 text-xs text-white"
                      >
                        <option value="">Usar estilo selecionado acima</option>
                        {audioPoolItems.map((aud) => (
                          <option key={aud.id} value={aud.id}>
                            {aud.filename}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {(soundtrackAssetId || soundtrackPreset !== 'none') && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <label className="text-[10px] text-slate-400 space-y-1">
                        <div className="flex justify-between">
                          <span>Volume</span>
                          <span className="tabular-nums">
                            {Math.round(soundtrackVolume * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.05}
                          max={1.2}
                          step={0.05}
                          value={soundtrackVolume}
                          onChange={(e) => setSoundtrackVolume(Number(e.target.value))}
                          className="w-full accent-emerald-500"
                        />
                      </label>
                      <label className="text-[10px] text-slate-400 space-y-1">
                        <div className="flex justify-between">
                          <span>Fade In</span>
                          <span className="tabular-nums">{soundtrackFadeIn.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2.5}
                          step={0.1}
                          value={soundtrackFadeIn}
                          onChange={(e) => setSoundtrackFadeIn(Number(e.target.value))}
                          className="w-full accent-emerald-500"
                        />
                      </label>
                      <label className="text-[10px] text-slate-400 space-y-1">
                        <div className="flex justify-between">
                          <span>Fade Out</span>
                          <span className="tabular-nums">{soundtrackFadeOut.toFixed(1)}s</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={2.5}
                          step={0.1}
                          value={soundtrackFadeOut}
                          onChange={(e) => setSoundtrackFadeOut(Number(e.target.value))}
                          className="w-full accent-emerald-500"
                        />
                      </label>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: AUTO CAPTIONS */}
            {activeInspectorTab === 'captions' && (
              <div className="space-y-3.5">
                <div className="rounded-2xl kash-glass-panel border-0 p-3.5 space-y-2.5">
                  <p className="text-xs font-semibold text-white">
                    Legenda Automática com IA
                  </p>
                  <input
                    type="text"
                    value={captionContextPrompt}
                    onChange={(e) => setCaptionContextPrompt(e.target.value)}
                    placeholder="Assunto / fala do vídeo (opcional)..."
                    className="w-full min-h-[36px] rounded-xl bg-[#080a0d] border border-white/[0.1] px-3 text-xs text-white placeholder:text-slate-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => void handleAiAutoCaptions()}
                    disabled={busyAction !== null || takes.length === 0}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-[#050806] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    {busyAction === 'auto_caption' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Captions className="w-3.5 h-3.5" />
                    )}
                    <span>Gerar Legendas Automáticas</span>
                  </button>

                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] text-slate-300">Estilo</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {CAPTION_STYLE_OPTIONS.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setCaptionStyle(st.id)}
                          className={`min-h-[34px] px-2 rounded-lg text-[11px] font-medium cursor-pointer border ${
                            captionStyle === st.id
                              ? 'bg-[#162720] border-emerald-400/60 text-white'
                              : 'bg-[#14171d] border-white/[0.07] text-slate-300'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-[11px] text-slate-300">Posição na Tela</span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {CAPTION_POSITION_OPTIONS.map((pos) => (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() => setCaptionPosition(pos.id)}
                          className={`min-h-[32px] px-2 rounded-lg text-[11px] font-medium cursor-pointer border ${
                            captionPosition === pos.id
                              ? 'bg-[#162720] border-emerald-400/60 text-white'
                              : 'bg-[#14171d] border-white/[0.07] text-slate-300'
                          }`}
                        >
                          {pos.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="flex items-center justify-between pt-1 text-xs text-slate-200 cursor-pointer">
                    <span>Gravar legenda no MP4 exportado</span>
                    <button
                      type="button"
                      onClick={() => setBurnCaptions((b) => !b)}
                      className={`w-9 h-5 rounded-full transition-colors flex items-center px-0.5 cursor-pointer ${
                        burnCaptions ? 'bg-emerald-500 justify-end' : 'bg-[#222731] justify-start'
                      }`}
                    >
                      <span className="w-4 h-4 rounded-full bg-white flex items-center justify-center">
                        {burnCaptions && <Check className="w-2.5 h-2.5 text-emerald-700" />}
                      </span>
                    </button>
                  </label>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    Segmentos ({captions.length})
                  </span>
                  <div className="flex items-center gap-2">
                    {captions.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadSrt}
                        className="text-[11px] text-slate-300 hover:text-white cursor-pointer"
                      >
                        Baixar .SRT
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setCaptions((prev) => [
                          ...prev,
                          {
                            id: `cap_${Date.now()}`,
                            startSec: Number(playheadSec.toFixed(1)),
                            endSec: Number(Math.max(playheadSec + 2, 2).toFixed(1)),
                            text: 'Nova legenda',
                          },
                        ])
                      }
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 font-semibold cursor-pointer"
                    >
                      + Adicionar
                    </button>
                  </div>
                </div>

                <div className="space-y-2">
                  {captions.map((cap) => (
                    <div
                      key={cap.id}
                      className="rounded-xl bg-[#14171d] border border-white/[0.08] p-2.5 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-[11px] text-slate-300">
                          <input
                            type="number"
                            step={0.1}
                            min={0}
                            value={cap.startSec}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCaptions((prev) =>
                                prev.map((c) => (c.id === cap.id ? { ...c, startSec: val } : c))
                              );
                            }}
                            className="w-14 rounded bg-[#080a0d] border border-white/[0.1] px-1.5 py-0.5 text-white tabular-nums"
                          />
                          <span>até</span>
                          <input
                            type="number"
                            step={0.1}
                            min={0.2}
                            value={cap.endSec}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setCaptions((prev) =>
                                prev.map((c) => (c.id === cap.id ? { ...c, endSec: val } : c))
                              );
                            }}
                            className="w-14 rounded bg-[#080a0d] border border-white/[0.1] px-1.5 py-0.5 text-white tabular-nums"
                          />
                          <span>s</span>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setCaptions((prev) => prev.filter((c) => c.id !== cap.id))
                          }
                          aria-label="Excluir legenda"
                          className="text-red-300 hover:text-red-200 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <input
                        type="text"
                        value={cap.text}
                        onChange={(e) => {
                          const text = e.target.value;
                          setCaptions((prev) =>
                            prev.map((c) => (c.id === cap.id ? { ...c, text } : c))
                          );
                        }}
                        className="w-full rounded-lg bg-[#080a0d] border border-white/[0.08] px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Pane 2: Multi-Track Timeline (Takes + Legendas + Trilha Sonora + Zoom) */}
        <div className="order-2 lg:col-span-2 lg:row-start-2 shrink-0 border-y lg:border-y-0 lg:border-t border-white/[0.08] bg-[#090b0f] px-3 sm:px-5 py-2.5 space-y-2">
          <div className="flex items-center gap-3">
            {totalDurationSec > 0 ? (
              <input
                type="range"
                min={0}
                max={totalDurationSec}
                step={0.05}
                value={Math.min(playheadSec, totalDurationSec)}
                onChange={(e) => {
                  setIsPlaying(false);
                  setPlayheadSec(Number(e.target.value));
                }}
                aria-label="Cursor da timeline"
                className="flex-1 accent-emerald-500 h-1.5 cursor-pointer"
              />
            ) : (
              <span className="flex-1 text-[11px] text-slate-500">
                Timeline multi-faixas pronta
              </span>
            )}
            <label className="hidden sm:flex items-center gap-1.5 text-[10px] text-slate-400 shrink-0">
              <ZoomIn className="w-3 h-3" />
              <input
                type="range"
                min={0.6}
                max={2.2}
                step={0.1}
                value={timelineZoom}
                onChange={(e) => setTimelineZoom(Number(e.target.value))}
                aria-label="Zoom da timeline"
                className="w-20 accent-emerald-500 h-1 cursor-pointer"
              />
            </label>
          </div>

          {/* Track 1: Takes */}
          <div className="flex items-center gap-2 overflow-x-auto kash-scroll pb-1">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 w-14 shrink-0">
              Takes
            </span>
            {timelineSegments.length === 0 ? (
              <div className="h-11 flex-1 rounded-xl border border-dashed border-white/[0.12] flex items-center justify-center text-[11px] text-slate-500">
                Importe ou gere takes para montar sua sequência
              </div>
            ) : (
              timelineSegments.map(({ take, startSec, durationSec }) => {
                const isSelected = selectedTake?.id === take.id;
                return (
                  <button
                    key={take.id}
                    type="button"
                    onClick={() => {
                      setSelectedTakeId(take.id);
                      setPlayheadSec(startSec);
                      setIsPlaying(false);
                    }}
                    style={{
                      minWidth: `${Math.max(100, Math.round(durationSec * 34 * timelineZoom))}px`,
                    }}
                    className={`h-11 px-2.5 rounded-xl border text-left flex flex-col justify-center cursor-pointer transition-colors shrink-0 ${
                      isSelected
                        ? 'bg-[#162720] border-emerald-400/70 text-white'
                        : 'bg-[#14171d] border-white/[0.08] text-slate-200 hover:bg-[#1c2028]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold truncate max-w-[120px]">
                        {take.title}
                      </span>
                      <span className="text-[10px] text-slate-300 tabular-nums">
                        {durationSec}s
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 truncate">
                      {take.filter !== 'original' ? take.filter : 'original'} ·{' '}
                      {take.speed !== 1 ? `${take.speed}x` : take.transition}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          {/* Track 2: Captions */}
          {captions.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto kash-scroll pb-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 w-14 shrink-0">
                Legendas
              </span>
              <div className="flex items-center gap-1.5">
                {captions.map((cap) => (
                  <button
                    key={cap.id}
                    type="button"
                    onClick={() => {
                      setPlayheadSec(cap.startSec);
                      setActiveInspectorTab('captions');
                    }}
                    className="h-7 px-2.5 rounded-lg bg-[#251f10] border border-amber-400/30 text-[11px] text-amber-200 truncate max-w-[180px] cursor-pointer"
                  >
                    {cap.text}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Track 3: Soundtrack Audio */}
          {(soundtrackAssetId || soundtrackPreset !== 'none') && (
            <div className="flex items-center gap-2 overflow-x-auto kash-scroll pb-0.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 w-14 shrink-0">
                Trilha
              </span>
              <button
                type="button"
                onClick={() => setActiveInspectorTab('edit')}
                className="h-7 px-3 rounded-lg bg-[#10242b] border border-cyan-400/30 text-[11px] text-cyan-200 flex items-center gap-1.5 cursor-pointer truncate max-w-[280px]"
              >
                <Music className="w-3 h-3 shrink-0" />
                <span className="truncate">
                  {activeSoundtrackItem
                    ? `${activeSoundtrackItem.filename} (${Math.round(soundtrackVolume * 100)}%)`
                    : `Trilha ${SOUNDTRACK_OPTIONS.find((s) => s.id === soundtrackPreset)?.label || soundtrackPreset} (${Math.round(soundtrackVolume * 100)}%)`}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
