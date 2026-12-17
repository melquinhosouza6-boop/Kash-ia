import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Download, RefreshCw, Wifi, WifiOff, X } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus.ts';
import { useNativeOTA } from '../hooks/useNativeOTA.ts';
import { triggerHaptic } from '../lib/haptics.ts';

declare global {
  interface Window {
    __kashApplySwUpdate?: (reloadPage?: boolean) => Promise<void>;
  }
}

export const PWAUpdateToast: React.FC = () => {
  const isOnline = useOnlineStatus();
  const prevOnlineRef = useRef(isOnline);
  const ota = useNativeOTA(false);

  const [updateReady, setUpdateReady] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [offlineReadyMsg, setOfflineReadyMsg] = useState(false);
  const [reconnectedMsg, setReconnectedMsg] = useState(false);

  useEffect(() => {
    const onSwUpdate = () => setUpdateReady(true);
    const onOfflineReady = () => {
      setOfflineReadyMsg(true);
      window.setTimeout(() => setOfflineReadyMsg(false), 3200);
    };

    window.addEventListener('kash:sw-update', onSwUpdate);
    window.addEventListener('kash:sw-offline-ready', onOfflineReady);
    return () => {
      window.removeEventListener('kash:sw-update', onSwUpdate);
      window.removeEventListener('kash:sw-offline-ready', onOfflineReady);
    };
  }, []);

  useEffect(() => {
    if (ota.status === 'ready') {
      setUpdateReady(true);
    }
  }, [ota.status]);

  useEffect(() => {
    if (!prevOnlineRef.current && isOnline) {
      setReconnectedMsg(true);
      const t = window.setTimeout(() => setReconnectedMsg(false), 2600);
      prevOnlineRef.current = isOnline;
      return () => window.clearTimeout(t);
    }
    prevOnlineRef.current = isOnline;
  }, [isOnline]);

  const handleApplyUpdate = async () => {
    triggerHaptic(10);
    setUpdating(true);
    try {
      await ota.applyUpdate();
    } catch {
      window.location.reload();
    }
  };

  return (
    <div className="pointer-events-none fixed top-[calc(env(safe-area-inset-top)+66px)] inset-x-0 z-40 flex flex-col items-center gap-2 px-3">
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            key="kash-offline-toast"
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="pointer-events-auto kash-glass-panel rounded-full px-3.5 py-1.5 border border-amber-400/35 text-xs text-amber-100 flex items-center gap-2 shadow-xl"
          >
            <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
            <span>Sem conexão · Modo offline ativo</span>
          </motion.div>
        )}

        {isOnline && reconnectedMsg && (
          <motion.div
            key="kash-reconnected-toast"
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="pointer-events-auto kash-glass-panel rounded-full px-3.5 py-1.5 border border-emerald-400/35 text-xs text-emerald-100 flex items-center gap-2 shadow-xl"
          >
            <Wifi className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
            <span>Conexão restaurada</span>
          </motion.div>
        )}

        {ota.status === 'downloading' && !updateReady && (
          <motion.div
            key="kash-ota-downloading"
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="pointer-events-auto kash-glass-panel rounded-full px-3.5 py-1.5 border border-blue-400/30 text-xs text-slate-100 flex items-center gap-2 shadow-xl"
          >
            <Download className="w-3.5 h-3.5 text-blue-300 animate-pulse shrink-0" />
            <span>
              Sincronizando atualização
              {ota.progress ? ` (${ota.progress.done}/${ota.progress.total})` : '...'}
            </span>
          </motion.div>
        )}

        {offlineReadyMsg && !updateReady && ota.status !== 'downloading' && (
          <motion.div
            key="kash-offline-ready"
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="pointer-events-auto kash-glass-panel rounded-full px-3.5 py-1.5 border border-blue-400/30 text-xs text-slate-100 flex items-center gap-2 shadow-xl"
          >
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-300 shrink-0" />
            <span>App pronto para uso rápido</span>
          </motion.div>
        )}

        {updateReady && (
          <motion.div
            key="kash-sw-update"
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="pointer-events-auto kash-glass-panel rounded-2xl px-3.5 py-2 border border-blue-400/35 text-xs text-slate-100 flex items-center gap-2.5 shadow-2xl max-w-sm"
          >
            <RefreshCw className={`w-4 h-4 text-blue-300 shrink-0 ${updating ? 'animate-spin' : ''}`} />
            <span className="flex-1 min-w-0 font-medium">
              {ota.latestManifest?.version
                ? `KASH IA v${ota.latestManifest.version} pronta`
                : 'Nova versão da KASH IA pronta'}
            </span>
            <button
              type="button"
              onClick={() => void handleApplyUpdate()}
              disabled={updating}
              className="min-h-[32px] px-3 rounded-xl bg-white text-[#06070a] hover:bg-slate-200 font-semibold text-xs shrink-0 cursor-pointer transition-colors"
            >
              {updating ? 'Atualizando...' : 'Atualizar'}
            </button>
            <button
              type="button"
              onClick={() => setUpdateReady(false)}
              aria-label="Dispensar atualização"
              className="p-1 rounded-full text-slate-400 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
