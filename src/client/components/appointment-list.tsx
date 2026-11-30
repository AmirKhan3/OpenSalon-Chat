import { useState } from "preact/hooks";
import { useApp } from "../context";
import { friendlyDate } from "@/lib/dates";
import { formatClock } from "@/lib/calendar-slot";
import { MagnifyingGlassIcon, PlusIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "./status-badge";
import { Pagination } from "./pagination";
import { CreateAppointment } from "./create-appointment";
import { DEFAULT_STAFF_COLOR } from "@/lib/palette";
import { STATUS_FILTERS } from "@/lib/booking-status";
import { cn } from "@/lib/utils";

export function AppointmentList() {
  const {
    appointments, appointmentsPag, setAppointmentsPage,
    appointmentsSearch, setAppointmentsSearch,
    appointmentsStatusFilter, setAppointmentsStatusFilter,
    navigate,
  } = useApp();
  const [showCreate, setShowCreate] = useState(false);

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="page-head glass-head flex items-center justify-between">
        <h1 className="text-[1.65rem] font-medium leading-tight tracking-tight">Appointments</h1>
        <Button size="sm" className="min-h-11 sm:min-h-0" onClick={() => setShowCreate(true)}>
          <PlusIcon className="mr-1 h-3.5 w-3.5" /> New booking
        </Button>
      </div>

      {showCreate && <CreateAppointment onClose={() => setShowCreate(false)} />}

      <div className="relative">
        <MagnifyingGlassIcon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          className="h-11 border-transparent bg-muted pl-10 sm:h-10"
          placeholder="Search bookings"
          aria-label="Search bookings"
          value={appointmentsSearch}
          onInput={(e) => setAppointmentsSearch((e.target as HTMLInputElement).value)}
        />
      </div>

      {/* One tap picks a status. The row scrolls sideways on a phone, to the edges of the screen. */}
      <div role="group" aria-label="Filter bookings by status" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0">
        {STATUS_FILTERS.map((f) => {
          const on = appointmentsStatusFilter === f.value;
          return (
            <button
              key={f.value} type="button" aria-pressed={on}
              className={cn(
                "h-11 shrink-0 whitespace-nowrap rounded-xl border px-4 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:h-9",
                on ? "border-primary/40 bg-primary/10 text-primary" : "border-border bg-card text-foreground hover:bg-muted/60",
              )}
              onClick={() => setAppointmentsStatusFilter(f.value)}
            >
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Phones and tablets: each booking is its own card. A quiet line of facts, then the name. */}
      <div className="space-y-3 lg:hidden">
        {appointments.length === 0 && (
          <p className="rounded-2xl bg-muted/60 py-10 text-center text-sm text-muted-foreground">No bookings found</p>
        )}
        {appointments.map((apt) => (
          <button
            key={apt.id} type="button"
            className="block w-full rounded-2xl border bg-card p-4 text-left transition-colors hover:bg-muted/40 active:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            onClick={() => navigate(`/appointments/${apt.id}`)}
          >
            <span className="block truncate text-sm text-muted-foreground">
              {friendlyDate(apt.scheduled_date)} · {formatClock(apt.start_time)} · ${apt.total_price.toFixed(2)}
            </span>
            <span className="mt-0.5 block break-words text-xl font-medium leading-snug tracking-tight">{apt.client_name || "Client"}</span>
            <span className="mt-3 flex items-center justify-between gap-3">
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
                {apt.staff_name && <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: apt.staff_color || DEFAULT_STAFF_COLOR }} />}
                <span className="truncate">{apt.staff_name ? `${apt.staff_name} · ${apt.identifier}` : apt.identifier}</span>
              </span>
              <StatusBadge status={apt.status} />
            </span>
          </button>
        ))}
      </div>

      <Card className="hidden lg:block">
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-20">ID</TableHead>
                <TableHead className="w-24">Date</TableHead>
                <TableHead className="w-16">Time</TableHead>
                <TableHead>Client</TableHead>
                <TableHead className="w-28">Staff</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="w-20 text-right">Price</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {appointments.length === 0 && (
                <TableRow>
                  <TableCell colSpan={7} className="py-8 text-center text-muted-foreground">No appointments found</TableCell>
                </TableRow>
              )}
              {appointments.map((apt) => (
                <TableRow key={apt.id} className="cursor-pointer" onClick={() => navigate(`/appointments/${apt.id}`)}>
                  <TableCell className="font-medium text-primary">{apt.identifier}</TableCell>
                  <TableCell className="text-xs">{apt.scheduled_date}</TableCell>
                  <TableCell className="text-xs">{apt.start_time}</TableCell>
                  <TableCell>{apt.client_name}</TableCell>
                  <TableCell>
                    <span className="flex items-center gap-1.5">
                      {apt.staff_name && <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: apt.staff_color || DEFAULT_STAFF_COLOR }} />}
                      <span className="text-sm">{apt.staff_name || "—"}</span>
                    </span>
                  </TableCell>
                  <TableCell><StatusBadge status={apt.status} /></TableCell>
                  <TableCell className="text-right">${apt.total_price.toFixed(2)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      <Pagination pag={appointmentsPag} setPage={setAppointmentsPage} />
    </div>
  );
}
