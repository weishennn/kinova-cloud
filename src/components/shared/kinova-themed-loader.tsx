'use client';

import React from 'react';
import { motion } from 'framer-motion';
import { Sparkles, Snowflake, Flame, MoonStar, Compass, Hexagon } from 'lucide-react';
import { useExperienceTheme } from '@/hooks/useExperienceTheme';

interface KinovaThemedLoaderProps {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  fullscreen?: boolean;
  className?: string;
}

export function KinovaThemedLoader({
  label,
  size = 'md',
  fullscreen = false,
  className = '',
}: KinovaThemedLoaderProps) {
  const { themeId, meta } = useExperienceTheme();
  const displayLabel = label || meta.loaderLabel;

  const boxSize =
    size === 'sm' ? 'h-10 w-10' : size === 'lg' ? 'h-16 w-16' : 'h-13 w-13';
  const iconSize =
    size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-6 w-6' : 'h-5 w-5';

  const renderCoreIcon = () => {
    if (themeId === 'web3') {
      return <Hexagon className={iconSize} style={{ color: 'var(--volt)' }} />;
    }
    if (themeId === 'futuristic') {
      return <Compass className={iconSize} style={{ color: 'var(--volt)' }} />;
    }
    if (themeId === 'festival') {
      if (meta.resolvedFestival === 'christmas') {
        return <Snowflake className={iconSize} style={{ color: 'var(--volt)' }} />;
      }
      if (meta.resolvedFestival === 'raya') {
        return <MoonStar className={iconSize} style={{ color: 'var(--volt)' }} />;
      }
      if (meta.resolvedFestival === 'cny' || meta.resolvedFestival === 'deepavali') {
        return <Flame className={iconSize} style={{ color: 'var(--volt)' }} />;
      }
    }
    return <Sparkles className={iconSize} style={{ color: 'var(--volt)' }} />;
  };

  const spinner = (
    <div className={`flex flex-col items-center justify-center gap-3.5 ${className}`}>
      <div className={`relative ${boxSize} flex items-center justify-center`}>
        {/* Outer chromatic glow aura */}
        <div
          aria-hidden="true"
          className="absolute inset-0 rounded-full blur-md opacity-45 animate-pulse"
          style={{
            background: 'linear-gradient(135deg, var(--volt), var(--volt-2))',
          }}
        />
        {/* Rotating orbital conic ring */}
        <motion.div
          animate={{ rotate: 360 }}
          transition={{ repeat: Infinity, duration: themeId === 'futuristic' ? 1.4 : 2.1, ease: 'linear' }}
          className="absolute inset-0 rounded-full p-[2px]"
          style={{
            background:
              themeId === 'vault'
                ? 'conic-gradient(from 0deg, transparent 0deg, var(--volt) 90deg, transparent 180deg, var(--volt-2) 270deg, transparent 360deg)'
                : 'conic-gradient(from 0deg, transparent 0deg, var(--volt) 120deg, var(--volt-2) 220deg, transparent 320deg)',
          }}
        >
          <div className="h-full w-full rounded-full bg-[var(--background)]" />
        </motion.div>

        {/* Secondary counter-rotating reticle for Web3 / Futuristic */}
        {(themeId === 'web3' || themeId === 'futuristic') && (
          <motion.div
            animate={{ rotate: -360 }}
            transition={{ repeat: Infinity, duration: 3.2, ease: 'linear' }}
            className="absolute inset-[5px] rounded-full border border-dashed opacity-60"
            style={{ borderColor: 'var(--volt-2)' }}
          />
        )}

        {/* Inner mark */}
        <div className="relative z-10 flex items-center justify-center">
          {size === 'lg' && themeId === 'atelier' ? (
            <img src="/kinova-mark.png" alt="Kinova" className="h-8 w-8 object-contain" />
          ) : (
            renderCoreIcon()
          )}
        </div>
      </div>

      {displayLabel && (
        <div className="text-center space-y-0.5">
          <p className="text-xs font-medium text-muted-foreground tracking-wide">
            {displayLabel}
          </p>
          {themeId !== 'atelier' && (
            <span
              className="inline-block text-[10px] font-mono uppercase tracking-widest opacity-80"
              style={{ color: 'var(--volt)' }}
            >
              {meta.badgeText}
            </span>
          )}
        </div>
      )}
    </div>
  );

  if (fullscreen) {
    return (
      <div className="relative flex min-h-screen items-center justify-center bg-[var(--background)] text-[var(--foreground)] overflow-hidden">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute h-80 w-80 rounded-full blur-[120px] opacity-20"
          style={{ background: 'linear-gradient(135deg, var(--volt), var(--volt-2))' }}
        />
        <div className="relative z-10">{spinner}</div>
      </div>
    );
  }

  return spinner;
}
