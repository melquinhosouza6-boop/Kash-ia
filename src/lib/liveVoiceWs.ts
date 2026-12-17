import type { Server as HttpServer } from 'node:http';
import { Behavior, Modality, Type, type LiveServerMessage } from '@google/genai';
import { WebSocketServer, type WebSocket } from 'ws';
import { authenticateBearerToken } from '../middleware/auth.ts';
import { v1BetaAi } from './gemini.ts';
import { executeKashTool, type KashToolContext } from './kashToolsEngine.ts';
import { checkUserQuota, estimateTokens, recordUsageLog } from './platformPlans.ts';

function cleanUnusedCheck(str: string): string {
  return str.replace(/\s+/g, ' ').trim();
}

export function attachLiveVoiceWebSocket(httpServer: HttpServer) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', async (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (parsed.pathname !== '/ws/live-voice') {
        return; // Let Vite/other upgrade handlers process other paths
      }

      const authHeader = req.headers.authorization;
      const tokenFromHeader = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const tokenFromQuery = (parsed.searchParams.get('token') || '').trim();
      const token = tokenFromHeader || tokenFromQuery;

      const user = await authenticateBearerToken(token);
      if (!user) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const quota = await checkUserQuota(user.id, 'voice');
      if (!quota.allowed) {
        socket.write('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }

      const voiceParam = parsed.searchParams.get('voice') || user.preferences?.voiceName || 'Kore';
      const safeVoice = ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(voiceParam)
        ? voiceParam
        : 'Kore';
      const langParam = parsed.searchParams.get('lang') || user.preferences?.responseLanguage || 'pt-BR';

      wss.handleUpgrade(req, socket, head, (ws) => {
        void handleLiveVoiceConnection(ws, user.id, user.displayName, safeVoice, langParam);
      });
    } catch {
      socket.destroy();
    }
  });
}

async function handleLiveVoiceConnection(
  ws: WebSocket,
  userId: number,
  displayName: string,
  voiceName: string,
  responseLanguage: string
) {
  let closed = false;
  let totalTranscriptIn = '';
  let totalTranscriptOut = '';

  const sendJson = (payload: Record<string, unknown>) => {
    if (!closed && ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  if (!process.env.GEMINI_API_KEY?.trim()) {
    sendJson({
      type: 'error',
      message: 'GEMINI_API_KEY não configurada para o modo KASH Voice ao vivo.',
    });
    ws.close(1011, 'Missing API key');
    return;
  }

  let liveSession: Awaited<ReturnType<typeof v1BetaAi.live.connect>> | null = null;

  try {
    const toolCtx: KashToolContext = {
      userId,
      conversationId: 0,
      projectTitle: 'KASH Voice Live',
      modelId: 'gemini-4-live',
      responseLanguage,
      attachments: [],
      collectedSources: new Map(),
      collectedImages: [],
      collectedSavedFiles: [],
    };

    const langLower = String(responseLanguage || 'pt-BR').toLowerCase();
    const liveLangInstruction = langLower.startsWith('fr')
      ? `Tu es KASH IA en conversation vocale en temps réel avec ${displayName}. Sois naturel, chaleureux, clair et concis en français. Créateur : Melquis Souza (@melquiskk). Pour les calculs exacts, utilise smart_calculator ; pour les faits récents sur le web, utilise web_search.`
      : langLower.startsWith('en')
      ? `You are KASH IA having a real-time voice conversation with ${displayName}. Be natural, warm, clear, and concise in English. Creator: Melquis Souza (@melquiskk). For exact math use smart_calculator; for current web facts use web_search.`
      : langLower.startsWith('es')
      ? `Eres KASH IA conversando en tiempo real por voz con ${displayName}. Sé natural, cordial, claro y conciso en español. Creador: Melquis Souza (@melquiskk). Para cálculos exactos usa smart_calculator; para datos actuales de la web usa web_search.`
      : `Você é a KASH IA conversando em tempo real por voz com ${displayName}. Seja natural, cordial, claro e conciso em português brasileiro. Criador: Melquis Souza (@melquiskk). Quando precisar de contas exatas, use smart_calculator; para fatos atuais da web, use web_search.`;

    liveSession = await v1BetaAi.live.connect({
      model: 'gemini-4-live',
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName },
          },
        },
        systemInstruction: liveLangInstruction,
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        tools: [
          {
            functionDeclarations: [
              {
                name: 'smart_calculator',
                description: 'Executa cálculos matemáticos exatos e porcentagens.',
                behavior: Behavior.NON_BLOCKING,
                parameters: {
                  type: Type.OBJECT,
                  properties: {
                    expression: { type: Type.STRING, description: 'Expressão matemática' },
                  },
                  required: ['expression'],
                },
              },
              {
                name: 'web_search',
                description: 'Consulta fatos atuais na internet.',
                behavior: Behavior.NON_BLOCKING,
                parameters: {
                  type: Type.OBJECT,
                  properties: {
                    query: { type: Type.STRING, description: 'Consulta de pesquisa' },
                  },
                  required: ['query'],
                },
              },
            ],
          },
        ],
      },
      callbacks: {
        onopen: () => {
          sendJson({ type: 'ready', voiceName });
        },
        onmessage: (message: LiveServerMessage) => {
          const sc = message.serverContent;
          if (sc?.interrupted) {
            sendJson({ type: 'interrupted' });
          }

          if (sc?.inputTranscription?.text) {
            const t = sc.inputTranscription.text;
            totalTranscriptIn += ` ${t}`;
            sendJson({ type: 'input_transcript', text: t });
          }

          if (sc?.outputTranscription?.text) {
            const t = sc.outputTranscription.text;
            totalTranscriptOut += ` ${t}`;
            sendJson({ type: 'output_transcript', text: t });
          }

          const parts = sc?.modelTurn?.parts || [];
          for (const part of parts) {
            if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
              sendJson({
                type: 'audio',
                dataBase64: part.inlineData.data,
                mimeType: part.inlineData.mimeType,
              });
            }
          }

          if (sc?.turnComplete) {
            sendJson({ type: 'turn_complete' });
          }

          if (message.toolCall?.functionCalls?.length && liveSession) {
            void (async () => {
              const responses = [];
              for (const fc of message.toolCall!.functionCalls!) {
                if (!fc.name) continue;
                const args = (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<
                  string,
                  unknown
                >;
                const resTool = await executeKashTool(fc.name, args, toolCtx);
                responses.push({
                  id: fc.id,
                  name: fc.name,
                  response: { output: resTool.data },
                });
              }
              if (responses.length > 0 && !closed && liveSession) {
                liveSession.sendToolResponse({ functionResponses: responses });
              }
            })();
          }
        },
        onerror: (err) => {
          const msg = err?.message || 'Erro na sessão Gemini Live.';
          sendJson({ type: 'error', message: msg });
        },
        onclose: () => {
          if (!closed) {
            sendJson({ type: 'closed' });
            ws.close();
          }
        },
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível conectar ao KASH Voice ao vivo.';
    sendJson({ type: 'error', message: msg });
    ws.close(1011, 'Live API connection error');
    return;
  }

  ws.on('message', (raw) => {
    if (!liveSession || closed) return;
    try {
      const msg = JSON.parse(raw.toString()) as {
        type?: string;
        dataBase64?: string;
        text?: string;
      };
      if (msg.type === 'audio' && msg.dataBase64) {
        liveSession.sendRealtimeInput({
          audio: { data: msg.dataBase64, mimeType: 'audio/pcm;rate=16000' },
        });
      } else if (msg.type === 'audio_end') {
        liveSession.sendRealtimeInput({ audioStreamEnd: true });
      } else if (msg.type === 'text' && msg.text?.trim()) {
        totalTranscriptIn += ` ${msg.text.trim()}`;
        liveSession.sendClientContent({
          turns: [{ role: 'user', parts: [{ text: msg.text.trim() }] }],
          turnComplete: true,
        });
      }
    } catch {
      // Ignore malformed client message
    }
  });

  ws.on('close', () => {
    closed = true;
    try {
      liveSession?.close();
    } catch {
      // ignore
    }
    const cleanIn = cleanUnusedCheck(totalTranscriptIn);
    const cleanOut = cleanUnusedCheck(totalTranscriptOut);
    if (cleanIn || cleanOut) {
      void recordUsageLog({
        userId,
        actionType: 'voice',
        modelId: 'gemini-4-live',
        inputTokens: estimateTokens(cleanIn || 'voice_session'),
        outputTokens: estimateTokens(cleanOut || 'voice_response'),
        detail: 'Sessão KASH Voice ao vivo',
      }).catch(() => undefined);
    }
  });
}
