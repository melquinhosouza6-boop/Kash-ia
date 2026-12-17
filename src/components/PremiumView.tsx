import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  CreditCard,
  Crown,
  ExternalLink,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api.ts';
import type {
  PaymentHistoryItem,
  PlanDefinition,
  PlanId,
  StripeConfigStatus,
  SubscriptionInfo,
  UsageStats,
} from '../types/kash.ts';

interface PremiumViewProps {
  onPlanUpdated: (plan: PlanDefinition, stats: UsageStats) => void;
}

type PremiumTab = 'plans' | 'subscription';

function formatNumber(n: number): string {
  return new Intl.NumberFormat('pt-BR').format(Math.round(n));
}

function formatCurrency(cents: number, currency = 'brl'): string {
  try {
    return new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: currency.toUpperCase(),
    }).format((cents || 0) / 100);
  } catch {
    return `R$ ${((cents || 0) / 100).toFixed(2).replace('.', ',')}`;
  }
}

function formatDatePt(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function translateSubStatus(status: string, cancelAtPeriodEnd: boolean, plan: string): string {
  if (plan === 'free') return 'Plano Gratuito';
  if (cancelAtPeriodEnd && (status === 'active' || status === 'trialing')) {
    return 'Cancelamento agendado';
  }
  switch (status) {
    case 'active':
      return 'Ativa';
    case 'trialing':
      return 'Período de teste';
    case 'past_due':
      return 'Pagamento pendente';
    case 'unpaid':
      return 'Pagamento recusado';
    case 'canceled':
      return 'Cancelada';
    case 'expired':
      return 'Expirada';
    default:
      return status || 'Ativa';
  }
}

function MeterBar({
  label,
  current,
  limit,
  unit = '',
}: {
  label: string;
  current: number;
  limit: number;
  unit?: string;
}) {
  const pct = limit > 0 ? Math.min(100, Math.round((current / limit) * 100)) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className="text-slate-200 font-medium tabular-nums">
          {formatNumber(current)}
          {unit} / {formatNumber(limit)}
          {unit} ({pct}%)
        </span>
      </div>
      <div className="h-2 rounded-full bg-white/[0.07] overflow-hidden">
        <div
          className={`h-full transition-all duration-300 ${
            pct >= 90 ? 'bg-amber-500' : 'bg-blue-500'
          }`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export const PremiumView: React.FC<PremiumViewProps> = ({ onPlanUpdated }) => {
  const [activeTab, setActiveTab] = useState<PremiumTab>('plans');
  const [billingInterval, setBillingInterval] = useState<'monthly' | 'annual'>('monthly');

  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [currentPlan, setCurrentPlan] = useState<PlanDefinition | null>(null);
  const [subscription, setSubscription] = useState<SubscriptionInfo | null>(null);
  const [payments, setPayments] = useState<PaymentHistoryItem[]>([]);
  const [stats, setStats] = useState<UsageStats | null>(null);
  const [stripeStatus, setStripeStatus] = useState<StripeConfigStatus | null>(null);

  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState<string | null>(null);
  const [confirmCancelStep, setConfirmCancelStep] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [externalRedirectUrl, setExternalRedirectUrl] = useState<string | null>(null);

  const [checkoutBanner, setCheckoutBanner] = useState<{
    state: 'processing' | 'confirmed' | 'pending_webhook' | 'canceled';
    message: string;
  } | null>(null);

  const onPlanUpdatedRef = React.useRef(onPlanUpdated);
  onPlanUpdatedRef.current = onPlanUpdated;

  const loadPlans = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{
        plans: PlanDefinition[];
        currentPlan: PlanDefinition;
        subscription: SubscriptionInfo;
        payments: PaymentHistoryItem[];
        stats: UsageStats;
        stripeStatus: StripeConfigStatus;
      }>('/api/plans');
      setPlans(res.plans || []);
      setCurrentPlan(res.currentPlan);
      setSubscription(res.subscription);
      setPayments(res.payments || []);
      setStats(res.stats);
      setStripeStatus(res.stripeStatus);
      if (res.currentPlan && res.stats) {
        onPlanUpdatedRef.current(res.currentPlan, res.stats);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar planos e assinatura.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPlans();
  }, [loadPlans]);

  // Handle Stripe Checkout return (?checkout=success&session_id=... or ?checkout=canceled)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const checkoutParam = params.get('checkout');
    const sessionId = params.get('session_id');
    if (!checkoutParam) return;

    const cleanUrl = () => {
      const next = new URL(window.location.href);
      next.searchParams.delete('checkout');
      next.searchParams.delete('session_id');
      next.searchParams.delete('view');
      window.history.replaceState({}, '', `${next.pathname}${next.search}`);
    };

    if (checkoutParam === 'canceled') {
      setCheckoutBanner({
        state: 'canceled',
        message: 'Checkout cancelado. Nenhuma cobrança foi realizada e seu plano permanece inalterado.',
      });
      cleanUrl();
      return;
    }

    if (checkoutParam === 'success') {
      let cancelled = false;
      setCheckoutBanner({
        state: 'processing',
        message: 'Pagamento recebido! Aguardando confirmação criptográfica do webhook Stripe para ativar seu plano...',
      });

      const pollStatus = async () => {
        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (cancelled) return;
          try {
            const res = await apiFetch<{
              webhookConfirmed: boolean;
              paymentStatus: string | null;
              currentPlan: PlanDefinition;
              subscription: SubscriptionInfo;
              payments: PaymentHistoryItem[];
              stats: UsageStats;
            }>(
              `/api/billing/checkout-status${
                sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''
              }`
            );

            if (cancelled) return;
            setCurrentPlan(res.currentPlan);
            setSubscription(res.subscription);
            setPayments(res.payments || []);
            setStats(res.stats);
            if (res.currentPlan && res.stats) {
              onPlanUpdatedRef.current(res.currentPlan, res.stats);
            }

            if (res.webhookConfirmed) {
              setCheckoutBanner({
                state: 'confirmed',
                message: `Assinatura KASH ${res.currentPlan.name} confirmada via Stripe! Todos os recursos e limites foram liberados.`,
              });
              cleanUrl();
              void loadPlans();
              return;
            }
          } catch {
            // Continue polling briefly
          }
          await new Promise((r) => setTimeout(r, 1500));
        }

        if (!cancelled) {
          setCheckoutBanner({
            state: 'pending_webhook',
            message:
              'Seu retorno do checkout foi registrado. A ativação ocorre automaticamente assim que o evento webhook da Stripe for processado.',
          });
          cleanUrl();
        }
      };

      void pollStatus();
      return () => {
        cancelled = true;
      };
    }
  }, [loadPlans]);

  const navigateExternalCheckout = (url: string) => {
    setExternalRedirectUrl(url);
    try {
      if (window.top && window.top !== window.self) {
        window.top.location.href = url;
        return;
      }
    } catch {
      // Cross-origin iframe fallback below
    }
    window.location.assign(url);
  };

  const handleSubscribeOrChangePlan = async (targetPlan: PlanId) => {
    if (targetPlan === 'free' || actionBusy) return;
    setError(null);
    setNotice(null);
    setExternalRedirectUrl(null);
    setActionBusy(`plan_${targetPlan}`);

    try {
      const hasActivePaidSub =
        Boolean(subscription?.hasStripeSubscription) &&
        subscription?.effectivePlan !== 'free' &&
        (subscription?.status === 'active' || subscription?.status === 'trialing');

      if (hasActivePaidSub) {
        const res = await apiFetch<{
          requiresCheckout?: boolean;
          url?: string;
          currentPlan?: PlanDefinition;
          subscription?: SubscriptionInfo;
          payments?: PaymentHistoryItem[];
          stats?: UsageStats;
        }>('/api/billing/change-plan', {
          method: 'POST',
          body: JSON.stringify({ plan: targetPlan, billingInterval }),
        });

        if (res.requiresCheckout && res.url) {
          navigateExternalCheckout(res.url);
          return;
        }
        if (res.currentPlan && res.stats) {
          setCurrentPlan(res.currentPlan);
          setSubscription(res.subscription || null);
          setPayments(res.payments || []);
          setStats(res.stats);
          onPlanUpdated(res.currentPlan, res.stats);
          setNotice(
            `Assinatura atualizada na Stripe para KASH ${res.currentPlan.name} (${
              billingInterval === 'annual' ? 'Anual' : 'Mensal'
            }).`
          );
        }
        return;
      }

      const res = await apiFetch<{ url: string; sessionId: string }>('/api/billing/checkout', {
        method: 'POST',
        body: JSON.stringify({
          plan: targetPlan,
          billingInterval,
        }),
      });
      navigateExternalCheckout(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível iniciar o pagamento Stripe.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleOpenPortal = async () => {
    if (actionBusy) return;
    setActionBusy('portal');
    setError(null);
    setExternalRedirectUrl(null);
    try {
      const res = await apiFetch<{ url: string }>('/api/billing/portal', {
        method: 'POST',
      });
      navigateExternalCheckout(res.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível abrir o Portal Stripe.');
    } finally {
      setActionBusy(null);
    }
  };

  const handleToggleCancel = async (cancel: boolean) => {
    if (actionBusy) return;
    setActionBusy('cancel_toggle');
    setError(null);
    setNotice(null);
    try {
      const endpoint = cancel ? '/api/billing/cancel' : '/api/billing/reactivate';
      const res = await apiFetch<{
        currentPlan: PlanDefinition;
        subscription: SubscriptionInfo;
        payments: PaymentHistoryItem[];
        stats: UsageStats;
      }>(endpoint, { method: 'POST' });
      setCurrentPlan(res.currentPlan);
      setSubscription(res.subscription);
      setPayments(res.payments || []);
      setStats(res.stats);
      setConfirmCancelStep(false);
      onPlanUpdated(res.currentPlan, res.stats);
      setNotice(
        cancel
          ? 'Cancelamento agendado para o fim do período atual. Seu plano permanece ativo até a data de vencimento.'
          : 'Renovação automática reativada com sucesso na Stripe.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao atualizar status da assinatura.');
    } finally {
      setActionBusy(null);
    }
  };

  const storageMb = stats ? Math.round((stats.storageBytes / (1024 * 1024)) * 10) / 10 : 0;

  return (
    <div className="flex-1 overflow-y-auto kash-scroll px-4 sm:px-8 py-6">
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header & Tab Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-white flex items-center gap-2.5">
              <Crown className="w-6 h-6 text-blue-400 shrink-0" />
              <span>KASH Premium & Assinaturas</span>
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Pagamentos recorrentes processados com segurança via Stripe Checkout, Customer Portal e Webhooks em tempo real.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-2xl kash-glass-panel border-0 p-1 gap-1">
              <button
                type="button"
                onClick={() => setActiveTab('plans')}
                data-active={activeTab === 'plans' ? 'true' : undefined}
                className={`kash-ios-glass-pill-subtle min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  activeTab === 'plans'
                    ? 'text-white'
                    : 'text-slate-300 hover:text-white bg-transparent'
                }`}
              >
                Planos & Uso
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('subscription')}
                data-active={activeTab === 'subscription' ? 'true' : undefined}
                className={`kash-ios-glass-pill-subtle min-h-[38px] px-3.5 rounded-xl text-xs font-semibold cursor-pointer ${
                  activeTab === 'subscription'
                    ? 'text-white'
                    : 'text-slate-300 hover:text-white bg-transparent'
                }`}
              >
                Minha Assinatura
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                void loadPlans();
              }}
              className="kash-ios-glass-pill-subtle min-h-[40px] px-3.5 rounded-xl text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Atualizar</span>
            </button>
          </div>
        </div>

        {/* Checkout Flow Status Banner */}
        {checkoutBanner && (
          <div
            className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              checkoutBanner.state === 'confirmed'
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-100'
                : checkoutBanner.state === 'canceled'
                ? 'border-slate-500/40 bg-white/[0.04] text-slate-200'
                : 'border-blue-500/40 bg-blue-500/10 text-blue-100'
            }`}
          >
            <div className="flex items-start gap-3">
              {checkoutBanner.state === 'processing' && (
                <Loader2 className="w-5 h-5 animate-spin text-blue-400 shrink-0 mt-0.5" />
              )}
              {checkoutBanner.state === 'confirmed' && (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              )}
              {checkoutBanner.state === 'pending_webhook' && (
                <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              )}
              {checkoutBanner.state === 'canceled' && (
                <XCircle className="w-5 h-5 text-slate-400 shrink-0 mt-0.5" />
              )}
              <div className="text-sm leading-relaxed">{checkoutBanner.message}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {checkoutBanner.state === 'pending_webhook' && (
                <button
                  type="button"
                  onClick={() => void loadPlans()}
                  className="min-h-[38px] px-3 rounded-xl bg-white text-[#06070a] text-xs font-semibold cursor-pointer"
                >
                  Verificar novamente
                </button>
              )}
              <button
                type="button"
                onClick={() => setCheckoutBanner(null)}
                className="min-h-[38px] px-3 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs text-slate-200 cursor-pointer"
              >
                Fechar
              </button>
            </div>
          </div>
        )}

        {/* Past Due Warning */}
        {subscription && (subscription.status === 'past_due' || subscription.status === 'unpaid') && (
          <div className="rounded-2xl border border-amber-500/45 bg-amber-500/10 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 text-sm text-amber-100">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Cobrança pendente na sua assinatura</p>
                <p className="text-xs text-amber-200/80 mt-0.5">
                  Os recursos pagos ficam temporariamente suspensos até a regularização do cartão no Portal Stripe.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleOpenPortal()}
              disabled={actionBusy === 'portal'}
              className="min-h-[40px] px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#06070a] text-xs font-bold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <CreditCard className="w-3.5 h-3.5" />
              <span>Regularizar pagamento</span>
            </button>
          </div>
        )}

        {/* Fallback Direct Stripe URL Notice (for restrictive iframe environments) */}
        {externalRedirectUrl && (
          <div className="rounded-2xl border border-blue-500/40 bg-blue-500/10 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-blue-100">
            <span>Se o redirecionamento automático para a Stripe não iniciar, toque no botão ao lado:</span>
            <a
              href={externalRedirectUrl}
              target="_top"
              rel="noopener noreferrer"
              className="min-h-[40px] px-4 rounded-xl bg-white text-[#06070a] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
            >
              <span>Continuar para Stripe</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        )}

        {error && (
          <div className="rounded-2xl border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-200">
            {error}
          </div>
        )}
        {notice && (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200">
            {notice}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 1: PLANS & USAGE                                         */}
        {/* ============================================================ */}
        {activeTab === 'plans' && (
          <div className="space-y-6">
            {/* Billing Interval Toggle */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-3xl kash-glass-panel border-0 px-4 py-3.5">
              <div className="text-xs text-slate-300 leading-relaxed">
                Escolha o ciclo de cobrança para comparar os planos <strong className="text-white">PRO</strong> e <strong className="text-white">ULTRA</strong>: planos mais altos e o ciclo <strong className="text-violet-300">Anual</strong> ampliam seu <strong className="text-white">privilégio sobre os usos</strong>.
              </div>
              <div className="inline-flex items-center rounded-xl bg-white/[0.05] p-1 w-fit shrink-0 gap-1">
                <button
                  type="button"
                  onClick={() => setBillingInterval('monthly')}
                  data-active={billingInterval === 'monthly' ? 'true' : undefined}
                  className={`kash-ios-glass-pill-subtle min-h-[36px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    billingInterval === 'monthly'
                      ? 'text-white'
                      : 'text-slate-400 hover:text-white bg-transparent'
                  }`}
                >
                  Mensal
                </button>
                <button
                  type="button"
                  onClick={() => setBillingInterval('annual')}
                  data-active={billingInterval === 'annual' ? 'true' : undefined}
                  className={`kash-ios-glass-pill-subtle min-h-[36px] px-3.5 rounded-lg text-xs font-semibold cursor-pointer ${
                    billingInterval === 'annual'
                      ? 'text-white'
                      : 'text-slate-400 hover:text-white bg-transparent'
                  }`}
                >
                  Anual (+ Privilégio)
                </button>
              </div>
            </div>

            {!stripeStatus?.stripeSecretConfigured && !loading && (
              <div className="rounded-2xl kash-glass-panel border-0 px-4 py-3 text-xs text-slate-300">
                Pagamentos via Stripe temporariamente indisponíveis no momento.
              </div>
            )}

            {/* Plan Cards */}
            {(() => {
              const hasOtherConfiguredAnnual = plans.some(
                (p) => p.id !== 'free' && p.stripeAnnualConfigured && p.annualPriceCents !== 4990
              );
              const visiblePlans =
                billingInterval === 'annual'
                  ? plans.filter((p) => {
                      if (p.id === 'free') return true;
                      if (p.annualPriceCents === 4990) return false;
                      if (hasOtherConfiguredAnnual && !p.stripeAnnualConfigured) return false;
                      return true;
                    })
                  : plans;

              return (
                <div
                  className={
                    visiblePlans.length <= 2
                      ? 'grid grid-cols-1 md:grid-cols-2 max-w-4xl mx-auto gap-4'
                      : 'grid grid-cols-1 md:grid-cols-3 gap-4'
                  }
                >
                  {visiblePlans.map((plan) => {
                const isUltra = plan.id === 'ultra';
                const isPro = plan.id === 'pro';
                const isFree = plan.id === 'free';

                const activeView =
                  billingInterval === 'annual' && plan.annualVariant && !isFree
                    ? { ...plan, ...plan.annualVariant }
                    : plan;

                const isCurrentPlan = currentPlan?.id === plan.id;
                const activeIntervalMatches =
                  isFree ||
                  (isCurrentPlan && subscription?.billingInterval === billingInterval);

                const priceCents =
                  billingInterval === 'annual' ? plan.annualPriceCents : plan.monthlyPriceCents;
                const priceConfigured =
                  isFree ||
                  (billingInterval === 'annual'
                    ? plan.stripeAnnualConfigured
                    : plan.stripeMonthlyConfigured);

                const annualDiscountPct =
                  !isFree &&
                  plan.monthlyPriceCents > 0 &&
                  plan.annualPriceCents > 0 &&
                  plan.annualPriceCents < plan.monthlyPriceCents * 12
                    ? Math.round((1 - plan.annualPriceCents / (plan.monthlyPriceCents * 12)) * 100)
                    : 0;

                return (
                  <div
                    key={plan.id}
                    className={`rounded-3xl kash-glass-panel border-0 p-5 sm:p-6 flex flex-col justify-between gap-5 transition-colors ${
                      isUltra
                        ? 'bg-gradient-to-b from-violet-500/[0.12] to-transparent'
                        : isPro
                        ? 'bg-gradient-to-b from-blue-500/[0.10] to-transparent'
                        : ''
                    }`}
                  >
                    <div className="space-y-4">
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <h2 className="font-display text-xl font-bold text-white flex items-center gap-2">
                            {isUltra && <Sparkles className="w-4 h-4 text-violet-400" />}
                            {isPro && <Crown className="w-4 h-4 text-blue-400" />}
                            <span>{plan.name}</span>
                          </h2>
                          {isCurrentPlan && (
                            <span className="text-xs font-semibold text-emerald-400">
                              Plano ativo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-slate-400 mt-1">{plan.audience}</p>
                        {activeView.privilegeLabel && (
                          <p
                            className={`text-[11px] font-semibold mt-1.5 ${
                              isUltra
                                ? 'text-violet-300'
                                : isPro
                                ? 'text-blue-300'
                                : 'text-slate-300'
                            }`}
                          >
                            {activeView.privilegeLabel}
                          </p>
                        )}
                      </div>

                      <div className="pt-1">
                        {isFree ? (
                          <p className="font-display text-2xl font-bold text-white">Gratuito</p>
                        ) : priceCents > 0 ? (
                          <div>
                            <div className="flex items-baseline gap-1.5">
                              <span className="font-display text-2xl font-bold text-white tabular-nums">
                                {formatCurrency(priceCents, plan.currency)}
                              </span>
                              <span className="text-xs text-slate-400">
                                / {billingInterval === 'annual' ? 'ano' : 'mês'}
                              </span>
                            </div>
                            {billingInterval === 'annual' && annualDiscountPct > 0 && (
                              <p className="text-[11px] text-emerald-400 mt-0.5 tabular-nums">
                                Economia de {annualDiscountPct}% comparado ao mensal ({formatCurrency(Math.round(priceCents / 12), plan.currency)}/mês)
                              </p>
                            )}
                          </div>
                        ) : (
                          <div>
                            <p className="text-sm font-semibold text-slate-200">
                              {priceConfigured
                                ? 'Preço sincronizado no Checkout Stripe'
                                : 'Preço configurável no Stripe Dashboard'}
                            </p>
                            <p className="text-[11px] text-slate-400 mt-0.5">
                              {priceConfigured
                                ? `Ciclo ${billingInterval === 'annual' ? 'anual' : 'mensal'} pronto para checkout`
                                : `Aguardando Price ID ${billingInterval === 'annual' ? 'anual' : 'mensal'}`}
                            </p>
                          </div>
                        )}
                      </div>

                      <ul className="space-y-2.5 text-xs text-slate-300">
                        {activeView.features.map((feat, idx) => (
                          <li key={idx} className="flex items-start gap-2">
                            <Check
                              className={`w-3.5 h-3.5 shrink-0 mt-0.5 ${
                                isUltra ? 'text-violet-400' : isPro ? 'text-blue-400' : 'text-emerald-400'
                              }`}
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {isFree ? (
                      <div className="w-full min-h-[42px] px-4 rounded-xl bg-white/[0.06] text-slate-300 text-xs font-semibold flex items-center justify-center">
                        {isCurrentPlan ? 'Plano Gratuito Ativo' : 'Base gratuita inclusa'}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          activeIntervalMatches ||
                          Boolean(actionBusy) ||
                          !stripeStatus?.stripeSecretConfigured ||
                          !priceConfigured
                        }
                        onClick={() => void handleSubscribeOrChangePlan(plan.id)}
                        className={`w-full min-h-[44px] px-4 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                          activeIntervalMatches
                            ? 'bg-white/[0.08] text-slate-300'
                            : isUltra
                            ? 'bg-gradient-to-r from-violet-600 to-blue-600 hover:from-violet-500 hover:to-blue-500 text-white shadow-lg shadow-violet-950/40'
                            : 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-950/40'
                        }`}
                      >
                        {actionBusy === `plan_${plan.id}` && (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        )}
                        <span>
                          {activeIntervalMatches
                            ? `Plano ${plan.name} ativo`
                            : !stripeStatus?.stripeSecretConfigured || !priceConfigured
                            ? `Configure Stripe (${billingInterval === 'annual' ? 'Anual' : 'Mensal'})`
                            : subscription?.effectivePlan !== 'free' && subscription?.hasStripeSubscription
                            ? `Mudar para ${plan.name} (${billingInterval === 'annual' ? 'Anual' : 'Mensal'})`
                            : `Assinar ${plan.name} (${billingInterval === 'annual' ? 'Anual' : 'Mensal'})`}
                        </span>
                        {!activeIntervalMatches &&
                          stripeStatus?.stripeSecretConfigured &&
                          priceConfigured && <ArrowUpRight className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                );
              })}
                </div>
              );
            })()}

            {/* Current Usage Summary */}
            {currentPlan && stats && (
              <div className="rounded-3xl kash-glass-panel border-0 p-5 sm:p-6 space-y-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-400">Consumo do plano atual</p>
                    <p className="font-display text-xl font-bold text-white mt-0.5 flex items-center gap-2">
                      <Crown className="w-5 h-5 text-amber-400" />
                      <span>KASH {currentPlan.name}</span>
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-6 text-right">
                    <div>
                      <p className="text-[11px] text-slate-400">Ações no mês</p>
                      <p className="text-base font-bold text-white tabular-nums">
                        {formatNumber(stats.monthlyActions)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-400">Custo de IA est. (mês)</p>
                      <p className="text-base font-bold text-emerald-300 tabular-nums">
                        US$ {stats.monthlyCostUsd.toFixed(4)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4">
                  <MeterBar
                    label="Mensagens hoje"
                    current={stats.dailyMessages}
                    limit={currentPlan.dailyMessages}
                  />
                  <MeterBar
                    label="Imagens geradas hoje"
                    current={stats.dailyImages}
                    limit={currentPlan.dailyImages}
                  />
                  <MeterBar
                    label="KASH Edits & Vídeos hoje"
                    current={stats.dailyVideos ?? 0}
                    limit={currentPlan.dailyVideos ?? 30}
                  />
                  {currentPlan.id === 'free' && (
                    <MeterBar
                      label="Claude Haiku hoje"
                      current={stats.dailyClaudeUses ?? 0}
                      limit={stats.freeClaudeDailyLimit ?? 15}
                    />
                  )}
                  <MeterBar
                    label="Tokens no mês"
                    current={stats.monthlyTokens}
                    limit={currentPlan.monthlyTokens}
                  />
                  <MeterBar
                    label="Armazenamento KASH Cloud"
                    current={storageMb}
                    limit={currentPlan.storageLimitMb}
                    unit=" MB"
                  />
                  <MeterBar
                    label="Agentes configurados"
                    current={stats.agentsCount}
                    limit={currentPlan.maxAgents}
                  />
                  <MeterBar
                    label="Automações configuradas"
                    current={stats.automationsCount}
                    limit={currentPlan.maxAutomations}
                  />
                </div>
              </div>
            )}

            {/* Plan Comparison Table */}
            {plans.length >= 2 && (() => {
              const hasOtherConfiguredAnnual = plans.some(
                (p) => p.id !== 'free' && p.stripeAnnualConfigured && p.annualPriceCents !== 4990
              );
              const tablePlans =
                billingInterval === 'annual'
                  ? plans.filter((p) => {
                      if (p.id === 'free') return true;
                      if (p.annualPriceCents === 4990) return false;
                      if (hasOtherConfiguredAnnual && !p.stripeAnnualConfigured) return false;
                      return true;
                    })
                  : plans;

              const displayPlans = tablePlans.map((p) =>
                billingInterval === 'annual' && p.annualVariant && p.id !== 'free'
                  ? { ...p, ...p.annualVariant }
                  : p
              );
              return (
                <div className="rounded-3xl kash-glass-panel border-0 overflow-hidden">
                  <div className="px-5 py-4 border-b border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">
                      Comparativo completo dos planos ({billingInterval === 'annual' ? 'Ciclo Anual' : 'Ciclo Mensal'})
                    </h3>
                    <span className="text-[11px] text-slate-400">
                      Quanto maior o plano e o ciclo, maior o privilégio sobre os usos
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-white/[0.06] text-slate-400">
                          <th className="py-3 px-4 font-medium">Capacidade / Privilégio</th>
                          {displayPlans.map((p) => (
                            <th
                              key={p.id}
                              className={`py-3 px-4 font-semibold ${
                                p.id === 'ultra'
                                  ? 'text-violet-300'
                                  : p.id === 'pro'
                                  ? 'text-blue-300'
                                  : 'text-slate-200'
                              }`}
                            >
                              {p.id === 'free'
                                ? 'FREE'
                                : `${p.name} (${billingInterval === 'annual' ? 'Anual' : 'Mensal'})`}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05] text-slate-200">
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Mensagens por dia</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {formatNumber(p.dailyMessages)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Imagens por dia</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {p.dailyImages > 0 ? formatNumber(p.dailyImages) : 'Não incluso'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Vídeos por dia (MP4 grátis)</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {p.dailyVideos > 0 ? formatNumber(p.dailyVideos) : 'Não incluso'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Tokens mensais</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {formatNumber(p.monthlyTokens)}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Armazenamento KASH Cloud</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {formatNumber(p.storageLimitMb)} MB
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Pesquisa na Internet</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4">
                              {p.allowedFeatures.includes('web_search') ? 'Incluído' : '—'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Apps, Código & Exportação Android ZIP</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4">
                              {p.allowedFeatures.includes('app_builder') ? 'Incluído' : '—'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Documentos (PDF, DOCX, XLSX, PPTX)</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4">
                              {p.allowedFeatures.includes('document_generation') ? 'Incluído' : '—'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Modelos de IA disponíveis</td>
                          {displayPlans.map((p) => (
                            <td
                              key={p.id}
                              className={`py-2.5 px-4 ${
                                p.id === 'ultra'
                                  ? 'text-violet-200'
                                  : p.id === 'pro'
                                  ? 'text-blue-200'
                                  : 'text-slate-300'
                              }`}
                            >
                              {p.id === 'ultra'
                                ? 'Todos (GPT-4o, Claude Sonnet, Thinking)'
                                : p.id === 'pro'
                                ? '+ Thinking, GPT-4o Mini, Claude Haiku livre'
                                : 'Essenciais + Claude Haiku (15/dia)'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Agentes Inteligentes (KASH Agents)</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {p.allowedFeatures.includes('agents') ? `Até ${p.maxAgents}` : '—'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Automações & KASH Connect</td>
                          {displayPlans.map((p) => (
                            <td key={p.id} className="py-2.5 px-4 tabular-nums">
                              {p.allowedFeatures.includes('automations') ? `Até ${p.maxAutomations}` : '—'}
                            </td>
                          ))}
                        </tr>
                        <tr>
                          <td className="py-2.5 px-4 text-slate-300">Privilégio sobre os usos & Fila</td>
                          {displayPlans.map((p) => (
                            <td
                              key={p.id}
                              className={`py-2.5 px-4 ${
                                p.id === 'ultra'
                                  ? 'font-semibold text-violet-200'
                                  : p.id === 'pro'
                                  ? 'text-blue-200'
                                  : 'text-slate-300'
                              }`}
                            >
                              {p.id === 'ultra'
                                ? billingInterval === 'annual'
                                  ? 'Supremo absoluto + Fila VIP máxima'
                                  : 'Máximo + Fila VIP prioritária'
                                : p.id === 'pro'
                                ? billingInterval === 'annual'
                                  ? 'Elevado (+50% cota) + Fila prioritária'
                                  : 'Intermediário (memória ilimitada)'
                                : 'Padrão'}
                            </td>
                          ))}
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* ============================================================ */}
        {/* TAB 2: MY SUBSCRIPTION & BILLING HISTORY                     */}
        {/* ============================================================ */}
        {activeTab === 'subscription' && (
          <div className="space-y-6">
            <div className="rounded-3xl kash-glass-panel border-0 p-5 sm:p-6 space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-400">Detalhes da assinatura</p>
                  <h2 className="font-display text-2xl font-bold text-white mt-1 flex items-center gap-2">
                    <span>KASH {currentPlan?.name || 'FREE'}</span>
                    <span className="text-xs font-medium text-blue-300">
                      · {translateSubStatus(
                        subscription?.status || 'active',
                        Boolean(subscription?.cancelAtPeriodEnd),
                        subscription?.effectivePlan || 'free'
                      )}
                    </span>
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {subscription?.effectivePlan !== 'free' && subscription?.currentPeriodEnd
                      ? subscription.cancelAtPeriodEnd
                        ? `Acesso ativo até ${formatDatePt(subscription.currentPeriodEnd)} (sem renovação automática).`
                        : `Próxima renovação prevista em ${formatDatePt(subscription.currentPeriodEnd)} (${
                            subscription.billingInterval === 'annual' ? 'Anual' : 'Mensal'
                          }).`
                      : 'Todos os modelos de IA, geração de mídia 4K e ferramentas estão liberados na sua conta.'}
                  </p>
                </div>



                <div className="flex flex-wrap items-center gap-2.5">
                  {subscription?.hasStripeSubscription &&
                    subscription.effectivePlan !== 'free' &&
                    !subscription.cancelAtPeriodEnd && (
                      <>
                        {!confirmCancelStep ? (
                          <button
                            type="button"
                            onClick={() => setConfirmCancelStep(true)}
                            className="min-h-[42px] px-4 rounded-xl border border-red-400/35 bg-red-500/10 hover:bg-red-500/20 text-red-200 text-xs font-semibold cursor-pointer"
                          >
                            Cancelar renovação
                          </button>
                        ) : (
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={actionBusy === 'cancel_toggle'}
                              onClick={() => void handleToggleCancel(true)}
                              className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold cursor-pointer"
                            >
                              Confirmar cancelamento
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmCancelStep(false)}
                              className="min-h-[42px] px-3 rounded-xl bg-white/[0.08] text-slate-200 text-xs cursor-pointer"
                            >
                              Voltar
                            </button>
                          </div>
                        )}
                      </>
                    )}

                  {subscription?.hasStripeSubscription && subscription.cancelAtPeriodEnd && (
                    <button
                      type="button"
                      disabled={actionBusy === 'cancel_toggle'}
                      onClick={() => void handleToggleCancel(false)}
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Reativar assinatura
                    </button>
                  )}

                  {subscription?.effectivePlan === 'free' && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('plans')}
                      className="min-h-[42px] px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                    >
                      Ver planos PRO e ULTRA
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Payment History Table */}
            <div className="rounded-3xl kash-glass-panel border-0 overflow-hidden">
              <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Histórico de pagamentos e faturas</h3>
                <span className="text-xs text-slate-400 tabular-nums">
                  {payments.length} registro(s)
                </span>
              </div>
              {payments.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Nenhuma fatura registrada ainda nesta conta.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-slate-400">
                        <th className="py-3 px-4 font-medium">Data</th>
                        <th className="py-3 px-4 font-medium">Fatura Stripe</th>
                        <th className="py-3 px-4 font-medium">Status</th>
                        <th className="py-3 px-4 font-medium text-right">Valor</th>
                        <th className="py-3 px-4 font-medium text-right">Comprovante</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] text-slate-200">
                      {payments.map((p) => (
                        <tr key={p.id} className="hover:bg-white/[0.02]">
                          <td className="py-3 px-4 tabular-nums text-slate-300 whitespace-nowrap">
                            {formatDatePt(p.paidAt || p.createdAt)}
                          </td>
                          <td className="py-3 px-4 font-mono text-[11px] text-slate-400">
                            {p.stripeInvoiceId}
                          </td>
                          <td className="py-3 px-4">
                            <span
                              className={`font-semibold ${
                                p.status === 'paid' ? 'text-emerald-400' : 'text-red-400'
                              }`}
                            >
                              {p.status === 'paid' ? 'Pago' : 'Falhou'}
                            </span>
                            {p.failureReason && (
                              <p className="text-[11px] text-red-300/80 mt-0.5">{p.failureReason}</p>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-semibold tabular-nums">
                            {formatCurrency(p.amount, p.currency)}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {p.invoiceUrl ? (
                              <a
                                href={p.invoiceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-blue-400 hover:text-blue-300 font-medium"
                              >
                                <span>Fatura</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            ) : (
                              <span className="text-slate-500">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Recent Usage Logs */}
            {stats && stats.recentLogs.length > 0 && (
              <div className="rounded-3xl kash-glass-panel border-0 overflow-hidden">
                <div className="px-5 py-4 border-b border-white/[0.06] flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-white">Registro recente de consumo de IA</h3>
                  <span className="text-xs text-slate-400 tabular-nums">
                    Últimas {stats.recentLogs.length} operações
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-white/[0.06] text-slate-400">
                        <th className="py-3 px-4 font-medium">Data</th>
                        <th className="py-3 px-4 font-medium">Ação</th>
                        <th className="py-3 px-4 font-medium">Modelo</th>
                        <th className="py-3 px-4 font-medium">Detalhe</th>
                        <th className="py-3 px-4 font-medium text-right">Tokens</th>
                        <th className="py-3 px-4 font-medium text-right">Custo est.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05] text-slate-200">
                      {stats.recentLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-white/[0.02]">
                          <td className="py-2.5 px-4 tabular-nums text-slate-400 whitespace-nowrap">
                            {new Date(log.createdAt).toLocaleString('pt-BR')}
                          </td>
                          <td className="py-2.5 px-4 capitalize">{log.actionType}</td>
                          <td className="py-2.5 px-4 font-mono text-[11px] text-slate-300">
                            {log.modelId}
                          </td>
                          <td className="py-2.5 px-4 text-slate-400 max-w-xs truncate">
                            {log.detail || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums">
                            {formatNumber(log.inputTokens + log.outputTokens)}
                          </td>
                          <td className="py-2.5 px-4 text-right tabular-nums text-emerald-300">
                            US$ {Number(log.estimatedCostUsd || 0).toFixed(5)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

      </div>
    </div>
  );
};
