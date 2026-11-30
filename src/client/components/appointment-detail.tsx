import { useState } from "preact/hooks";
import { useApp } from "../context";
import { ArrowLeftIcon, ChevronDownIcon, ChevronRightIcon, PaperAirplaneIcon, TrashIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { StatusBadge } from "./status-badge";
import { RescheduleAppointment } from "./reschedule-appointment";
import { AppointmentPayments } from "./appointment-payments";
import { conflictsFrom, conflictSentence } from "@/lib/conflicts";
import { soloBarber } from "@/lib/solo";
import { friendlyDate } from "@/lib/dates";
import { formatClock, formatRange } from "@/lib/calendar-slot";
import { bookingDay, bookingTitle, statusChoices } from "@/lib/booking-status";
import { cn } from "@/lib/utils";
import { RowMenu } from "./row-menu";
import { useConfirm } from "./confirm-sheet";

/** How a pill answers a tap or the keyboard. */
const PRESS = "transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function AppointmentDetail() {
  const {
    selectedAppointment: apt, navigate, updateAppointment, deleteAppointment,
    addAppointmentNote, deleteAppointmentNote, staffLookup, setError,
  } = useApp();
  const [noteText, setNoteText] = useState("");
  const [rescheduling, setRescheduling] = useState(false);
  const [ask, sheet] = useConfirm();

  if (!apt) return null;
  const title = bookingTitle(apt.client_name, apt.scheduled_date);

  // Reassigning can now be refused, because the new person may already be busy.
  const save = async (patch: Partial<typeof apt>) => {
    try {
      await updateAppointment(apt.id, patch);
    } catch (err) {
      const clashes = conflictsFrom(err);
      setError(clashes
        ? conflictSentence(staffLookup.find((s) => s.id === patch.staff_id)?.name ?? "", clashes)
        : (err as Error).message);
    }
  };

  const handleStatusChange = (status: string) => save({ status } as Partial<typeof apt>);
  const handleStaffChange = (staffId: string) => save({ staff_id: staffId ? parseInt(staffId) : null } as Partial<typeof apt>);

  const handleAddNote = async () => {
    if (!noteText.trim()) return;
    await addAppointmentNote(apt.id, noteText.trim());
    setNoteText("");
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="page-head glass-head flex min-h-11 items-center gap-2 md:gap-4">
        <Button variant="ghost" size="sm" className="max-md:-ml-2 max-md:px-0" onClick={() => navigate("/appointments")}>
          <ArrowLeftIcon className="h-4 w-4 md:mr-1" aria-hidden="true" /> <span className="max-md:sr-only">Back</span>
        </Button>
        {/* Phones: the name, with the day on its own line under it, so a long name never hides the day. */}
        <h1 className="min-w-0 flex-1 text-[1.65rem] font-medium leading-tight tracking-tight max-md:text-[1.25rem] md:flex">
          <span className="truncate max-md:block md:min-w-0">{apt.client_name?.trim() || "Client"}</span>
          <span className="text-muted-foreground max-md:block max-md:truncate max-md:text-sm max-md:font-normal max-md:tracking-normal md:shrink-0 md:whitespace-pre">
            <span className="max-md:sr-only">, </span>{bookingDay(apt.scheduled_date)}
          </span>
        </h1>
        <StatusBadge status={apt.status} />
        <RowMenu
          label={`More for the booking of ${title}`} className="-mr-2"
          actions={[{ label: "Delete booking", destructive: true, onSelect: () => ask({
            title: `Delete the booking of ${title}?`,
            text: "The booking and its notes are removed. Payments you took stay in your reports. To keep a record, set the status to Cancelled instead. You cannot undo this.",
            action: "Delete booking", run: () => deleteAppointment(apt.id),
          }) }]}
        />
      </div>
      {sheet}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="min-w-0 space-y-6 lg:col-span-2">
          <Card>
            <CardContent className="p-5 md:p-6">
              {/* A quiet line of facts, then who the visit is for. */}
              <p className="text-sm text-muted-foreground">
                {friendlyDate(apt.scheduled_date)} · {formatRange(apt.start_time, apt.end_time)} · {apt.identifier}
              </p>

              <div className="mt-5 space-y-2.5">
                <div className="field-row">
                  <span>When</span>
                  <button type="button" className={cn("field-pill py-2.5 leading-snug", PRESS)} aria-label={`Reschedule, now ${friendlyDate(apt.scheduled_date)}, ${formatClock(apt.start_time)}`} onClick={() => setRescheduling(true)}>
                    <span className="min-w-0 flex-1">{friendlyDate(apt.scheduled_date)}, {formatClock(apt.start_time)}</span>
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </div>
                <div className="field-row">
                  <span>Client</span>
                  <button type="button" className={cn("field-pill", PRESS)} aria-label={`Open client ${apt.client_name?.trim() || apt.client_phone || ""}`.trim()} onClick={() => navigate(`/clients/${apt.client_id}`)}>
                    <span className="min-w-0 flex-1 truncate">{apt.client_phone || apt.client_name || "Open client"}</span>
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                </div>
                {/* A one-barber shop has nothing to choose once the booking is theirs. */}
                {soloBarber(staffLookup)?.id !== apt.staff_id && (
                  <label className="field-row">
                    <span>Staff</span>
                    <span className="relative block">
                      <select className={cn("field-pill appearance-none pr-9", PRESS)} value={apt.staff_id || ""} onChange={(e) => handleStaffChange((e.target as HTMLSelectElement).value)}>
                        <option value="">Unassigned</option>
                        {staffLookup.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                      </select>
                      <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                    </span>
                  </label>
                )}
                <label className="field-row">
                  <span>Status</span>
                  <span className="relative block">
                    <select className={cn("field-pill appearance-none pr-9", PRESS)} value={apt.status} onChange={(e) => handleStatusChange((e.target as HTMLSelectElement).value)}>
                      {statusChoices(apt.status).map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
                    </select>
                    <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  </span>
                </label>
                {apt.notes && (
                  <div className="field-row items-start">
                    <span className="pt-3">Notes</span>
                    <p className="field-pill whitespace-pre-wrap break-words py-3 font-normal">{apt.notes}</p>
                  </div>
                )}
              </div>

              <Separator className="my-5" />

              {/* Each service with its time and its price, side by side in one pill. */}
              <h3 className="text-lg font-medium tracking-tight">Services</h3>
              <div className="mt-3 space-y-2.5">
                {(!apt.appointment_services || apt.appointment_services.length === 0) && (
                  <p className="text-sm text-muted-foreground">No services added</p>
                )}
                {(apt.appointment_services ?? []).map((svc) => (
                  <div key={svc.id} className="flex min-h-11 items-center gap-3">
                    <span className="min-w-0 flex-1 break-words text-sm font-medium">{svc.service_name || `Service #${svc.service_id}`}</span>
                    <span className="field-pill w-auto shrink-0 gap-0 px-0 tabular-nums">
                      <span className="px-3.5">{svc.duration} min</span>
                      <span className="h-4 w-px bg-foreground/15" aria-hidden="true" />
                      <span className="px-3.5">${svc.price.toFixed(2)}</span>
                    </span>
                  </div>
                ))}
                <div className="flex min-h-11 items-center gap-3">
                  <span className="min-w-0 flex-1 text-sm font-medium">Total</span>
                  <span className="px-3.5 text-lg font-medium tabular-nums">${apt.total_price.toFixed(2)}</span>
                </div>
              </div>
            </CardContent>
          </Card>
          <AppointmentPayments key={apt.id} appointmentId={apt.id} status={apt.status} totalPrice={apt.total_price} />
        </div>

        <div className="min-w-0 space-y-6">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Activity</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex gap-2">
                <Input
                  className="border-transparent bg-muted"
                  placeholder="Add a note"
                  aria-label="Add a note"
                  value={noteText}
                  onChange={(e) => setNoteText((e.target as HTMLInputElement).value)}
                  onKeyDown={(e) => e.key === "Enter" && handleAddNote()}
                />
                <Button variant="outline" size="icon" className="max-md:h-11 max-md:w-11" aria-label="Save note" onClick={handleAddNote}>
                  <PaperAirplaneIcon className="h-4 w-4" />
                </Button>
              </div>
              {(!apt.appointment_notes || apt.appointment_notes.length === 0) ? (
                <p className="text-sm text-muted-foreground">No notes yet</p>
              ) : (
                <div className="space-y-2">
                  {apt.appointment_notes.map((note) => (
                    <div key={note.id} className="rounded-[0.875rem] bg-muted p-3">
                      <p className="text-sm">{note.content}</p>
                      <div className="mt-1 flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">{new Date(note.created_at).toLocaleString()}</span>
                        <Button variant="ghost" aria-label="Delete this note" size="icon" className="h-5 w-5 text-muted-foreground hover:text-destructive" onClick={() => ask({ title: "Delete this note?", text: "You cannot undo this.", action: "Delete note", run: () => deleteAppointmentNote(note.id) })}>
                          <TrashIcon className="h-3 w-3" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
      {rescheduling && <RescheduleAppointment key={apt.id} appointment={apt} onClose={() => setRescheduling(false)} />}
    </div>
  );
}
