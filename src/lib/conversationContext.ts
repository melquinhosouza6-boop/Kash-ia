import { ThinkingLevel } from '@google/genai';
import { and, asc, eq, gt, lt } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { conversations, messages } from '../db/schema.ts';
import { ai } from './gemini.ts';

export const RECENT_HISTORY_WINDOW = 18;
const SUMMARY_BATCH_MIN_MESSAGES = 6;
const MAX_SUMMARY_CHARS = 1800;

export interface ContextTurnMessage {
  role: string;
  content: string;
  attachments?: typeof messages.$inferSelect.attachments;
}

function compactMessageSnippet(content: string, maxLen: number): string {
  const clean = (content || '')
    .replace(/<<<FILE:([^:>]+):?[^>]*>>>[\s\S]*?<<<END_FILE>>>/g, '[Arquivo inline: $1]')
    .replace(/<<<SAVED_FILE:\d+:([^:]+):[^>]+>>>/g, '[Arquivo salvo: $1]')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, Math.max(80, maxLen - 3))}...`;
}

export function buildExtractiveFallbackSummary(
  previousSummary: string,
  olderMessages: Array<{ role: string; content: string; createdAt?: Date | string }>
): string {
  const lines: string[] = [];
  if (previousSummary.trim()) {
    lines.push(previousSummary.trim().slice(0, 800));
  }

  const sampled =
    olderMessages.length <= 12
      ? olderMessages
      : [
          ...olderMessages.slice(0, 4),
          ...olderMessages.slice(Math.floor(olderMessages.length / 2) - 2, Math.floor(olderMessages.length / 2) + 2),
          ...olderMessages.slice(-4),
        ];

  for (const m of sampled) {
    const label = m.role === 'assistant' ? 'IA' : 'Usuário';
    const snippet = compactMessageSnippet(m.content, 160);
    if (snippet) {
      lines.push(`- ${label}: ${snippet}`);
    }
  }

  return lines.join('\n').slice(0, MAX_SUMMARY_CHARS);
}

/**
 * Computes and persists an incremental rolling summary for older conversation turns
 * that fell outside the recent verbatim window, strictly isolated per conversationId & userId.
 */
export async function ensureConversationContextSummary(params: {
  conversationId: number;
  userId: number;
  currentSummary: string;
  summarizedUpToMessageId: number;
  oldestRecentMessageId?: number;
  signal?: AbortSignal;
}): Promise<string> {
  const {
    conversationId,
    userId,
    currentSummary,
    summarizedUpToMessageId,
    oldestRecentMessageId,
    signal,
  } = params;

  if (!oldestRecentMessageId || signal?.aborted) {
    return currentSummary;
  }

  const olderBatch = await db
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      and(
        eq(messages.conversationId, conversationId),
        eq(messages.userId, userId),
        gt(messages.id, summarizedUpToMessageId),
        lt(messages.id, oldestRecentMessageId)
      )
    )
    .orderBy(asc(messages.id))
    .limit(42);

  if (olderBatch.length < SUMMARY_BATCH_MIN_MESSAGES) {
    return currentSummary;
  }

  const maxSummarizedId = olderBatch[olderBatch.length - 1].id;
  const formattedTranscript = olderBatch
    .map((m) => {
      const who = m.role === 'assistant' ? 'Assistente' : 'Usuário';
      return `${who}: ${compactMessageSnippet(m.content, 360)}`;
    })
    .join('\n');

  let nextSummary = '';
  if (process.env.GEMINI_API_KEY?.trim() && !signal?.aborted) {
    const summaryCtrl = new AbortController();
    const timer = setTimeout(() => summaryCtrl.abort(), 2400);
    const onParentAbort = () => summaryCtrl.abort();
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const prompt = [
        'Atualize o resumo técnico-factual desta conversa em português brasileiro para preservar memória de longo prazo.',
        'Regras obrigatórias:',
        '- Preserve instruções explícitas do usuário, restrições, preferências de formato/linguagem, nomes próprios, metas, decisões já tomadas e nomes de arquivos/projetos.',
        '- Seja denso e objetivo (máximo 10 tópicos curtos em lista). Não invente nada.',
        currentSummary.trim() ? `\nResumo anterior acumulado:\n${currentSummary.trim()}` : '',
        `\nNovas mensagens antigas a incorporar:\n${formattedTranscript}`,
      ]
        .filter(Boolean)
        .join('\n');

      const resp = await ai.models.generateContent({
        model: 'gemini-3.5-flash-lite',
        contents: prompt,
        config: {
          abortSignal: summaryCtrl.signal,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          maxOutputTokens: 420,
        },
      });
      nextSummary = (resp.text || '').trim().slice(0, MAX_SUMMARY_CHARS);
    } catch {
      // Fallback cleanly to deterministic extractive summary below
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  if (!nextSummary) {
    nextSummary = buildExtractiveFallbackSummary(currentSummary, olderBatch);
  }

  if (nextSummary && maxSummarizedId > summarizedUpToMessageId) {
    void db
      .update(conversations)
      .set({
        contextSummary: nextSummary,
        summarizedUpToMessageId: maxSummarizedId,
      })
      .where(
        and(
          eq(conversations.id, conversationId),
          eq(conversations.userId, userId)
        )
      )
      .catch(() => undefined);
  }

  return nextSummary || currentSummary;
}

/**
 * Ensures long turns with giant code blocks or documents stay within safe token budgets
 * while preserving the most recent turns verbatim.
 */
export function compactHistoryForContext<T extends ContextTurnMessage>(
  history: T[],
  maxTotalChars = 48000
): T[] {
  if (history.length <= 2) return history;

  let totalChars = history.reduce((acc, m) => acc + (m.content?.length || 0), 0);
  if (totalChars <= maxTotalChars) return history;

  const compacted = history.map((msg, idx) => {
    const isVeryRecent = idx >= history.length - 4;
    if (isVeryRecent || (msg.content?.length || 0) <= 2200) {
      return msg;
    }
    const trimmed = compactMessageSnippet(msg.content, 1400);
    totalChars -= Math.max(0, (msg.content?.length || 0) - trimmed.length);
    return {
      ...msg,
      content: trimmed,
    };
  });

  if (totalChars <= maxTotalChars) return compacted;

  // Still over budget: trim older messages further while preserving the latest 2 turns
  const trimmedOlder = compacted.map((msg, idx) => {
    if (idx >= compacted.length - 2 || (msg.content?.length || 0) <= 650) {
      return msg;
    }
    return {
      ...msg,
      content: compactMessageSnippet(msg.content, 600),
    };
  });

  totalChars = trimmedOlder.reduce((acc, m) => acc + (m.content?.length || 0), 0);
  if (totalChars <= maxTotalChars) return trimmedOlder;

  // Drop oldest messages from the front until budget fits, keeping at least the last 2 turns
  const bounded = [...trimmedOlder];
  while (bounded.length > 2 && totalChars > maxTotalChars) {
    const removed = bounded.shift();
    if (removed) {
      totalChars -= removed.content?.length || 0;
    }
  }
  return bounded;
}
