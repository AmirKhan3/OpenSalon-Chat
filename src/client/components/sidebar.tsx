import { useEffect, useState } from "preact/hooks";
import { useApp } from "../context";
import { ArrowRightStartOnRectangleIcon, BoltIcon, CalendarDaysIcon, ChartBarIcon, ChatBubbleLeftRightIcon, ClockIcon, Cog6ToothIcon, CubeIcon, IdentificationIcon, InboxIcon, ScissorsIcon, SparklesIcon, Squares2X2Icon, UsersIcon } from "@heroicons/react/24/outline";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import type { View } from "../types";
import { api } from "../api";

/** How many chats wait for a barber or have new messages. */
export function useInboxCount(): { waiting: number; needsYou: boolean } {
  const [count, setCount] = useState({ waiting: 0, needsYou: false });
  useEffect(() => {
    let stop = false;
    const read = () => api<{ threads: { staff_unread: number; needs_attention: boolean }[]; needs_attention: number }>("GET", "/api/chat/threads")
      .then((r) => { if (!stop) setCount({ waiting: r.threads.filter((t) => t.staff_unread > 0 || t.needs_attention).length, needsYou: r.needs_attention > 0 }); })
      .catch(() => { /* the badge is a hint only */ });
    read();
    const timer = window.setInterval(read, 15000);
    return () => { stop = true; window.clearInterval(timer); };
  }, []);
  return count;
}

const navItems: { view: View; path: string; label: string; icon: typeof Squares2X2Icon }[] = [
  { view: "dashboard", path: "/", label: "Today", icon: Squares2X2Icon },
  { view: "inbox", path: "/inbox", label: "Inbox", icon: InboxIcon },
  { view: "assistant", path: "/assistant", label: "Assistant", icon: ChatBubbleLeftRightIcon },
  { view: "automations", path: "/automations", label: "Automations", icon: BoltIcon },
  { view: "calendar", path: "/calendar", label: "Calendar", icon: CalendarDaysIcon },
  { view: "appointments", path: "/appointments", label: "Appointments", icon: ClockIcon },
  { view: "clients", path: "/clients", label: "Clients", icon: UsersIcon },
  { view: "staff", path: "/staff", label: "Staff", icon: IdentificationIcon },
  { view: "services", path: "/services", label: "Services", icon: SparklesIcon },
  { view: "products", path: "/products", label: "Products", icon: CubeIcon },
  { view: "reports", path: "/reports", label: "Reports", icon: ChartBarIcon },
  { view: "settings", path: "/settings", label: "Settings", icon: Cog6ToothIcon },
];

function SidebarContent({ currentView, onNavigate, onLogout }: { currentView: View; onNavigate?: () => void; onLogout?: () => void }) {
  const { navigate, stats } = useApp();
  const inbox = useInboxCount();

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 px-4 py-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <ScissorsIcon className="h-4 w-4" />
        </div>
        <span className="text-base font-semibold text-sidebar-foreground">Tolly</span>
      </div>
      <Separator />
      <nav aria-label="Main navigation" className="min-h-0 flex-1 space-y-1 overflow-y-auto px-2 py-3">
        <p className="mb-2 px-3 text-xs font-medium text-muted-foreground">Menu</p>
        {navItems.map((item) => (
          <button
            key={item.view}
            className={cn(
              "flex min-h-11 w-full items-center gap-3 rounded-full px-4 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0",
              currentView === item.view
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground"
            )}
            aria-current={currentView === item.view ? "page" : undefined}
            onClick={() => { navigate(item.path); onNavigate?.(); }}
          >
            <item.icon className="h-4 w-4" />
            <span className="flex-1 text-left">{item.label}</span>
            {item.view === "inbox" && inbox.waiting > 0 && (
              <Badge variant={inbox.needsYou ? "destructive" : "default"} className="h-5 px-1.5 text-xs">{inbox.waiting}</Badge>
            )}
            {item.view === "appointments" && stats.appointments > 0 && (
              <Badge variant="secondary" className="h-5 px-1.5 text-xs">{stats.appointments}</Badge>
            )}
            {item.view === "clients" && stats.clients > 0 && (
              <Badge variant="secondary" className="h-5 px-1.5 text-xs">{stats.clients}</Badge>
            )}
            {item.view === "products" && stats.low_stock_products > 0 && (
              <Badge variant="destructive" className="h-5 px-1.5 text-xs">{stats.low_stock_products}</Badge>
            )}
          </button>
        ))}
      </nav>
      {onLogout && (
        <div className="px-2 pb-2">
          <button
            className="flex min-h-11 w-full items-center gap-3 rounded-full px-4 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/50 hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
            onClick={onLogout}
          >
            <ArrowRightStartOnRectangleIcon className="h-4 w-4" />
            Log out
          </button>
        </div>
      )}
      <Separator />
      <div className="flex items-center justify-around px-4 py-4">
        <div className="text-center">
          <div className="text-lg font-medium text-sidebar-foreground">{stats.today_appointments}</div>
          <div className="text-xs text-muted-foreground">Today</div>
        </div>
        <div className="text-center">
          <div className="text-lg font-medium text-sidebar-foreground">{stats.upcoming_appointments}</div>
          <div className="text-xs text-muted-foreground">Upcoming</div>
        </div>
      </div>
    </div>
  );
}

export function Sidebar({ currentView, onLogout }: { currentView: View; onLogout?: () => void }) {
  // Phones use the tab bar at the bottom (mobile-nav.tsx). This is the desktop menu.
  return (
    <aside className="glass my-3 ml-3 hidden w-60 shrink-0 overflow-hidden rounded-3xl md:block print:hidden">
      <SidebarContent currentView={currentView} onLogout={onLogout} />
    </aside>
  );
}
