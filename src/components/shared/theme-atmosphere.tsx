'use client';

import React from 'react';
import { useExperienceTheme } from '@/hooks/useExperienceTheme';

const PARTICLE_SLOTS = [
  { left: '6%', delay: '0s', duration: '11s', size: 10 },
  { left: '14%', delay: '-3s', duration: '14s', size: 14 },
  { left: '24%', delay: '-7s', duration: '12s', size: 9 },
  { left: '34%', delay: '-1.5s', duration: '15s', size: 12 },
  { left: '46%', delay: '-5.2s', duration: '10.5s', size: 11 },
  { left: '58%', delay: '-8.4s', duration: '13.5s', size: 13 },
  { left: '69%', delay: '-2.6s', duration: '11.5s', size: 10 },
  { left: '79%', delay: '-6.1s', duration: '14.5s', size: 14 },
  { left: '89%', delay: '-4.2s', duration: '12.5s', size: 9 },
  { left: '95%', delay: '-9s', duration: '13s', size: 11 },
];

export function ThemeAtmosphere() {
  const { themeId, meta } = useExperienceTheme();

  if (themeId === 'atelier') return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden z-0"
    >
      {/* WEB3 CYBER VAULT: Perspective Grid + Pulsing Nodes */}
      {themeId === 'web3' && (
        <>
          <div
            className="absolute inset-0 opacity-[0.06] dark:opacity-[0.11]"
            style={{
              backgroundImage:
                'linear-gradient(to right, var(--volt) 1px, transparent 1px), linear-gradient(to bottom, var(--volt) 1px, transparent 1px)',
              backgroundSize: '44px 44px',
              maskImage: 'radial-gradient(ellipse 85% 70% at 50% 25%, black 35%, transparent 100%)',
              WebkitMaskImage: 'radial-gradient(ellipse 85% 70% at 50% 25%, black 35%, transparent 100%)',
            }}
          />
          <div
            className="absolute top-16 left-[12%] h-2 w-2 rounded-full animate-ping opacity-45"
            style={{ backgroundColor: 'var(--volt)' }}
          />
          <div
            className="absolute top-40 right-[18%] h-2 w-2 rounded-full animate-ping opacity-35"
            style={{ backgroundColor: 'var(--volt-2)', animationDelay: '1.1s' }}
          />
        </>
      )}

      {/* FUTURISTIC ORBITAL HUD: Reticle Rings + Vertical Scanner Sweep */}
      {themeId === 'futuristic' && (
        <>
          <div
            className="absolute -top-36 -right-36 h-[460px] w-[460px] rounded-full border border-dashed opacity-[0.12] dark:opacity-[0.18] animate-[spin_48s_linear_infinite]"
            style={{ borderColor: 'var(--volt)' }}
          />
          <div
            className="absolute -top-24 -right-24 h-[340px] w-[340px] rounded-full border opacity-[0.09] dark:opacity-[0.14] animate-[spin_32s_linear_infinite_reverse]"
            style={{ borderColor: 'var(--volt-2)' }}
          />
          <div
            className="absolute inset-x-0 h-28 opacity-[0.08] dark:opacity-[0.14] animate-hud-scan"
            style={{
              background:
                'linear-gradient(180deg, transparent 0%, var(--volt) 50%, transparent 100%)',
            }}
          />
        </>
      )}

      {/* PRIVATE BANK VAULT: Precision Satin Pinstripe Architectural Frame */}
      {themeId === 'vault' && (
        <div
          className="absolute inset-0 opacity-[0.035] dark:opacity-[0.06]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, var(--volt) 0px, var(--volt) 1px, transparent 1px, transparent 64px)',
            maskImage: 'linear-gradient(180deg, black 0%, transparent 72%)',
            WebkitMaskImage: 'linear-gradient(180deg, black 0%, transparent 72%)',
          }}
        />
      )}

      {/* FESTIVALS SUITE: Season-matched Falling Snow / Floating Lanterns / Sparkles / Diyas */}
      {themeId === 'festival' && meta.particleType && (
        <div className="absolute inset-0 overflow-hidden">
          {PARTICLE_SLOTS.map((p, idx) => {
            if (meta.particleType === 'snow') {
              return (
                <span
                  key={`fest-${idx}`}
                  className="absolute -top-6 rounded-full animate-festival-fall"
                  style={{
                    left: p.left,
                    width: `${p.size}px`,
                    height: `${p.size}px`,
                    animationDelay: p.delay,
                    animationDuration: p.duration,
                    background: 'radial-gradient(circle, rgba(255,255,255,0.95) 0%, var(--volt) 75%, transparent 100%)',
                    boxShadow: '0 0 10px var(--volt)',
                    opacity: 0.45,
                  }}
                />
              );
            }
            if (meta.particleType === 'lantern') {
              return (
                <span
                  key={`fest-${idx}`}
                  className="absolute -bottom-8 rounded-full animate-festival-rise"
                  style={{
                    left: p.left,
                    width: `${p.size + 4}px`,
                    height: `${Math.round((p.size + 4) * 1.25)}px`,
                    animationDelay: p.delay,
                    animationDuration: p.duration,
                    background: 'radial-gradient(circle at 45% 35%, #FDE047 0%, #FB7185 55%, #E11D48 100%)',
                    boxShadow: '0 0 14px rgba(245, 158, 11, 0.55)',
                    opacity: 0.38,
                  }}
                />
              );
            }
            return (
              <span
                key={`fest-${idx}`}
                className="absolute animate-festival-twinkle rounded-full"
                style={{
                  left: p.left,
                  top: `${10 + ((idx * 13) % 72)}%`,
                  width: `${p.size}px`,
                  height: `${p.size}px`,
                  animationDelay: p.delay,
                  background:
                    meta.particleType === 'crescent'
                      ? 'radial-gradient(circle, var(--volt-3) 0%, var(--volt) 75%, transparent 100%)'
                      : 'radial-gradient(circle, #FDE047 0%, #F59E0B 70%, transparent 100%)',
                  boxShadow: '0 0 12px var(--volt)',
                }}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
