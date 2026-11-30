'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence, useDragControls, type PanInfo } from 'framer-motion';
import { X } from 'lucide-react';
import { useLockBodyScroll } from '@/hooks/useLockBodyScroll';

interface InspectorDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  footer?: React.ReactNode;
  placement?: 'drawer' | 'center';
  children: React.ReactNode;
}

export function InspectorDrawer({
  open,
  onClose,
  title,
  subtitle,
  footer,
  placement = 'drawer',
  children,
}: InspectorDrawerProps) {
  useLockBodyScroll(open);
  const [isMobile, setIsMobile] = useState(true);
  const [mounted, setMounted] = useState(false);
  const dragControls = useDragControls();

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const handleDragEnd = (_: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    if (info.offset.y > 85 || info.velocity.y > 420) onClose();
  };

  const isCenter = placement === 'center';

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 z-50 flex ${
            isCenter
              ? 'items-center justify-center p-4'
              : 'justify-end items-end sm:items-stretch'
          }`}
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/65 backdrop-blur-md"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={title}
            drag={!isCenter && isMobile ? 'y' : false}
            dragControls={dragControls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.05, bottom: 0.5 }}
            onDragEnd={!isCenter && isMobile ? handleDragEnd : undefined}
            initial={
              isCenter
                ? { opacity: 0, scale: 0.94, y: 12 }
                : isMobile
                  ? { y: '100%' }
                  : { x: '100%' }
            }
            animate={
              isCenter
                ? { opacity: 1, scale: 1, y: 0 }
                : isMobile
                  ? { y: 0 }
                  : { x: 0 }
            }
            exit={
              isCenter
                ? { opacity: 0, scale: 0.95, y: 8 }
                : isMobile
                  ? { y: '100%' }
                  : { x: '100%' }
            }
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className={
              isCenter
                ? 'relative z-10 w-full max-w-[440px] max-h-[82dvh] flex flex-col rounded-[28px] border border-[var(--hairline)] bg-[var(--card)]/95 backdrop-blur-2xl shadow-[0_24px_64px_-16px_rgba(0,0,0,0.45)] overflow-hidden'
                : 'relative z-10 w-full sm:max-w-[440px] max-h-[88dvh] sm:max-h-none sm:h-full flex flex-col rounded-t-[30px] sm:rounded-none sm:rounded-l-[30px] border-t sm:border-t-0 sm:border-l border-[var(--hairline)] bg-[var(--card)]/95 backdrop-blur-2xl shadow-[0_-20px_50px_-15px_rgba(0,0,0,0.45)] overflow-hidden pb-[env(safe-area-inset-bottom)]'
            }
          >
            {/* Drag handle & header bound to dragControls so inner scroll never fights swipe-to-dismiss */}
            <div
              onPointerDown={(e) => {
                if (!isCenter && isMobile) dragControls.start(e);
              }}
              className="touch-none shrink-0"
            >
              {!isCenter && (
                <div className="sm:hidden flex justify-center pt-3 pb-1">
                  <div className="h-1 w-10 rounded-full bg-foreground/20" />
                </div>
              )}

              <div className="px-5 py-4 border-b border-[var(--hairline)] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold tracking-tight text-foreground truncate">{title}</h3>
                  {subtitle && <p className="text-xs text-muted-foreground truncate">{subtitle}</p>}
                </div>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={onClose}
                  aria-label="Close"
                  className="h-9 w-9 rounded-full border border-[var(--hairline)] flex items-center justify-center text-muted-foreground active:scale-90 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4 overscroll-contain">
              {children}
            </div>

            {footer && (
              <div className="px-5 py-4 border-t border-[var(--hairline)] shrink-0">
                {footer}
              </div>
            )}
          </motion.aside>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}
