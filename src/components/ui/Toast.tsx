'use client';

import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useBookingStore } from '@/store/useBookingStore';

export function Toast() {
  const toast = useBookingStore((s) => s.toast);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);
  const dismissToast = useBookingStore((s) => s.dismissToast);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => {
      dismissToast();
    }, 2800);
    return () => window.clearTimeout(timer);
  }, [toast, dismissToast]);

  const duration = reducedMotion ? 0.01 : 0.18;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            role="status"
            initial={reducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reducedMotion ? { opacity: 0 } : { opacity: 0, y: -8 }}
            transition={{ duration }}
            className="glass glass-compact glass-pill pointer-events-auto px-4 py-2 text-xs font-medium text-[var(--text)]"
          >
            {toast.message}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
