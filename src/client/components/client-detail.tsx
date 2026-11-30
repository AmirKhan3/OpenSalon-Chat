import { useState } from "preact/hooks";
import { useApp } from "../context";
import { ArrowLeftIcon, CheckIcon, EnvelopeIcon, PhoneIcon, PlusIcon } from "@heroicons/react/24/outline";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge } from "./status-badge";
import { CreateAppointment } from "./create-appointment";
import { friendlyDate } from "@/lib/dates";
import { formatClock } from "@/lib/calendar-slot";
import { DEFAULT_STAFF_COLOR } from "@/lib/palette";
import { RowMenu } from "./row-menu";
import { useConfirm } from "./confirm-sheet";

export function ClientDetail() {
  const { selectedClient: client, selectedClientAppointments: appointments, navigate, updateClient, deleteClient } = useApp();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(client?.name || "");
  const [email, setEmail] = useState(client?.email || "");
  const [phone, setPhone] = useState(client?.phone || "");
  const [notes, setNotes] = useState(client?.notes || "");
  const [showCreate, setShowCreate] = useState(false);
  const [ask, sheet] = useConfirm();

  if (!client) return null;

  const handleSave = async () => {
    await updateClient(client.id, { name, email, phone, notes });
    setEditing(false);
  };

  return (
    <div className="space-y-6 p-4 md:p-6">
      <div className="page-head glass-head flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" onClick={() => navigate("/clients")}>
          <ArrowLeftIcon className="mr-1 h-4 w-4" /> Back
        </Button>
        <h1 className="min-w-0 flex-1 text-[1.65rem] font-medium leading-tight tracking-tight">{client.name}</h1>
        <div className="flex w-full gap-2 sm:w-auto">
          <Button size="sm" className="flex-1 sm:flex-none" onClick={() => setShowCreate(true)}>
            <PlusIcon className="mr-1 h-3.5 w-3.5" /> Book appointment
          </Button>
          <RowMenu
            label={`More for ${client.name}`} className="-my-1"
            actions={[{ label: "Delete client", destructive: true, onSelect: () => ask({
              title: `Delete ${client.name} for good?`,
              text: appointments.length > 0
                ? `${client.name} and their ${appointments.length} ${appointments.length === 1 ? "booking" : "bookings"} are removed. Payments you took stay in your reports. You cannot undo this.`
                : `${client.name} is removed. You cannot undo this.`,
              action: `Delete ${client.name}`, typeToConfirm: client.name,
              run: () => deleteClient(client.id),
            }) }]}
          />
        </div>
      </div>
      {sheet}

      {showCreate && (
        <CreateAppointment
          defaultClientId={client.id}
          onClose={() => setShowCreate(false)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Details</CardTitle>
            {!editing ? (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            ) : (
              <Button size="sm" onClick={handleSave}><CheckIcon className="mr-1 h-3.5 w-3.5" /> Save</Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {editing ? (
              <>
                <div className="space-y-1.5"><Label>Name</Label><Input value={name} onChange={(e) => setName((e.target as HTMLInputElement).value)} /></div>
                <div className="space-y-1.5"><Label>Email</Label><Input value={email} onChange={(e) => setEmail((e.target as HTMLInputElement).value)} /></div>
                <div className="space-y-1.5"><Label>Phone</Label><Input value={phone} onChange={(e) => setPhone((e.target as HTMLInputElement).value)} /></div>
                <div className="space-y-1.5"><Label>Notes</Label><Textarea rows={3} value={notes} onChange={(e) => setNotes((e.target as HTMLTextAreaElement).value)} /></div>
              </>
            ) : (
              <>
                {client.email && (
                  <div className="flex items-center gap-2 text-sm">
                    <EnvelopeIcon className="h-3.5 w-3.5 text-muted-foreground" />
                    {client.email}
                  </div>
                )}
                {client.phone && (
                  <div className="flex items-center gap-2 text-sm">
                    <PhoneIcon className="h-3.5 w-3.5 text-muted-foreground" />
                    {client.phone}
                  </div>
                )}
                {client.notes && <p className="text-sm text-muted-foreground">{client.notes}</p>}
                <p className="text-xs text-muted-foreground">Client since {new Date(client.created_at).toLocaleDateString()}</p>
              </>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Appointment History</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="divide-y lg:hidden">
              {appointments.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">No appointments yet</p>}
              {appointments.map((apt) => (
                <button
                  key={apt.id}
                  type="button"
                  className="w-full p-4 text-left transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  onClick={() => navigate(`/appointments/${apt.id}`)}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-muted-foreground">{friendlyDate(apt.scheduled_date)}, {formatClock(apt.start_time)}</p>
                      <p className="font-medium">{apt.service_names || "—"}</p>
                      {apt.latest_note && <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">{apt.latest_note}</p>}
                    </div>
                    <StatusBadge status={apt.status} />
                  </div>
                  <div className="mt-3 flex items-center justify-between text-sm">
                    <span className="flex items-center gap-1.5">
                      {apt.staff_name && <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: apt.staff_color || DEFAULT_STAFF_COLOR }} />}
                      <span>{apt.staff_name || "—"}</span>
                    </span>
                    <span className="font-medium">${apt.total_price.toFixed(2)}</span>
                  </div>
                </button>
              ))}
            </div>
            <div className="hidden lg:block">
              <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Visit</TableHead>
                  <TableHead>Staff</TableHead>
                  <TableHead className="w-24">Status</TableHead>
                  <TableHead className="w-20 text-right">Price</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {appointments.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No appointments yet</TableCell></TableRow>
                )}
                {appointments.map((apt) => (
                  <TableRow key={apt.id} className="cursor-pointer" onClick={() => navigate(`/appointments/${apt.id}`)}>
                    <TableCell className="min-w-52">
                      <p className="text-xs text-muted-foreground">{friendlyDate(apt.scheduled_date)}, {formatClock(apt.start_time)}</p>
                      <p className="font-medium">{apt.service_names || "—"}</p>
                      {apt.latest_note && <p className="mt-1 line-clamp-2 max-w-md text-xs text-muted-foreground">{apt.latest_note}</p>}
                    </TableCell>
                    <TableCell>
                      <span className="flex items-center gap-1.5">
                        {apt.staff_name && <span className="inline-block h-2 w-2 rounded-full" style={{ backgroundColor: apt.staff_color || DEFAULT_STAFF_COLOR }} />}
                        <span className="text-sm">{apt.staff_name || "—"}</span>
                      </span>
                    </TableCell>
                    <TableCell><StatusBadge status={apt.status} /></TableCell>
                    <TableCell className="text-right">${apt.total_price.toFixed(2)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
