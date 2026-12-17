import Stripe from 'stripe';
import { desc, eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  notifications,
  paymentHistory,
  stripeWebhookEvents,
  subscriptions,
  users,
} from '../db/schema.ts';
import type { DbUser } from '../middleware/auth.ts';
import {
  computeEffectivePlanFromSubscription,
  getAllPlanConfigs,
  getOrCreateUserSubscriptionRow,
  normalizePlanId,
  resolvePlanFromPriceId,
  resolveServerPriceId,
  type BillingInterval,
  type PlanDefinition,
  type PlanId,
} from './platformPlans.ts';

function getStripeSecretKey(): string {
  return (process.env.STRIPE_SECRET_KEY || '').trim();
}

function getStripeWebhookSecret(): string {
  return (process.env.STRIPE_WEBHOOK_SECRET || '').trim();
}

export function getStripeClient(): Stripe | null {
  const key = getStripeSecretKey();
  if (!key) return null;
  return new Stripe(key);
}

export function getStripeConfigStatus() {
  const secretKey = getStripeSecretKey();
  const webhookSecret = getStripeWebhookSecret();
  return {
    stripeSecretConfigured: Boolean(secretKey),
    stripeMode: secretKey.startsWith('sk_live_')
      ? ('live' as const)
      : secretKey.startsWith('sk_test_') || secretKey.startsWith('rk_test_')
      ? ('test' as const)
      : ('unconfigured' as const),
    webhookSecretConfigured: Boolean(webhookSecret),
  };
}

interface CachedStripePrice {
  unitAmount: number;
  currency: string;
  interval: 'monthly' | 'annual' | 'unknown';
  expiresAt: number;
}

const stripePriceCache = new Map<string, CachedStripePrice>();

export function clearStripePriceCache(): void {
  stripePriceCache.clear();
}

async function fetchStripePriceInfo(
  stripe: Stripe,
  priceId: string
): Promise<CachedStripePrice | null> {
  if (!priceId) return null;
  const cached = stripePriceCache.get(priceId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached;
  }
  try {
    const price = await stripe.prices.retrieve(priceId);
    const interval =
      price.recurring?.interval === 'year'
        ? 'annual'
        : price.recurring?.interval === 'month'
        ? 'monthly'
        : 'unknown';
    const info: CachedStripePrice = {
      unitAmount: typeof price.unit_amount === 'number' ? price.unit_amount : 0,
      currency: (price.currency || 'brl').toLowerCase(),
      interval,
      expiresAt: Date.now() + 5 * 60 * 1000,
    };
    stripePriceCache.set(priceId, info);
    return info;
  } catch (err) {
    console.warn(`Não foi possível consultar o Price ID ${priceId} na Stripe:`, err);
    return null;
  }
}

export async function getPlansWithLiveStripePricing(): Promise<PlanDefinition[]> {
  const rawPlans = await getAllPlanConfigs({ includeRawPriceIds: true });
  const stripe = getStripeClient();

  const enriched = await Promise.all(
    rawPlans.map(async (plan) => {
      const base =
        plan.id === 'free' || !stripe
          ? plan
          : await (async () => {
              const [mInfo, aInfo] = await Promise.all([
                plan.stripePriceIdMonthly ? fetchStripePriceInfo(stripe, plan.stripePriceIdMonthly) : null,
                plan.stripePriceIdAnnual ? fetchStripePriceInfo(stripe, plan.stripePriceIdAnnual) : null,
              ]);
              const isRemovedAnnualPrice =
                (aInfo && aInfo.unitAmount === 4990) ||
                (!aInfo && plan.annualPriceCents === 4990);
              return {
                ...plan,
                monthlyPriceCents: mInfo && mInfo.unitAmount > 0 ? mInfo.unitAmount : plan.monthlyPriceCents,
                annualPriceCents: isRemovedAnnualPrice
                  ? 0
                  : aInfo && aInfo.unitAmount > 0
                  ? aInfo.unitAmount
                  : plan.annualPriceCents,
                stripeAnnualConfigured: isRemovedAnnualPrice ? false : plan.stripeAnnualConfigured,
                currency: mInfo?.currency || aInfo?.currency || plan.currency,
              };
            })();

      return {
        ...base,
        stripePriceIdMonthly: '',
        stripePriceIdAnnual: '',
      };
    })
  );

  return enriched;
}

export async function getOrCreateStripeCustomer(
  dbUser: DbUser,
  stripeOverride?: Stripe
): Promise<string> {
  const stripe = stripeOverride || getStripeClient();
  if (!stripe) {
    throw new Error(
      'STRIPE_SECRET_KEY não configurada no servidor. Configure a chave de API da Stripe para processar assinaturas.'
    );
  }

  const sub = await getOrCreateUserSubscriptionRow(dbUser.id);
  if (sub.stripeCustomerId) {
    return sub.stripeCustomerId;
  }

  const customer = await stripe.customers.create({
    email: dbUser.email,
    name: dbUser.displayName || dbUser.email.split('@')[0],
    metadata: {
      userId: String(dbUser.id),
      uid: dbUser.uid,
    },
  });

  await db
    .update(subscriptions)
    .set({
      stripeCustomerId: customer.id,
      updatedAt: new Date(),
    })
    .where(eq(subscriptions.userId, dbUser.id));

  return customer.id;
}

export async function createStripeCheckoutSession(params: {
  dbUser: DbUser;
  plan: 'pro' | 'ultra';
  billingInterval: 'monthly' | 'annual';
  origin: string;
}): Promise<{ url: string; sessionId: string }> {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error(
      'Integração Stripe ainda não ativada: defina STRIPE_SECRET_KEY nas variáveis de ambiente do servidor.'
    );
  }

  const priceId = await resolveServerPriceId(params.plan, params.billingInterval);
  if (!priceId) {
    const intervalLabel = params.billingInterval === 'annual' ? 'Anual' : 'Mensal';
    throw new Error(
      `Plano ${params.plan.toUpperCase()} (${intervalLabel}) ainda não disponível para assinatura no servidor.`
    );
  }
  if (params.billingInterval === 'annual') {
    const annualInfo = await fetchStripePriceInfo(stripe, priceId);
    if (annualInfo?.unitAmount === 4990) {
      throw new Error('Esta opção anual foi removida. Selecione o outro plano anual disponível.');
    }
  }

  const customerId = await getOrCreateStripeCustomer(params.dbUser, stripe);
  const safeOrigin = params.origin.replace(/\/+$/, '');

  const session = await stripe.checkout.sessions.create({
    mode: 'subscription',
    customer: customerId,
    client_reference_id: String(params.dbUser.id),
    line_items: [
      {
        price: priceId,
        quantity: 1,
      },
    ],
    allow_promotion_codes: true,
    metadata: {
      userId: String(params.dbUser.id),
      plan: params.plan,
      billingInterval: params.billingInterval,
    },
    subscription_data: {
      metadata: {
        userId: String(params.dbUser.id),
        plan: params.plan,
        billingInterval: params.billingInterval,
      },
    },
    success_url: `${safeOrigin}/?view=premium&checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${safeOrigin}/?view=premium&checkout=canceled`,
  });

  if (!session.url) {
    throw new Error('Stripe não retornou uma URL válida para o Checkout.');
  }

  return {
    url: session.url,
    sessionId: session.id,
  };
}

export async function createStripePortalSession(params: {
  dbUser: DbUser;
  returnUrl: string;
}): Promise<{ url: string }> {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error('STRIPE_SECRET_KEY não configurada no servidor.');
  }
  const sub = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  if (!sub.stripeCustomerId) {
    throw new Error('Nenhuma conta de cobrança Stripe vinculada a este usuário ainda.');
  }

  const portal = await stripe.billingPortal.sessions.create({
    customer: sub.stripeCustomerId,
    return_url: params.returnUrl,
  });

  return { url: portal.url };
}

function readSubscriptionPeriods(sub: Stripe.Subscription): {
  periodStart: Date | null;
  periodEnd: Date | null;
} {
  const firstItem = sub.items?.data?.[0];
  const rawSub = sub as unknown as {
    current_period_start?: number;
    current_period_end?: number;
  };
  const startUnix = firstItem?.current_period_start ?? rawSub.current_period_start ?? null;
  const endUnix = firstItem?.current_period_end ?? rawSub.current_period_end ?? null;
  return {
    periodStart: typeof startUnix === 'number' ? new Date(startUnix * 1000) : null,
    periodEnd: typeof endUnix === 'number' ? new Date(endUnix * 1000) : null,
  };
}

async function resolveUserIdForStripeCustomerOrMetadata(params: {
  customerId?: string | null;
  metadataUserId?: string | number | null;
}): Promise<number | null> {
  if (params.metadataUserId) {
    const parsed = Number(params.metadataUserId);
    if (Number.isInteger(parsed) && parsed > 0) {
      const [u] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.id, parsed))
        .limit(1);
      if (u) return u.id;
    }
  }
  if (params.customerId) {
    const [sub] = await db
      .select({ userId: subscriptions.userId })
      .from(subscriptions)
      .where(eq(subscriptions.stripeCustomerId, params.customerId))
      .limit(1);
    if (sub) return sub.userId;
  }
  return null;
}

export async function syncSubscriptionFromStripeObject(
  stripeSub: Stripe.Subscription,
  fallbackUserId?: number
): Promise<void> {
  const customerId =
    typeof stripeSub.customer === 'string'
      ? stripeSub.customer
      : stripeSub.customer?.id || '';
  const userId =
    fallbackUserId ||
    (await resolveUserIdForStripeCustomerOrMetadata({
      customerId,
      metadataUserId: stripeSub.metadata?.userId,
    }));

  if (!userId) {
    console.warn(
      `Webhook Stripe: usuário não encontrado para assinatura ${stripeSub.id} (customer ${customerId}).`
    );
    return;
  }

  const firstItem = stripeSub.items?.data?.[0];
  const priceObj = firstItem?.price;
  const priceId = typeof priceObj === 'string' ? priceObj : priceObj?.id || '';

  const mappedFromPrice = priceId ? await resolvePlanFromPriceId(priceId) : null;
  const metaPlan = stripeSub.metadata?.plan ? normalizePlanId(stripeSub.metadata.plan) : null;
  const recurringInterval: BillingInterval =
    priceObj && typeof priceObj !== 'string'
      ? priceObj.recurring?.interval === 'year'
        ? 'annual'
        : priceObj.recurring?.interval === 'month'
        ? 'monthly'
        : 'none'
      : 'none';

  let plan: PlanId = mappedFromPrice?.plan || metaPlan || 'free';
  let billingInterval: BillingInterval =
    mappedFromPrice?.billingInterval ||
    (stripeSub.metadata?.billingInterval === 'annual' ||
    stripeSub.metadata?.billingInterval === 'monthly'
      ? (stripeSub.metadata.billingInterval as BillingInterval)
      : recurringInterval);

  if (stripeSub.status === 'canceled' || stripeSub.status === 'incomplete_expired') {
    plan = 'free';
    billingInterval = 'none';
  }

  const { periodStart, periodEnd } = readSubscriptionPeriods(stripeSub);

  const [existing] = await db
    .select()
    .from(subscriptions)
    .where(eq(subscriptions.userId, userId))
    .limit(1);

  await db
    .insert(subscriptions)
    .values({
      userId,
      stripeCustomerId: customerId,
      stripeSubscriptionId: stripeSub.status === 'canceled' ? null : stripeSub.id,
      stripePriceId: stripeSub.status === 'canceled' ? '' : priceId,
      plan,
      billingInterval,
      status: stripeSub.status,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: subscriptions.userId,
      set: {
        stripeCustomerId: customerId || existing?.stripeCustomerId || '',
        stripeSubscriptionId: stripeSub.status === 'canceled' ? null : stripeSub.id,
        stripePriceId: stripeSub.status === 'canceled' ? '' : priceId,
        plan,
        billingInterval,
        status: stripeSub.status,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
        updatedAt: new Date(),
      },
    });

  if (
    existing &&
    (existing.plan !== plan || existing.status !== stripeSub.status || existing.cancelAtPeriodEnd !== Boolean(stripeSub.cancel_at_period_end))
  ) {
    let title = `Assinatura atualizada: ${plan.toUpperCase()}`;
    let body = `Status atual da assinatura: ${stripeSub.status}.`;
    if (stripeSub.status === 'active' && stripeSub.cancel_at_period_end) {
      title = `Cancelamento agendado (${plan.toUpperCase()})`;
      body = periodEnd
        ? `Seu acesso ${plan.toUpperCase()} permanece ativo até ${periodEnd.toLocaleDateString('pt-BR')}.`
        : 'Sua assinatura não será renovada ao fim do ciclo atual.';
    } else if (stripeSub.status === 'active' && (plan === 'pro' || plan === 'ultra')) {
      title = `KASH ${plan.toUpperCase()} ativado`;
      body = `Seu plano ${plan.toUpperCase()} está ativo e todos os benefícios foram liberados.`;
    } else if (stripeSub.status === 'past_due' || stripeSub.status === 'unpaid') {
      title = 'Pagamento pendente na assinatura';
      body = 'Não foi possível confirmar a cobrança. Atualize seu método de pagamento para manter o acesso Premium.';
    } else if (stripeSub.status === 'canceled') {
      title = 'Assinatura encerrada';
      body = 'Sua conta retornou ao plano FREE.';
    }

    await db
      .insert(notifications)
      .values({
        userId,
        title,
        body,
        kind: 'billing',
        linkView: 'premium',
      })
      .catch(() => undefined);
  }
}

export async function changeStripeSubscriptionPlan(params: {
  dbUser: DbUser;
  targetPlan: 'pro' | 'ultra';
  billingInterval: 'monthly' | 'annual';
}): Promise<{
  requiresCheckout: boolean;
  subscription?: Awaited<ReturnType<typeof getOrCreateUserSubscriptionRow>>;
}> {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error('STRIPE_SECRET_KEY não configurada no servidor.');
  }

  const sub = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  const { isEntitlementActive } = computeEffectivePlanFromSubscription(sub);

  if (!sub.stripeSubscriptionId || !isEntitlementActive || sub.plan === 'free') {
    return { requiresCheckout: true };
  }

  const newPriceId = await resolveServerPriceId(params.targetPlan, params.billingInterval);
  if (!newPriceId) {
    throw new Error(
      `Price ID da Stripe não configurado para ${params.targetPlan.toUpperCase()} (${params.billingInterval}).`
    );
  }
  if (params.billingInterval === 'annual') {
    const annualInfo = await fetchStripePriceInfo(stripe, newPriceId);
    if (annualInfo?.unitAmount === 4990) {
      throw new Error('Esta opção anual foi removida. Selecione o outro plano anual disponível.');
    }
  }

  const stripeSub = await stripe.subscriptions.retrieve(sub.stripeSubscriptionId);
  const currentItemId = stripeSub.items?.data?.[0]?.id;
  if (!currentItemId) {
    return { requiresCheckout: true };
  }

  const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    items: [
      {
        id: currentItemId,
        price: newPriceId,
      },
    ],
    cancel_at_period_end: false,
    proration_behavior: 'create_prorations',
    metadata: {
      userId: String(params.dbUser.id),
      plan: params.targetPlan,
      billingInterval: params.billingInterval,
    },
  });

  await syncSubscriptionFromStripeObject(updated, params.dbUser.id);
  const refreshed = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  return { requiresCheckout: false, subscription: refreshed };
}

export async function setStripeSubscriptionCancelAtPeriodEnd(params: {
  dbUser: DbUser;
  cancelAtPeriodEnd: boolean;
}): Promise<Awaited<ReturnType<typeof getOrCreateUserSubscriptionRow>>> {
  const stripe = getStripeClient();
  if (!stripe) {
    throw new Error('STRIPE_SECRET_KEY não configurada no servidor.');
  }
  const sub = await getOrCreateUserSubscriptionRow(params.dbUser.id);
  if (!sub.stripeSubscriptionId) {
    throw new Error('Você não possui uma assinatura Stripe paga ativa para cancelar ou reativar.');
  }

  const updated = await stripe.subscriptions.update(sub.stripeSubscriptionId, {
    cancel_at_period_end: params.cancelAtPeriodEnd,
  });

  await syncSubscriptionFromStripeObject(updated, params.dbUser.id);
  return getOrCreateUserSubscriptionRow(params.dbUser.id);
}

export async function getUserBillingSummary(userId: number) {
  const sub = await getOrCreateUserSubscriptionRow(userId);
  const effective = computeEffectivePlanFromSubscription(sub);
  const payments = await db
    .select()
    .from(paymentHistory)
    .where(eq(paymentHistory.userId, userId))
    .orderBy(desc(paymentHistory.createdAt))
    .limit(30);

  return {
    subscription: {
      id: sub.id,
      plan: normalizePlanId(sub.plan),
      effectivePlan: effective.effectivePlan,
      billingInterval: sub.billingInterval,
      status: effective.isExpired && sub.plan !== 'free' ? 'expired' : sub.status,
      stripeCustomerLinked: Boolean(sub.stripeCustomerId),
      hasStripeSubscription: Boolean(sub.stripeSubscriptionId),
      currentPeriodStart: sub.currentPeriodStart,
      currentPeriodEnd: sub.currentPeriodEnd,
      cancelAtPeriodEnd: sub.cancelAtPeriodEnd,
      updatedAt: sub.updatedAt,
    },
    payments,
  };
}

export async function getCheckoutStatusForUser(params: {
  dbUser: DbUser;
  sessionId?: string;
}) {
  // Strictly read-only inspection of DB state (populated by webhook) + read-only Stripe session state.
  // NEVER grants or activates a subscription from the success return URL.
  const summary = await getUserBillingSummary(params.dbUser.id);
  const sub = summary.subscription;
  const webhookConfirmed =
    (sub.effectivePlan === 'pro' || sub.effectivePlan === 'ultra') &&
    (sub.status === 'active' || sub.status === 'trialing');

  let sessionStatus: string | null = null;
  let paymentStatus: string | null = null;
  let sessionMode: string | null = null;

  if (params.sessionId) {
    const stripe = getStripeClient();
    if (stripe) {
      try {
        const session = await stripe.checkout.sessions.retrieve(params.sessionId);
        const matchesUser =
          session.client_reference_id === String(params.dbUser.id) ||
          session.metadata?.userId === String(params.dbUser.id);
        if (matchesUser) {
          sessionStatus = session.status || null;
          paymentStatus = session.payment_status || null;
          sessionMode = session.mode || null;
        }
      } catch {
        // Ignore invalid or expired session IDs during status check
      }
    }
  }

  return {
    webhookConfirmed,
    sessionStatus,
    paymentStatus,
    sessionMode,
    ...summary,
  };
}

function readInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const raw = invoice as unknown as {
    subscription?: string | { id?: string } | null;
    parent?: {
      subscription_details?: {
        subscription?: string | { id?: string } | null;
      };
    };
  };
  const top = raw.subscription;
  if (typeof top === 'string') return top;
  if (top && typeof top === 'object' && top.id) return top.id;
  const nested = raw.parent?.subscription_details?.subscription;
  if (typeof nested === 'string') return nested;
  if (nested && typeof nested === 'object' && nested.id) return nested.id;
  return null;
}

function readInvoicePeriod(invoice: Stripe.Invoice): {
  periodStart: Date | null;
  periodEnd: Date | null;
} {
  const firstLine = invoice.lines?.data?.[0];
  if (firstLine?.period?.start || firstLine?.period?.end) {
    return {
      periodStart: firstLine.period.start ? new Date(firstLine.period.start * 1000) : null,
      periodEnd: firstLine.period.end ? new Date(firstLine.period.end * 1000) : null,
    };
  }
  return {
    periodStart: invoice.period_start ? new Date(invoice.period_start * 1000) : null,
    periodEnd: invoice.period_end ? new Date(invoice.period_end * 1000) : null,
  };
}

export async function handleStripeWebhookEvent(params: {
  rawBody: Buffer;
  signature: string;
  webhookSecretOverride?: string;
  stripeClientOverride?: Stripe;
}): Promise<{ received: boolean; duplicate?: boolean; eventType: string; eventId: string }> {
  const webhookSecret = params.webhookSecretOverride || getStripeWebhookSecret();
  const stripe = params.stripeClientOverride || getStripeClient();

  if (!webhookSecret) {
    throw new Error('STRIPE_WEBHOOK_SECRET não configurado no servidor.');
  }
  if (!stripe) {
    throw new Error('STRIPE_SECRET_KEY não configurada no servidor.');
  }

  const event = stripe.webhooks.constructEvent(params.rawBody, params.signature, webhookSecret);

  // Idempotency claim: insert event ID atomically
  const insertedLock = await db
    .insert(stripeWebhookEvents)
    .values({
      stripeEventId: event.id,
      eventType: event.type,
      payloadSummary: {
        livemode: event.livemode,
        created: event.created,
      },
    })
    .onConflictDoNothing({ target: stripeWebhookEvents.stripeEventId })
    .returning({ id: stripeWebhookEvents.id });

  if (insertedLock.length === 0) {
    return {
      received: true,
      duplicate: true,
      eventType: event.type,
      eventId: event.id,
    };
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object as Stripe.Checkout.Session;
        const customerId =
          typeof session.customer === 'string' ? session.customer : session.customer?.id || '';
        const subscriptionId =
          typeof session.subscription === 'string'
            ? session.subscription
            : session.subscription?.id || '';
        const userId = await resolveUserIdForStripeCustomerOrMetadata({
          customerId,
          metadataUserId: session.metadata?.userId || session.client_reference_id,
        });

        if (userId && customerId) {
          const existing = await getOrCreateUserSubscriptionRow(userId);
          await db
            .update(subscriptions)
            .set({
              stripeCustomerId: customerId,
              stripeSubscriptionId: subscriptionId || existing.stripeSubscriptionId,
              updatedAt: new Date(),
            })
            .where(eq(subscriptions.userId, userId));

          if (subscriptionId) {
            try {
              const stripeSub = await stripe.subscriptions.retrieve(subscriptionId);
              await syncSubscriptionFromStripeObject(stripeSub, userId);
            } catch {
              // If subscription retrieval isn't available yet (e.g. synthetic test payload),
              // customer.subscription.created/updated will sync full details.
              if (session.payment_status === 'paid' && session.metadata?.plan) {
                const plan = normalizePlanId(session.metadata.plan);
                const billingInterval: BillingInterval =
                  session.metadata.billingInterval === 'annual' ? 'annual' : 'monthly';
                await db
                  .update(subscriptions)
                  .set({
                    plan,
                    billingInterval,
                    status: 'active',
                    updatedAt: new Date(),
                  })
                  .where(eq(subscriptions.userId, userId));
              }
            }
          }
        }
        break;
      }

      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const stripeSub = event.data.object as Stripe.Subscription;
        await syncSubscriptionFromStripeObject(stripeSub);
        break;
      }

      case 'invoice.paid': {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id || '';
        const subscriptionId = readInvoiceSubscriptionId(invoice);
        const rawInv = invoice as unknown as {
          parent?: { subscription_details?: { metadata?: Record<string, string> } };
        };
        const userId = await resolveUserIdForStripeCustomerOrMetadata({
          customerId,
          metadataUserId:
            rawInv.parent?.subscription_details?.metadata?.userId ||
            invoice.lines?.data?.[0]?.metadata?.userId,
        });

        if (userId && invoice.id) {
          const paidAtUnix = invoice.status_transitions?.paid_at || Math.floor(Date.now() / 1000);
          await db
            .insert(paymentHistory)
            .values({
              userId,
              stripeInvoiceId: invoice.id,
              amount: invoice.amount_paid ?? invoice.amount_due ?? 0,
              currency: (invoice.currency || 'brl').toLowerCase(),
              status: 'paid',
              invoiceUrl: invoice.hosted_invoice_url || '',
              failureReason: '',
              paidAt: new Date(paidAtUnix * 1000),
            })
            .onConflictDoUpdate({
              target: paymentHistory.stripeInvoiceId,
              set: {
                amount: invoice.amount_paid ?? invoice.amount_due ?? 0,
                status: 'paid',
                invoiceUrl: invoice.hosted_invoice_url || '',
                failureReason: '',
                paidAt: new Date(paidAtUnix * 1000),
              },
            });

          const { periodStart, periodEnd } = readInvoicePeriod(invoice);
          const priceObj = (invoice.lines?.data?.[0] as unknown as {
            pricing?: { price_details?: { price?: string } };
            price?: { id?: string } | string;
          })?.pricing?.price_details?.price;
          const linePriceId =
            typeof priceObj === 'string'
              ? priceObj
              : typeof (invoice.lines?.data?.[0] as unknown as { price?: { id?: string } })?.price === 'object'
              ? (invoice.lines?.data?.[0] as unknown as { price?: { id?: string } })?.price?.id || ''
              : '';
          const mapped = linePriceId ? await resolvePlanFromPriceId(linePriceId) : null;

          const existingSub = await getOrCreateUserSubscriptionRow(userId);
          await db
            .update(subscriptions)
            .set({
              status: 'active',
              ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
              ...(linePriceId ? { stripePriceId: linePriceId } : {}),
              ...(mapped ? { plan: mapped.plan, billingInterval: mapped.billingInterval } : {}),
              ...(periodStart ? { currentPeriodStart: periodStart } : {}),
              ...(periodEnd ? { currentPeriodEnd: periodEnd } : {}),
              updatedAt: new Date(),
            })
            .where(eq(subscriptions.userId, existingSub.userId));
        }
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id || '';
        const rawInv = invoice as unknown as {
          parent?: { subscription_details?: { metadata?: Record<string, string> } };
        };
        const userId = await resolveUserIdForStripeCustomerOrMetadata({
          customerId,
          metadataUserId:
            rawInv.parent?.subscription_details?.metadata?.userId ||
            invoice.lines?.data?.[0]?.metadata?.userId,
        });

        if (userId && invoice.id) {
          const failureReason =
            invoice.last_finalization_error?.message ||
            'Pagamento recusado ou cartão expirado na renovação.';
          await db
            .insert(paymentHistory)
            .values({
              userId,
              stripeInvoiceId: invoice.id,
              amount: invoice.amount_due ?? 0,
              currency: (invoice.currency || 'brl').toLowerCase(),
              status: 'failed',
              invoiceUrl: invoice.hosted_invoice_url || '',
              failureReason: failureReason.slice(0, 300),
              paidAt: null,
            })
            .onConflictDoUpdate({
              target: paymentHistory.stripeInvoiceId,
              set: {
                status: 'failed',
                failureReason: failureReason.slice(0, 300),
                invoiceUrl: invoice.hosted_invoice_url || '',
              },
            });

          await db
            .update(subscriptions)
            .set({
              status: 'past_due',
              updatedAt: new Date(),
            })
            .where(eq(subscriptions.userId, userId));

          await db
            .insert(notifications)
            .values({
              userId,
              title: 'Falha no pagamento da assinatura',
              body: 'A cobrança da sua assinatura falhou. Atualize seu cartão no Portal do Cliente em KASH Premium.',
              kind: 'billing',
              linkView: 'premium',
            })
            .catch(() => undefined);
        }
        break;
      }

      default:
        break;
    }

    return {
      received: true,
      eventType: event.type,
      eventId: event.id,
    };
  } catch (err) {
    // Allow Stripe to retry on unexpected processing failure
    await db
      .delete(stripeWebhookEvents)
      .where(eq(stripeWebhookEvents.stripeEventId, event.id))
      .catch(() => undefined);
    throw err;
  }
}
