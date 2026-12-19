import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router-dom';
import { queryClient } from '@/app/query';
import { router } from '@/app/router';
import { Toaster } from '@/components/ui/feedback';
import { useGlobalShortcuts, useThemeSync } from '@/hooks/use-toast';

/** Application root: theme sync, global shortcuts, router and toast portal. */
export function Root() {
  useThemeSync();
  useGlobalShortcuts();
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  );
}
