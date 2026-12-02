'use client';

import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ThemeProvider, useTheme } from 'next-themes';
import { Toaster } from 'sonner';
import { useEffect, useState } from 'react';
import { AuthProvider } from './auth-provider';
import { initCrossTabSync } from '@/lib/cache-manager';
import {
  ACCENT_TONE_CHANGED_EVENT,
  applyAccentToneToDom,
  getSavedAccentTone,
} from '@/lib/accent-tone';
import {
  EXPERIENCE_THEME_CHANGED_EVENT,
  applyExperienceThemeToDom,
  getSavedExperienceTheme,
  getSavedFestivalSubMode,
} from '@/lib/experience-theme';

function ThemeSurfaceSync() {
  const { resolvedTheme } = useTheme();

  useEffect(() => {
    const syncAll = () => {
      applyExperienceThemeToDom(getSavedExperienceTheme(), getSavedFestivalSubMode());
      applyAccentToneToDom(getSavedAccentTone());
    };
    syncAll();
    window.addEventListener(ACCENT_TONE_CHANGED_EVENT, syncAll);
    window.addEventListener(EXPERIENCE_THEME_CHANGED_EVENT, syncAll);
    return () => {
      window.removeEventListener(ACCENT_TONE_CHANGED_EVENT, syncAll);
      window.removeEventListener(EXPERIENCE_THEME_CHANGED_EVENT, syncAll);
    };
  }, []);

  useEffect(() => {
    const isDark = resolvedTheme === 'dark';
    const bg = isDark ? '#000000' : '#FAF9F6';
    document.documentElement.style.backgroundColor = bg;
    document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
    document.body.style.backgroundColor = bg;

    const metas = document.querySelectorAll('meta[name="theme-color"]');
    if (metas.length > 0) {
      metas.forEach((meta) => meta.setAttribute('content', bg));
    } else {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.content = bg;
      document.head.appendChild(meta);
    }
  }, [resolvedTheme]);

  return null;
}

function CrossTabSyncListener() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const cleanup = initCrossTabSync((message) => {
      if (message.type === 'CATEGORY_CAPS_UPDATED') {
        queryClient.invalidateQueries({ queryKey: ['category_caps'] });
        queryClient.invalidateQueries({ queryKey: ['overview'] });
        queryClient.invalidateQueries({ queryKey: ['budget'] });
      } else if (message.type === 'SETTINGS_UPDATED') {
        queryClient.invalidateQueries({ queryKey: ['user_profile'] });
        queryClient.invalidateQueries({ queryKey: ['overview'] });
      } else if (
        message.type === 'MUTATION_QUEUED' ||
        message.type === 'SYNC_COMPLETED' ||
        message.type === 'SWR_CACHE_INVALIDATED'
      ) {
        queryClient.invalidateQueries({ queryKey: ['sheet'] });
        queryClient.invalidateQueries({ queryKey: ['months'] });
        queryClient.invalidateQueries({ queryKey: ['overview'] });
      }
    });

    return () => {
      cleanup();
    };
  }, [queryClient]);

  return null;
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 5 * 60 * 1000, // 5 minutes cache
            gcTime: 15 * 60 * 1000, // 15 minutes garbage collection
            refetchOnWindowFocus: false,
            refetchOnMount: false,
            refetchOnReconnect: false,
          },
        },
      })
  );

  return (
    <ThemeProvider attribute="class" defaultTheme="light" enableSystem>
      <ThemeSurfaceSync />
      <Toaster position="bottom-left" richColors offset={20} mobileOffset={{ bottom: 88 }} />
      <QueryClientProvider client={queryClient}>
        <CrossTabSyncListener />
        <AuthProvider>{children}</AuthProvider>
      </QueryClientProvider>
    </ThemeProvider>
  );
}
