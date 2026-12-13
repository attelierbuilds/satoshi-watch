import { lazy, Suspense, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import NotFound from '@/pages/not-found';
import { Route, Switch, useLocation, Router as WouterRouter } from 'wouter';
import { PrefsProvider } from '@/lib/prefs';
import { LicenseProvider, useLicense } from '@/lib/license';
import { Shell } from '@/components/shell';
import { Paywall } from '@/components/paywall';
import { Skel } from '@/components/kit';
import BitcoinPage from '@/pages/bitcoin';

const AlertsPage = lazy(() => import('@/pages/alerts'));
const SignalsPage = lazy(() => import('@/pages/signals'));
const StackPage = lazy(() => import('@/pages/stack'));

const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } });

function RequireLicense({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const { isUnlocked } = useLicense();
  if (!isUnlocked) {
    return <Paywall featureTitle={title} />;
  }
  return <Suspense fallback={<Skel className="h-64 w-full" />}>{children}</Suspense>;
}

function Router() {
  return (
    <Shell>
      <RoutedErrorBoundary>
        <Switch>
          <Route path="/" component={BitcoinPage} />
          <Route path="/alerts">
            {() => (
              <RequireLicense title="Browser Price & Fee Alerts">
                <AlertsPage />
              </RequireLicense>
            )}
          </Route>
          <Route path="/signals">
            {() => (
              <RequireLicense title="Cycle Signals & Protocol Heartbeat">
                <SignalsPage />
              </RequireLicense>
            )}
          </Route>
          <Route path="/stack">
            {() => (
              <RequireLicense title="Stack, Tax-Loss Modeler & UTXO Engine">
                <StackPage />
              </RequireLicense>
            )}
          </Route>
          <Route component={NotFound} />
        </Switch>
      </RoutedErrorBoundary>
    </Shell>
  );
}

function RoutedErrorBoundary({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  return <ErrorBoundary resetKey={location}>{children}</ErrorBoundary>;
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <PrefsProvider>
        <LicenseProvider>
          <TooltipProvider>
            <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
              <Router />
            </WouterRouter>
            <Toaster />
          </TooltipProvider>
        </LicenseProvider>
      </PrefsProvider>
    </QueryClientProvider>
  );
}

export default App;
