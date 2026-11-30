import { useCallback, useEffect, useMemo, useState } from "preact/hooks";
import { api, UNAUTHORIZED_EVENT } from "./api";
import { Login } from "./components/login";
import { AppContext } from "./context";
import { useAppState } from "./hooks/use-app";
import { useRouter } from "./hooks/use-router";
import { useIsPhone } from "./hooks/use-is-phone";
import { useNextUp } from "./hooks/use-next-up";
import { VisitBubble } from "./components/visit-bubble";
import { backFor, hasPageHead, screenFor, scrollsWithPage, shouldResetScroll } from "@/lib/phone-nav";
import { forgetChats } from "@/lib/chat-cache";
import { Sidebar } from "./components/sidebar";
import { Dashboard } from "./components/dashboard";
import { CalendarView } from "./components/calendar-view";
import { AppointmentList } from "./components/appointment-list";
import { AppointmentDetail } from "./components/appointment-detail";
import { ClientList } from "./components/client-list";
import { ClientDetail } from "./components/client-detail";
import { StaffList } from "./components/staff-list";
import { ServiceList } from "./components/service-list";
import { ProductList } from "./components/product-list";
import { SettingsPage } from "./components/settings";
import { Inbox } from "./components/inbox";
import { AutomationsPage } from "./components/automations";
import { AssistantPage } from "./components/assistant";
import { ReportsPage } from "./components/reports";
import { ErrorBanner } from "./components/error-banner";
import { BackLink, MobileNav, ProfileMenu } from "./components/mobile-nav";
import { TollyBar } from "./components/tolly-input";
import { AppSkeleton, PageSkeleton } from "./components/skeletons";

interface AuthStatus { logged_in: boolean; login_required: boolean }

/** Shows the login screen until the server says this browser is logged in. */
export function App() {
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [checkFailed, setCheckFailed] = useState(false);

  const check = useCallback(async () => {
    setCheckFailed(false);
    try {
      setAuth(await api<AuthStatus>("GET", "/api/auth/me"));
    } catch {
      setCheckFailed(true);
    }
  }, []);

  useEffect(() => {
    check();
    // Any API call that answers 401 sends us back to the login screen.
    const onUnauthorized = () => { forgetChats(); setAuth((a) => ({ logged_in: false, login_required: a?.login_required ?? true })); };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [check]);

  const logout = useCallback(async () => {
    try {
      await api("POST", "/api/auth/logout");
    } finally {
      // The next person on this phone must not see these chats.
      forgetChats();
      setAuth((a) => ({ logged_in: false, login_required: a?.login_required ?? true }));
    }
  }, []);

  if (checkFailed) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center gap-3 p-6 text-center">
        <p className="text-sm text-muted-foreground">We could not reach the server.</p>
        <button className="min-h-11 rounded-full border bg-card px-5 text-sm font-medium" onClick={check}>Try again</button>
      </div>
    );
  }
  if (!auth) {
    return <AppSkeleton />;
  }
  if (!auth.logged_in) return <Login onLoggedIn={setAuth} />;
  return <Shell onLogout={auth.login_required ? logout : undefined} />;
}

function Shell({ onLogout }: { onLogout?: () => void }) {
  const isAgent = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.has("agent") || params.get("mode") === "agent";
  }, []);

  useEffect(() => {
    if (isAgent) {
      document.documentElement.setAttribute("data-agent", "");
    }
  }, [isAgent]);

  // A phone opens on the main chat. A wide screen opens on the Home page.
  const { view: routeView, id, home, navigate } = useRouter();
  const isPhone = useIsPhone();
  const view = screenFor(routeView, home, isPhone);
  const appState = useAppState(isAgent, navigate);

  useEffect(() => {
    if (view === "appointments" && id) {
      appState.selectAppointment(parseInt(id, 10));
    } else if (view === "clients" && id) {
      appState.selectClient(parseInt(id, 10));
    }
  }, [view, id]); // eslint-disable-line react-hooks/exhaustive-deps

  // The assistant's input shows on every screen but its own chat, and an open client chat (that has its own box).
  const showTolly = !isAgent && !appState.loading && view !== "assistant" && !(view === "inbox" && id);
  // Phones: the input floats above the tab bar. Tell the page and the round buttons how much room it takes.
  useEffect(() => {
    document.documentElement.style.setProperty("--tolly-bar", showTolly ? "4rem" : "0rem");
    return () => { document.documentElement.style.removeProperty("--tolly-bar"); };
  }, [showTolly]);

  // Phones: the calendar runs to the bottom edge, behind the assistant's box and the tab bar. It keeps its own room at the end.
  const edgeToEdge = view === "calendar" && !appState.loading;
  // Phones: the main chat fills the screen, and scrolls under the header and the tab bar.
  const ownEdges = view === "assistant" && !appState.loading;

  // Pages opened from the Profile screen show a link back to it on phones.
  const back = isPhone ? backFor(view, Boolean(id)) : null;

  // Phones: the visit happening now or coming up floats in the middle of the header of every screen.
  const visit = useNextUp(isPhone && !isAgent);
  const showVisit = isPhone && !isAgent && visit.up !== null;

  // The app fills the screen and scrolls inside itself. Stop the page behind it from moving or bouncing.
  // On phones the shell runs past the top and bottom edge (--bleed), so pages show behind the status bar and the browser's bar.
  useEffect(() => {
    document.documentElement.classList.add("app-locked");
    return () => document.documentElement.classList.remove("app-locked");
  }, []);

  // Phones: most screens scroll as a normal page, so iPhone Safari shows them behind its bar and the status bar.
  const pageScrolls = scrollsWithPage(view, isPhone) && !isAgent;
  useEffect(() => {
    if (!pageScrolls) return;
    document.documentElement.classList.add("page-scrolls");
    return () => {
      document.documentElement.classList.remove("page-scrolls");
      // The next screen is locked in place. It must not start slid up.
      window.scrollTo(0, 0);
    };
  }, [pageScrolls]);
  // Each screen starts at its top.
  useEffect(() => {
    if (pageScrolls) window.scrollTo(0, 0);
  }, [pageScrolls, view, id]);

  // A phone keyboard can leave the page slid up, with the top under the status bar. Put it back.
  useEffect(() => {
    // A page that scrolls on its own is allowed to be anywhere.
    if (pageScrolls) return;
    const settle = () => {
      const el = document.activeElement as HTMLElement | null;
      if (shouldResetScroll(window.scrollY, el?.tagName, el?.isContentEditable)) window.scrollTo(0, 0);
    };
    // Focus moves a moment after "focusout", so look again once it has landed.
    const later = () => window.setTimeout(settle, 60);
    const vv = window.visualViewport;
    document.addEventListener("focusout", later);
    window.addEventListener("scroll", settle, { passive: true });
    vv?.addEventListener("resize", settle);
    return () => {
      document.removeEventListener("focusout", later);
      window.removeEventListener("scroll", settle);
      vv?.removeEventListener("resize", settle);
    };
  }, [pageScrolls]);

  const renderMain = () => {
    if (view === "appointments" && id && appState.selectedAppointment) return <AppointmentDetail />;
    if (view === "clients" && id && appState.selectedClient) return <ClientDetail />;
    switch (view) {
      case "inbox": return <Inbox id={id} navigate={navigate} />;
      case "assistant": return <AssistantPage id={id} navigate={navigate} />;
      case "calendar": return <CalendarView />;
      case "appointments": return <AppointmentList />;
      case "clients": return <ClientList />;
      case "staff": return <StaffList />;
      case "services": return <ServiceList />;
      case "products": return <ProductList />;
      case "automations": return <AutomationsPage />;
      case "reports": return <ReportsPage />;
      case "settings": return <SettingsPage onLogout={onLogout} />;
      case "profile": return <ProfileMenu />;
      default: return <Dashboard />;
    }
  };

  return (
    <AppContext.Provider value={appState}>
      <div className={`${pageScrolls ? "relative min-h-dvh" : "fixed inset-x-0 bottom-[calc(var(--bleed,0rem)*-1)] top-[calc(var(--bleed,0rem)*-1)] overflow-hidden"} flex flex-col md:pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] md:flex-row print:static print:block print:h-auto print:overflow-visible`}>
        <Sidebar currentView={view} onLogout={onLogout} />
        <div className={`relative flex min-w-0 flex-1 flex-col print:block ${pageScrolls ? "" : "min-h-0"}`}>
        <main className={`min-w-0 flex-1 ${pageScrolls ? "" : `min-h-0 overscroll-contain ${view === "assistant" ? "overflow-hidden" : "overflow-auto"}`} ${edgeToEdge || ownEdges ? "" : "pb-[calc(env(safe-area-inset-bottom)+5.25rem+var(--tolly-bar,0rem)+var(--bleed,0rem))]"} ${ownEdges ? "[--page-top:calc(max(env(safe-area-inset-top),0.5rem)+var(--bleed,0rem))]" : back ? "[--page-top:calc(max(env(safe-area-inset-top),0.5rem)+2.5rem)]" : "[--page-top:max(env(safe-area-inset-top),0.5rem)]"} ${ownEdges ? "" : "pt-[calc(max(env(safe-area-inset-top),0.5rem)+var(--bleed,0rem))]"} md:pb-0 md:pt-0 md:[--page-top:0px] print:overflow-visible print:p-0`}>
          {appState.loading ? (
            <PageSkeleton view={view} hasId={id !== null && id !== undefined} />
          ) : (
            <>
              {back && <BackLink path={back.path} label={back.label} />}
              {renderMain()}
            </>
          )}
        </main>
        {/* The page blurs more and more as it scrolls up under its title and the status bar. */}
        {hasPageHead(view) && (
          <div
            className={`blur-top top-[var(--bleed,0rem)]! z-[15] ${pageScrolls ? "fixed!" : ""} before:absolute before:inset-x-0 before:bottom-full before:h-[var(--bleed,0rem)] before:bg-background/80 before:backdrop-blur-[18px] before:content-[''] print:hidden ${back ? "[--page-top:calc(max(env(safe-area-inset-top),0.5rem)+2.5rem)]" : "[--page-top:max(env(safe-area-inset-top),0.5rem)]"} md:[--page-top:0px]`}
            aria-hidden="true"
          ><i /><i /><i /><i /></div>
        )}
        {showTolly && (
          <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] z-20 px-3 md:static md:mx-auto md:w-full md:max-w-3xl md:px-4 md:pb-4 md:pt-2 print:hidden">
            <TollyBar screen={view} onSent={() => navigate("/assistant")} />
          </div>
        )}
        </div>
      </div>
      {showVisit && visit.up && (
        <VisitBubble
          up={visit.up} clock={visit.clock} sums={visit.sums}
          className={`fixed inset-x-0 z-30 md:hidden print:hidden ${back ? "top-[calc(max(env(safe-area-inset-top),0.5rem)+3rem)]" : "top-[calc(max(env(safe-area-inset-top),0.5rem)+0.5rem)]"}`}
        />
      )}
      <MobileNav screen={view} />
      <ErrorBanner />
    </AppContext.Provider>
  );
}
