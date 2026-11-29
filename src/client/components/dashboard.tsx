import { useApp } from "../context";
import { ChevronRightIcon, HomeIcon } from "@heroicons/react/24/outline";
import { NextUpCard } from "./next-up-card";

/**
 * Home. The visit happening now or coming up today, and the way in to the main chat.
 * It shows nothing else.
 */
export function Dashboard() {
  const { navigate } = useApp();

  return (
    <div className="space-y-6 p-4 md:p-6">
      <h1 className="page-head glass-head flex min-h-11 items-center text-[1.65rem] font-medium leading-tight tracking-tight">Home</h1>

      <NextUpCard />

      <button
        type="button"
        className="flex w-full items-center gap-3 rounded-xl border border-hairline bg-card p-4 text-left shadow-soft active:bg-press focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => navigate("/assistant")}
      >
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary" aria-hidden="true">
          <HomeIcon className="h-6 w-6" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-medium">Main chat</span>
          <span className="block text-sm text-muted-foreground">Ask Tolly to book, move, text or report.</span>
        </span>
        <ChevronRightIcon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </div>
  );
}
