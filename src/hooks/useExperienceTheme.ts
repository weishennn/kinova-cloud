'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  EXPERIENCE_THEME_CHANGED_EVENT,
  getSavedExperienceTheme,
  getSavedFestivalSubMode,
  getThemeMeta,
  type ExperienceThemeId,
  type FestivalSubModeId,
} from '@/lib/experience-theme';

export function useExperienceTheme() {
  const [themeId, setThemeId] = useState<ExperienceThemeId>('atelier');
  const [festivalSub, setFestivalSub] = useState<FestivalSubModeId>('auto');

  useEffect(() => {
    const sync = () => {
      setThemeId(getSavedExperienceTheme());
      setFestivalSub(getSavedFestivalSubMode());
    };
    sync();
    window.addEventListener(EXPERIENCE_THEME_CHANGED_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EXPERIENCE_THEME_CHANGED_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const meta = useMemo(
    () => getThemeMeta(themeId, festivalSub),
    [themeId, festivalSub]
  );

  return { themeId, festivalSub, meta };
}
