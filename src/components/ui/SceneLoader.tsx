'use client';

import { AnimatePresence, motion } from 'motion/react';
import { MOVIE } from '@/config/showtimes.config';
import { useBookingStore } from '@/store/useBookingStore';

export function SceneLoader() {
  const appState = useBookingStore((s) => s.appState);
  const sceneReady = useBookingStore((s) => s.sceneReady);
  const webglOk = useBookingStore((s) => s.webglOk);
  const reducedMotion = useBookingStore((s) => s.reducedMotion);

  const visible = webglOk && !sceneReady && appState !== 'LEADER';

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="scene-loader"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reducedMotion ? 0.01 : 0.35 }}
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[var(--bg-deep)] px-6"
          aria-label="Loading 3D auditorium"
        >
          <div className="mb-3 text-xs font-semibold tracking-[0.22em] text-[var(--accent)] uppercase">
            {MOVIE.format}
          </div>
          <div className="mb-5 text-sm font-medium text-[var(--text)]">
            Preparing Auditorium…
          </div>
          <div className="h-1 w-56 overflow-hidden rounded-full bg-white/10">
            <motion.div
              className="h-full w-1/2 rounded-full bg-[var(--accent)]"
              initial={{ x: '-100%' }}
              animate={{ x: '200%' }}
              transition={{
                repeat: Infinity,
                duration: 1.1,
                ease: 'easeInOut',
              }}
            />
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
