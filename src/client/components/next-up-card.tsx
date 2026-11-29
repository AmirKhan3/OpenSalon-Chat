import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { useApp } from "../context";
import { Card, CardContent } from "@/components/ui/card";
import { formatClock } from "@/lib/calendar-slot";
import { upLabel } from "@/lib/next-up";
import { useNextUp } from "../hooks/use-next-up";
import { PayButtons } from "./pay-buttons";
import { StatusBadge } from "./status-badge";

const money = (n: number) => `$${n.toFixed(2)}`;
/**
 * The top of Home: the visit in the chair now, or the next one today.
 * It shows nothing when no visit is left today.
 */
export function NextUpCard() {
  const { navigate } = useApp();
  const { up, clock, sums, reload } = useNextUp();

  if (!up) return null;
  const apt = up.appointment;
  const now = up.kind === "now";
  const due = sums ? sums.due : 0;
  const canPay = sums !== null && due > 0 && apt.status !== "cancelled";
  const what = apt.service_names
    || (apt.appointment_services ?? []).map((s) => s.service_name).filter(Boolean).join(", ");

  return (
    <Card className={now ? "border-primary/40" : ""}>
      <CardContent className="space-y-3 p-4">
        <button
          type="button"
          className="flex w-full items-center gap-3 text-left active:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label={`Open the booking of ${apt.client_name ?? "this client"}`}
          onClick={() => navigate(`/appointments/${apt.id}`)}
        >
          <div className="min-w-0 flex-1 space-y-1">
            <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              {now && <span className="h-2 w-2 rounded-full bg-success" aria-hidden="true" />}
              {upLabel(up.kind, clock, apt.start_time)}
            </p>
            <p className="truncate text-2xl font-medium leading-tight tracking-tight">{apt.client_name ?? "Client"}</p>
            <p className="truncate text-sm text-muted-foreground">
              {formatClock(apt.start_time)} to {formatClock(apt.end_time)}{what ? `, ${what}` : ""}
            </p>
          </div>
          <ChevronRightIcon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        </button>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <StatusBadge status={apt.status} />
          {sums && (due > 0
            ? <span className="font-medium text-warning">{sums.paid > 0 ? `${money(due)} still due` : `Not paid, ${money(due)} due`}</span>
            : <span className="font-medium text-success">Paid</span>)}
        </div>

        {canPay && (
          <PayButtons
            appointmentId={apt.id}
            clientName={apt.client_name}
            amounts={() => ({ amount: due, tip: 0, complete: false })}
            onPaid={reload}
          />
        )}
      </CardContent>
    </Card>
  );
}
