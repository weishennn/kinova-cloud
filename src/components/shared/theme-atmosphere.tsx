'use client';

import React from 'react';
import { useExperienceTheme } from '@/hooks/useExperienceTheme';

const PARTICLE_SLOTS = [
  { left: '8%', delay: '0s', duration: '11s', size: 8 },
  { left: '20%', delay: '-3s', duration: '13s', size: 11 },
  { left: '34%', delay: '-6s', duration: '12s', size: 9 },
  { left: '50%', delay: '-2s', duration: '14s', size: 10 },
  { left: '66%', delay: '-5s', duration: '11.5s', size: 12 },
  { left: '80%', delay: '-8s', duration: '13.5s', size: 9 },
  { left: '92%', delay: '-4s', duration: '12.5s', size: 10 },
];

export function ThemeAtmosphere() {
  const { themeId, meta } = useExperienceTheme();

  if (themeId === 'atelier') return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0"
    >
      {/* WEB3 CYBER VAULT: Sharp Isometric Cyber Grid + Laser Horizon */}
      {themeId === 'web3' && (
        <>
          <div
            className="absolute inset-0 opacity-[0.075] dark:opacity-[0.13]"
            style={{
              backgroundImage:
                'linear-gradient(to right, var(--volt) 1px, transparent 1px), linear-gradient(to bottom, var(--volt) 1px, transparent 1px)',
              backgroundSize: '36px 36px',
              maskImage: 'radial-gradient(ellipse 90% 75% at 50% 18%, black 35%, transparent 100%)',
              WebkitMaskImage: 'radial-gradient(ellipse 90% 75% at 50% 18%, black 35%, transparent 100%)',
            }}
          />
          <div
            className="absolute top-14 inset-x-0 h-[1.5px] opacity-35"
            style={{
              background:
                'linear-gradient(90deg, transparent 5%, var(--volt) 35%, var(--volt-2) 65%, transparent 95%)',
            }}
          />
        </>
      )}

      {/* FUTURISTIC ORBITAL HUD: Clean Cockpit Crosshair + Telemetry Grid */}
      {themeId === 'futuristic' && (
        <>
          <div
            className="absolute inset-0 opacity-[0.04] dark:opacity-[0.08]"
            style={{
              backgroundImage:
                'radial-gradient(circle, var(--volt) 1px, transparent 1px)',
              backgroundSize: '28px 28px',
            }}
          />
          <div
            className="hidden sm:block absolute top-10 right-8 h-56 w-56 rounded-full border border-dashed opacity-15"
            style={{ borderColor: 'var(--volt)' }}
          />
          <div
            className="hidden sm:block absolute top-16 right-14 h-44 w-44 rounded-full border opacity-15"
            style={{ borderColor: 'var(--volt-2)' }}
          />
        </>
      )}

      {/* PRIVATE BANK VAULT: Precision Satin Pinstripe Architectural Frame */}
      {themeId === 'vault' && (
        <div
          className="absolute inset-0 opacity-[0.04] dark:opacity-[0.07]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, var(--volt) 0px, var(--volt) 1px, transparent 1px, transparent 56px)',
            maskImage: 'linear-gradient(180deg, black 0%, transparent 72%)',
            WebkitMaskImage: 'linear-gradient(180deg, black 0%, transparent 72%)',
          }}
        />
      )}

      {/* FESTIVALS SUITE: Lightweight GPU-composited particles (no heavy shadows) */}
      {themeId === 'festival' && meta.particleType && (
        <div className="absolute inset-0 overflow-hidden">
          {PARTICLE_SLOTS.map((p, idx) => {
            if (meta.particleType === 'snow') {
              return (
                <span
                  key={`fest-${idx}`}
                  className="absolute -top-6 rounded-full animate-festival-fall will-change-transform"
                  style={{
                    left: p.left,
                    width: `${p.size}px`,
                    height: `${p.size}px`,
                    animationDelay: p.delay,
                    animationDuration: p.duration,
                    background: 'radial-gradient(circle, rgba(255,255,255,0.95) 0%, var(--volt) 75%, transparent 100%)',
                    opacity: 0.55,
                  }}
                />
              );
            }
            if (meta.particleType === 'lantern') {
              return (
                <span
                  key={`fest-${idx}`}
                  className="absolute -bottom-8 rounded-full animate-festival-rise will-change-transform"
                  style={{
                    left: p.left,
                    width: `${p.size + 4}px`,
                    height: `${Math.round((p.size + 4) * 1.25)}px`,
                    animationDelay: p.delay,
                    animationDuration: p.duration,
                    background: 'radial-gradient(circle at 45% 35%, #FDE047 0%, #FB7185 55%, #E11D48 100%)',
                    opacity: 0.42,
                  }}
                />
              );
            }
            return (
              <span
                key={`fest-${idx}`}
                className="absolute animate-festival-twinkle rounded-full will-change-transform"
                style={{
                  left: p.left,
                  top: `${12 + ((idx * 13) % 68)}%`,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animationDelay: p.delay,
                  background:
                    meta.particleType === 'crescent'
                      ? 'radial-gradient(circle, var(--volt-3) 0%, var(--volt) 75%, transparent 100%)'
                      : 'radial-gradient(circle, #FDE047 0%, #F59E0B 70%, transparent 100%)',
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
