import { and, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { integrations } from '../db/schema.ts';
import { decryptSecretJson } from './session.ts';
import { assertSafePublicUrl, logToolAudit } from './toolSecurity.ts';

export async function executeIntegrationRequest(params: {
  integrationId: number;
  userId: number;
  payload?: unknown;
  queryParams?: Record<string, string>;
}): Promise<{
  ok: boolean;
  status: number;
  statusText: string;
  bodyPreview: string;
  durationMs: number;
}> {
  const startedAt = Date.now();
  const [integration] = await db
    .select()
    .from(integrations)
    .where(and(eq(integrations.id, params.integrationId), eq(integrations.userId, params.userId)))
    .limit(1);

  if (!integration) {
    throw new Error('Integração não encontrada.');
  }
  if (!integration.active) {
    throw new Error(`A integração "${integration.name}" está desativada.`);
  }

  const parsedUrl = await assertSafePublicUrl(integration.endpointUrl);
  if (params.queryParams) {
    for (const [k, v] of Object.entries(params.queryParams)) {
      if (k && typeof v === 'string') parsedUrl.searchParams.set(k, v);
    }
  }

  const decryptedHeaders = decryptSecretJson(integration.headersEncrypted);
  const method = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(
    integration.httpMethod.toUpperCase()
  )
    ? integration.httpMethod.toUpperCase()
    : 'POST';

  const requestHeaders: Record<string, string> = {
    'User-Agent': 'KASH-IA-Connect/1.0',
    Accept: 'application/json, text/plain, */*',
    ...decryptedHeaders,
  };

  let bodyStr: string | undefined;
  if (method !== 'GET' && params.payload !== undefined) {
    requestHeaders['Content-Type'] = requestHeaders['Content-Type'] || 'application/json';
    bodyStr = typeof params.payload === 'string' ? params.payload : JSON.stringify(params.payload);
  }

  try {
    const response = await fetch(parsedUrl.toString(), {
      method,
      headers: requestHeaders,
      body: bodyStr,
      signal: AbortSignal.timeout(12_000),
    });

    const rawText = await response.text();
    const preview = rawText.slice(0, 8000);
    const statusLabel = `${response.status} ${response.statusText || ''}`.trim();

    await db
      .update(integrations)
      .set({
        lastStatus: response.ok ? `OK (${statusLabel})` : `Erro (${statusLabel})`,
        lastTestedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(integrations.id, integration.id));

    logToolAudit({
      userId: params.userId,
      modelId: 'kash-connect',
      toolName: 'call_integration',
      status: response.ok ? 'success' : 'error',
      durationMs: Date.now() - startedAt,
      detail: `${integration.name} -> ${statusLabel}`,
    });

    return {
      ok: response.ok,
      status: response.status,
      statusText: statusLabel,
      bodyPreview: preview,
      durationMs: Date.now() - startedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Falha na requisição externa.';
    await db
      .update(integrations)
      .set({
        lastStatus: `Falha: ${msg.slice(0, 60)}`,
        lastTestedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(integrations.id, integration.id));
    throw err;
  }
}
