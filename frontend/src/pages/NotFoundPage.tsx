import { isRouteErrorResponse, useRouteError } from 'react-router-dom';
import { AlertTriangle, Compass } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function NotFoundPage() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-20 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-border bg-panel text-muted-foreground">
        <Compass className="h-6 w-6" />
      </div>
      <h1 className="text-xl font-semibold">Page not found</h1>
      <p className="mt-1 max-w-md text-[12.5px] text-muted-foreground">
        This route does not exist in ReadSage. Use the sidebar or the command palette to continue.
      </p>
      <div className="mt-5 flex gap-2">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Button variant="outline" onClick={() => window.location.assign('/')}>
          Dashboard
        </Button>
      </div>
    </div>
  );
}

export function RouteErrorPage() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : 'An unexpected rendering error occurred.';
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-20 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-destructive/40 bg-destructive/10 text-destructive">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h1 className="text-xl font-semibold">The interface hit an error</h1>
      <p className="mt-1 max-w-lg break-words font-mono text-[11.5px] text-muted-foreground">{message}</p>
      <div className="mt-5 flex gap-2">
        <Button onClick={() => window.location.reload()}>Reload</Button>
        <Button variant="outline" onClick={() => window.location.assign('/')}>
          Dashboard
        </Button>
      </div>
    </div>
  );
}
