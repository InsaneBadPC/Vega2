import { useCallback, useState } from "react";
import { Route, Switch, useLocation } from "wouter";
import ErrorBoundary from "./components/ErrorBoundary";
import Home from "./pages/Home";

function shouldTriggerBoundaryTest(): boolean {
  if (typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("errorBoundaryTest") === "1";
}

function clearBoundaryTestQueryParam() {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  if (url.searchParams.has("errorBoundaryTest")) {
    url.searchParams.delete("errorBoundaryTest");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }
}

function BoundaryFaultProbe({ active }: { active: boolean }) {
  if (active) {
    throw new Error("Simulated cockpit runtime fault for ErrorBoundary verification");
  }
  return null;
}

function NotFound({ onGoHome }: { onGoHome: () => void }) {
  return (
    <main className="min-h-screen w-full bg-[#020815] text-slate-100 flex items-center justify-center p-6">
      <section className="w-full max-w-md rounded-2xl border border-cyan-400/35 bg-[#061630]/95 p-6 text-center shadow-[0_0_32px_rgba(24,198,255,0.2)]">
        <p className="font-mono text-xs uppercase tracking-widest text-cyan-300">404</p>
        <h1 className="mt-2 text-xl font-semibold text-white">Stránka nenalezena</h1>
        <p className="mt-2 text-sm text-slate-300">Požadovaná trasa neexistuje.</p>
        <button
          type="button"
          onClick={onGoHome}
          className="mt-5 inline-flex items-center justify-center rounded-xl border border-cyan-300/60 bg-cyan-500/20 px-4 py-2 text-sm font-semibold text-cyan-100 hover:bg-cyan-400/30 transition cursor-pointer"
        >
          Zpět do kokpitu
        </button>
      </section>
    </main>
  );
}

function Router({ onGoHome }: { onGoHome: () => void }) {
  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/404">{() => <NotFound onGoHome={onGoHome} />}</Route>
      <Route>{() => <NotFound onGoHome={onGoHome} />}</Route>
    </Switch>
  );
}

function App() {
  const [location, setLocation] = useLocation();
  const [faultProbeActive, setFaultProbeActive] = useState<boolean>(() =>
    shouldTriggerBoundaryTest(),
  );

  const handleClearFault = useCallback(() => {
    clearBoundaryTestQueryParam();
    setFaultProbeActive(false);
  }, []);

  const handleNavigateHome = useCallback(() => {
    clearBoundaryTestQueryParam();
    setFaultProbeActive(false);
    setLocation("/");
  }, [setLocation]);

  return (
    <ErrorBoundary
      route={location}
      onTryAgain={handleClearFault}
      onResetAppState={handleClearFault}
      onNavigateHome={handleNavigateHome}
    >
      <BoundaryFaultProbe active={faultProbeActive} />
      <Router onGoHome={handleNavigateHome} />
    </ErrorBoundary>
  );
}

export default App;
