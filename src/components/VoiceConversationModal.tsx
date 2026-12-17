import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AudioLines,
  Loader2,
  Mic,
  PhoneOff,
  Radio,
  Send,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch, buildLiveVoiceWsUrl, streamChatRequest } from '../lib/api.ts';
import type { ChatMessage, Conversation, UserPreferences } from '../types/kash.ts';
import { GlassSelect, type GlassSelectOption } from './GlassSelect.tsx';

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

interface VoiceConversationModalProps {
  open: boolean;
  onClose: () => void;
  conversationId?: number;
  model: string;
  voiceName: UserPreferences['voiceName'];
  speechRate: number;
  responseLanguage?: string;
  onChangeVoice: (voice: UserPreferences['voiceName']) => void;
  onConversationCreated: (conv: Conversation) => void;
  onTurnCompleted: (userMsg: ChatMessage | null, assistantMsg: ChatMessage) => void;
}

const VOICES: Array<GlassSelectOption<UserPreferences['voiceName']>> = [
  { value: 'Kore', label: 'Kore · Clara', description: 'Tom limpo e articulado', icon: AudioLines },
  { value: 'Puck', label: 'Puck · Dinâmica', description: 'Ritmo expressivo e ágil', icon: AudioLines },
  { value: 'Charon', label: 'Charon · Grave', description: 'Voz profunda e serena', icon: AudioLines },
  { value: 'Fenrir', label: 'Fenrir · Firme', description: 'Presença forte e objetiva', icon: AudioLines },
  { value: 'Zephyr', label: 'Zephyr · Suave', description: 'Leve e acolhedora', icon: AudioLines },
];

function floatTo16BitPcmBuffer(input: Float32Array, inputSampleRate: number): ArrayBuffer {
  const targetRate = 16000;
  let samples = input;
  if (inputSampleRate !== targetRate && inputSampleRate > targetRate) {
    const ratio = inputSampleRate / targetRate;
    const newLen = Math.floor(input.length / ratio);
    const resampled = new Float32Array(newLen);
    for (let i = 0; i < newLen; i++) {
      const idx = Math.floor(i * ratio);
      resampled[i] = input[idx];
    }
    samples = resampled;
  }
  const buffer = new ArrayBuffer(samples.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function arrayBufferToBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export const VoiceConversationModal: React.FC<VoiceConversationModalProps> = ({
  open,
  onClose,
  conversationId,
  model,
  voiceName,
  speechRate,
  responseLanguage = 'pt-BR',
  onChangeVoice,
  onConversationCreated,
  onTurnCompleted,
}) => {
  const [voiceMode, setVoiceMode] = useState<'live' | 'turn'>('live');
  const [status, setStatus] = useState<
    'idle' | 'connecting' | 'live' | 'listening' | 'thinking' | 'speaking'
  >('idle');
  const [transcript, setTranscript] = useState('');
  const [replyText, setReplyText] = useState('');
  const [quickTextInput, setQuickTextInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [useRecorderMode, setUseRecorderMode] = useState(false);

  // Turn-based refs
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const activeConvIdRef = useRef<number | undefined>(conversationId);

  // Real-time WebSocket + WebAudio PCM refs
  const wsRef = useRef<WebSocket | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const scheduledSourcesRef = useRef<AudioBufferSourceNode[]>([]);

  useEffect(() => {
    activeConvIdRef.current = conversationId;
  }, [conversationId]);

  const stopQueuedPcmAudio = () => {
    for (const src of scheduledSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    scheduledSourcesRef.current = [];
    if (audioCtxRef.current) {
      nextStartTimeRef.current = audioCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  };

  const stopLiveSession = () => {
    stopQueuedPcmAudio();
    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'audio_end' }));
        }
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => undefined);
      audioCtxRef.current = null;
    }
    setStatus('idle');
  };

  const stopAudioPlayback = () => {
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      audioPlayerRef.current.src = '';
      audioPlayerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    stopQueuedPcmAudio();
    if (status === 'speaking') {
      setStatus(wsRef.current?.readyState === WebSocket.OPEN ? 'live' : 'idle');
    }
  };

  useEffect(() => {
    if (!open) {
      recognitionRef.current?.stop();
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      abortControllerRef.current?.abort();
      stopAudioPlayback();
      stopLiveSession();
      setStatus('idle');
      setError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const scheduleIncomingPcmChunk = (dataBase64: string) => {
    const ctx = audioCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const int16 = base64ToInt16Array(dataBase64);
    if (!int16.length) return;

    const floatData = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      floatData[i] = int16[i] / 32768;
    }
    const audioBuf = ctx.createBuffer(1, floatData.length, 24000);
    audioBuf.copyToChannel(floatData, 0);

    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);

    const now = ctx.currentTime;
    const startAt = Math.max(now + 0.02, nextStartTimeRef.current);
    src.start(startAt);
    nextStartTimeRef.current = startAt + audioBuf.duration;

    scheduledSourcesRef.current.push(src);
    src.onended = () => {
      scheduledSourcesRef.current = scheduledSourcesRef.current.filter((s) => s !== src);
      if (
        scheduledSourcesRef.current.length === 0 &&
        wsRef.current?.readyState === WebSocket.OPEN
      ) {
        setStatus('live');
      }
    };
    setStatus('speaking');
  };

  const startLiveSession = async () => {
    setError(null);
    setTranscript('');
    setReplyText('');
    setStatus('connecting');

    try {
      const wsUrl = await buildLiveVoiceWsUrl(voiceName, responseLanguage);
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      micStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx({ sampleRate: 16000 });
      audioCtxRef.current = ctx;
      nextStartTimeRef.current = ctx.currentTime;

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data || '{}')) as {
            type?: string;
            dataBase64?: string;
            text?: string;
            message?: string;
          };
          if (msg.type === 'ready') {
            setStatus('live');
          } else if (msg.type === 'audio' && msg.dataBase64) {
            scheduleIncomingPcmChunk(msg.dataBase64);
          } else if (msg.type === 'input_transcript' && msg.text) {
            setTranscript((prev) => `${prev} ${msg.text}`.trim());
          } else if (msg.type === 'output_transcript' && msg.text) {
            setReplyText((prev) => `${prev} ${msg.text}`.trim());
          } else if (msg.type === 'interrupted') {
            stopQueuedPcmAudio();
            setStatus('live');
          } else if (msg.type === 'turn_complete') {
            if (scheduledSourcesRef.current.length === 0) {
              setStatus('live');
            }
          } else if (msg.type === 'error') {
            setError(msg.message || 'Erro no canal KASH Voice ao vivo.');
            stopLiveSession();
          } else if (msg.type === 'closed') {
            stopLiveSession();
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => {
        setError('Falha na conexão em tempo real. Você pode usar o modo Por Turnos.');
        stopLiveSession();
      };

      ws.onopen = () => {
        if (!micStreamRef.current || !audioCtxRef.current) return;
        const source = audioCtxRef.current.createMediaStreamSource(micStreamRef.current);
        const processor = audioCtxRef.current.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        const actualRate = audioCtxRef.current.sampleRate;
        processor.onaudioprocess = (ev) => {
          if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
          const channel = ev.inputBuffer.getChannelData(0);
          const pcm = floatTo16BitPcmBuffer(channel, actualRate);
          wsRef.current.send(
            JSON.stringify({
              type: 'audio',
              dataBase64: arrayBufferToBase64(pcm),
            })
          );
        };

        source.connect(processor);
        processor.connect(audioCtxRef.current.destination);
      };
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Não foi possível abrir o microfone ou conectar ao KASH Live.'
      );
      stopLiveSession();
    }
  };

  const sendLiveTextMessage = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = quickTextInput.trim();
    if (!clean || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    setTranscript(clean);
    setReplyText('');
    wsRef.current.send(JSON.stringify({ type: 'text', text: clean }));
    setQuickTextInput('');
  };

  // Classic turn-based fallback mode
  const speakResponse = async (text: string) => {
    if (!text.trim()) {
      setStatus('idle');
      return;
    }
    setStatus('speaking');
    try {
      const res = await apiFetch<{ audioDataUrl: string }>('/api/audio/tts', {
        method: 'POST',
        body: JSON.stringify({ text, voiceName, language: responseLanguage }),
      });
      const audio = new Audio(res.audioDataUrl);
      audio.playbackRate = speechRate || 1.0;
      audioPlayerRef.current = audio;
      audio.onended = () => {
        audioPlayerRef.current = null;
        setStatus('idle');
      };
      audio.onerror = () => {
        audioPlayerRef.current = null;
        setStatus('idle');
      };
      await audio.play();
    } catch {
      if ('speechSynthesis' in window) {
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = responseLanguage || 'pt-BR';
        utter.rate = speechRate || 1.0;
        utter.onend = () => setStatus('idle');
        utter.onerror = () => setStatus('idle');
        window.speechSynthesis.speak(utter);
      } else {
        setStatus('idle');
      }
    }
  };

  const sendSpokenQuery = async (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean) {
      setStatus('idle');
      return;
    }
    setStatus('thinking');
    setReplyText('');
    setError(null);

    const controller = new AbortController();
    abortControllerRef.current = controller;
    let streamedUserMsg: ChatMessage | null = null;
    let accumulated = '';

    try {
      await streamChatRequest(
        {
          conversationId: activeConvIdRef.current,
          message: clean,
          tool: 'chat',
          model,
          signal: controller.signal,
        },
        {
          onConversation: (conv) => {
            activeConvIdRef.current = conv.id;
            onConversationCreated(conv);
          },
          onUserMessage: (msg) => {
            streamedUserMsg = msg;
          },
          onChunk: (chunk) => {
            accumulated += chunk;
            setReplyText(accumulated);
          },
          onDone: ({ assistantMessage }) => {
            onTurnCompleted(streamedUserMsg, assistantMessage);
            void speakResponse(assistantMessage.content);
          },
          onError: (errMsg) => {
            setError(errMsg);
            setStatus('idle');
          },
        }
      );
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setError(err instanceof Error ? err.message : 'Erro na conversa por voz.');
        setStatus('idle');
      }
    }
  };

  const startListeningTurn = async () => {
    setError(null);
    stopAudioPlayback();
    setTranscript('');

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (SpeechRec && !useRecorderMode) {
      try {
        const rec = new SpeechRec();
        rec.lang = responseLanguage || 'pt-BR';
        rec.interimResults = true;
        rec.continuous = false;
        let finalTranscript = '';

        rec.onresult = (event) => {
          let combined = '';
          for (let i = 0; i < event.results.length; i++) {
            combined += event.results[i][0].transcript;
          }
          finalTranscript = combined;
          setTranscript(combined);
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') {
            setError('Permissão do microfone negada. Libere o microfone nas configurações.');
            setStatus('idle');
          } else {
            setUseRecorderMode(true);
            setStatus('idle');
          }
        };

        rec.onend = () => {
          recognitionRef.current = null;
          if (finalTranscript.trim()) {
            void sendSpokenQuery(finalTranscript);
          } else {
            setStatus('idle');
          }
        };

        recognitionRef.current = rec;
        setStatus('listening');
        rec.start();
        return;
      } catch {
        setUseRecorderMode(true);
      }
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setStatus('idle');
          return;
        }
        setStatus('thinking');
        const reader = new FileReader();
        reader.onloadend = async () => {
          const resultStr = String(reader.result || '');
          const base64 = resultStr.split(',')[1] || '';
          try {
            const res = await apiFetch<{ text: string }>('/api/audio/transcribe', {
              method: 'POST',
              body: JSON.stringify({
                audioBase64: base64,
                mimeType: blob.type || 'audio/webm',
                language: responseLanguage,
              }),
            });
            setTranscript(res.text);
            await sendSpokenQuery(res.text);
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Falha ao transcrever áudio.');
            setStatus('idle');
          }
        };
        reader.readAsDataURL(blob);
      };
      mediaRecorderRef.current = recorder;
      setStatus('listening');
      recorder.start();
    } catch {
      setError('Não foi possível acessar o microfone. Verifique as permissões.');
      setStatus('idle');
    }
  };

  const stopListeningTurn = () => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const isLiveConnected = status === 'live' || status === 'connecting' || (voiceMode === 'live' && status === 'speaking');

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.98 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98 }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          style={{ willChange: 'transform, opacity' }}
          className="fixed inset-0 z-50 bg-[#050609]/96 flex flex-col justify-between p-5 sm:p-8 pt-safe"
        >
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <img
                src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                alt="Kash IA Voz"
                referrerPolicy="no-referrer"
                className="w-9 h-9 rounded-[11px] object-cover border border-white/15"
              />
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  KASH Voice
                </h2>
                <p className="text-xs text-slate-400">
                  {status === 'connecting'
                    ? 'Conectando canal bidirecional ao vivo...'
                    : status === 'live'
                    ? 'Ao vivo · Pode falar naturalmente (interrupções ativas)'
                    : status === 'listening'
                    ? 'Ouvindo você...'
                    : status === 'thinking'
                    ? 'Processando resposta...'
                    : status === 'speaking'
                    ? 'Kash IA falando...'
                    : voiceMode === 'live'
                    ? 'Modo Tempo Real (PCM bidirecional)'
                    : 'Modo Por Turnos (salva no chat)'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center p-1 rounded-full bg-[#151a28] border border-white/[0.14]">
                <button
                  type="button"
                  onClick={() => {
                    stopLiveSession();
                    setVoiceMode('live');
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    voiceMode === 'live' ? 'bg-blue-600 text-white' : 'text-slate-300'
                  }`}
                >
                  Tempo Real
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopLiveSession();
                    setVoiceMode('turn');
                  }}
                  className={`min-h-[34px] px-3 py-1 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                    voiceMode === 'turn' ? 'bg-blue-600 text-white' : 'text-slate-300'
                  }`}
                >
                  Por Turnos
                </button>
              </div>

              <GlassSelect
                ariaLabel="Selecionar voz"
                value={voiceName}
                options={VOICES}
                onChange={(val) => onChangeVoice(val)}
                menuWidthClass="w-[248px]"
                triggerClassName="min-h-[42px] rounded-full bg-[#161b29] border-white/[0.16]"
              />

              <motion.button
                whileTap={{ scale: 0.92 }}
                type="button"
                onClick={onClose}
                aria-label="Fechar modo voz"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full kash-glass-control text-slate-100 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </motion.button>
            </div>
          </div>

          <div className="flex-1 flex flex-col items-center justify-center max-w-2xl mx-auto w-full text-center px-2 overflow-y-auto">
            <div className="relative flex items-center justify-center my-6">
              {(status === 'listening' || status === 'speaking' || status === 'live') && (
                <motion.div
                  animate={{ scale: [1, 1.24, 1], opacity: [0.35, 0.08, 0.35] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
                  className={`absolute w-52 h-52 rounded-full border ${
                    status === 'speaking' ? 'border-violet-400/50' : 'border-blue-400/50'
                  }`}
                />
              )}
              <motion.div
                animate={{
                  scale:
                    status === 'listening' || status === 'speaking' || status === 'live'
                      ? 1.04
                      : 1,
                }}
                transition={{ type: 'spring', stiffness: 260, damping: 24 }}
                className={`relative w-36 h-36 sm:w-44 sm:h-44 rounded-full flex items-center justify-center border ios-glass ${
                  status === 'listening' || status === 'live'
                    ? 'border-blue-400/60 shadow-[0_0_70px_rgba(59,130,246,0.3)]'
                    : status === 'speaking'
                    ? 'border-violet-400/60 shadow-[0_0_70px_rgba(124,58,237,0.3)]'
                    : status === 'thinking' || status === 'connecting'
                    ? 'border-blue-500/40'
                    : 'border-white/[0.12]'
                }`}
              >
                {status === 'thinking' || status === 'connecting' ? (
                  <Loader2 className="w-11 h-11 text-blue-400 animate-spin" />
                ) : status === 'speaking' ? (
                  <Volume2 className="w-11 h-11 text-violet-300" />
                ) : status === 'listening' || status === 'live' ? (
                  <Radio className="w-11 h-11 text-blue-300" />
                ) : (
                  <img
                    src="/assets/aistudio/kash_imagem_mx6phbrz_1.png_f10b1a0b.webp"
                    alt="Kash IA"
                    referrerPolicy="no-referrer"
                    className="w-24 h-24 rounded-full object-cover opacity-90"
                  />
                )}
              </motion.div>
            </div>

            <AnimatePresence mode="wait">
              {transcript && (
                <motion.div
                  key={transcript}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mb-3 max-w-xl"
                >
                  <p className="text-xs text-slate-400 mb-1">Você</p>
                  <p className="text-sm sm:text-base font-medium text-white">{transcript}</p>
                </motion.div>
              )}
            </AnimatePresence>

            {replyText && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                className="max-h-40 overflow-y-auto w-full rounded-3xl ios-card border border-white/[0.08] p-4 text-left"
              >
                <p className="text-xs text-blue-400 font-medium mb-1">Kash IA</p>
                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                  {replyText}
                </p>
              </motion.div>
            )}

            {voiceMode === 'live' && status === 'live' && (
              <form
                onSubmit={sendLiveTextMessage}
                className="mt-4 w-full max-w-md flex items-center gap-2"
              >
                <input
                  type="text"
                  value={quickTextInput}
                  onChange={(e) => setQuickTextInput(e.target.value)}
                  placeholder="Ou digite uma mensagem na chamada..."
                  className="flex-1 min-h-[40px] px-3.5 rounded-full bg-white/[0.06] border border-white/[0.1] text-xs text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-400"
                />
                <button
                  type="submit"
                  disabled={!quickTextInput.trim()}
                  className="min-h-[40px] min-w-[40px] rounded-full bg-blue-600 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            )}

            {error && (
              <div className="mt-4 rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-sm text-red-200">
                {error}
              </div>
            )}
          </div>

          <div className="flex items-center justify-center gap-3 pb-safe">
            {status === 'speaking' && (
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={stopAudioPlayback}
                className="min-h-[54px] px-6 rounded-full bg-red-600/20 border border-red-500/40 text-red-200 hover:bg-red-600/30 font-medium text-sm flex items-center gap-2.5 cursor-pointer"
              >
                <VolumeX className="w-5 h-5" />
                <span>Silenciar fala</span>
              </motion.button>
            )}

            {voiceMode === 'live' ? (
              isLiveConnected ? (
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={stopLiveSession}
                  className="min-h-[56px] px-8 rounded-full bg-red-600 hover:bg-red-500 text-white font-semibold text-sm flex items-center gap-2.5 shadow-lg cursor-pointer"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>Encerrar chamada ao vivo</span>
                </motion.button>
              ) : (
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  type="button"
                  onClick={() => void startLiveSession()}
                  className="min-h-[56px] px-8 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-semibold text-sm flex items-center gap-2.5 shadow-lg shadow-blue-950/50 cursor-pointer"
                >
                  <Radio className="w-5 h-5" />
                  <span>Iniciar KASH Voice ao Vivo</span>
                </motion.button>
              )
            ) : status === 'listening' ? (
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={stopListeningTurn}
                className="min-h-[56px] px-8 rounded-full bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm flex items-center gap-2.5 shadow-lg shadow-blue-950/50 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                <span>Enviar áudio</span>
              </motion.button>
            ) : (
              <motion.button
                whileTap={{ scale: 0.95 }}
                type="button"
                onClick={() => void startListeningTurn()}
                disabled={status === 'thinking'}
                className="min-h-[56px] px-8 rounded-full bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white font-semibold text-sm flex items-center gap-2.5 shadow-lg shadow-blue-950/50 cursor-pointer disabled:opacity-50"
              >
                <Mic className="w-5 h-5" />
                <span>{status === 'thinking' ? 'Pensando...' : 'Falar com KASH'}</span>
              </motion.button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
