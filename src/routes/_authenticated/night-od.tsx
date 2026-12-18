import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader, StatusBadge } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/lib/auth";
import { liberiaDate, liberiaDateOnly, liberiaDateTime } from "@/lib/time";
import {
  NIGHT_OD_ROSTER_ROLES, assignNightOd, canSubmitNightOd, daysUntil, myNightOdOptions, nightOdOfficersOptions, nightOdRecipientOptions,
  nightOdReportsOptions, nightOdRosterOptions, platoonCounts, refreshNightOd, removeNightOd, submitNightOd, totalElementFor,
  type NightOdDuty, type NightOdReport,
} from "@/lib/night-od";

export const Route = createFileRoute("/_authenticated/night-od")({
  head: () => ({
    meta: [
      { title: "Night OD Report — LNPATS ERP" },
      { name: "description", content: "Night On Duty roster and recruit head count reports submitted to the Assistant Commissioner for Administration (A-6)." },
      { property: "og:title", content: "Night OD Report — LNPATS ERP" },
      { property: "og:description", content: "Night On Duty roster and recruit head count reports submitted to the Assistant Commissioner for Administration (A-6)." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: NightOd,
});

const day = (date: string) => liberiaDateOnly(`${date}T00:00:00Z`);
const message = (e: unknown) => (e instanceof Error ? e.message : "The action could not be completed");

function dutyStatus(d: NightOdDuty, today: string, reported: boolean) {
  const days = daysUntil(d.duty_date, today);
  if (reported) return "Report submitted";
  if (days === 0) return "On duty today";
  if (days === -1) return "Report due";
  if (days < 0) return "No report";
  return days === 1 ? "Tomorrow" : `In ${days} days`;
}

function NightOd() {
  const { session, hasAny } = useAuth();
  const today = liberiaDate();
  const isHr = hasAny([...NIGHT_OD_ROSTER_ROLES]);
  const mine = useQuery({ ...myNightOdOptions(session?.user.id ?? ""), enabled: !!session });
  const recipient = useQuery({ ...nightOdRecipientOptions, enabled: !!session });
  const isA6 = recipient.data === true;
  const [filling, setFilling] = useState<NightOdDuty | null>(null);
  const [viewing, setViewing] = useState<NightOdReport | null>(null);

  if (mine.error) return <p role="alert">Your Night OD duties could not be loaded.</p>;
  if (!mine.data) return <p>Loading Night OD…</p>;
  const myReports = new Map(mine.data.reports.map(r => [r.roster_id, r]));

  return (
    <div className="space-y-8">
      <PageHeader title="Night OD Report" subtitle="Night On Duty head count of recruits, submitted to the Assistant Commissioner for Administration (A-6)" />

      <section>
        <h2 className="font-semibold mb-3">My Night OD duties</h2>
        {!mine.data.duties.length && <p className="text-sm text-muted-foreground">You have not been selected for Night OD duty.</p>}
        {mine.data.duties.length > 0 && (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader><TableRow><TableHead>Duty date</TableHead><TableHead>Status</TableHead><TableHead>Note</TableHead><TableHead className="text-right">Report</TableHead></TableRow></TableHeader>
              <TableBody>
                {mine.data.duties.map(d => {
                  const report = myReports.get(d.id);
                  return (
                    <TableRow key={d.id}>
                      <TableCell className="font-medium">{day(d.duty_date)}</TableCell>
                      <TableCell><StatusBadge value={dutyStatus(d, today, !!report)} /></TableCell>
                      <TableCell className="text-muted-foreground">{d.notes ?? "—"}</TableCell>
                      <TableCell className="text-right">
                        {report ? <Button size="sm" variant="outline" onClick={() => setViewing(report)}>View report</Button>
                          : canSubmitNightOd(d.duty_date, today, false) ? <Button size="sm" onClick={() => setFilling(d)}>Fill report</Button>
                          : <span className="text-xs text-muted-foreground">{d.duty_date > today ? "Opens on the duty date" : "Closed"}</span>}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      {(isHr || isA6) && <Roster canEdit={isHr} showReports={isA6} today={today} onView={setViewing} />}

      {filling && <ReportForm duty={filling} onClose={() => setFilling(null)} />}
      {viewing && <ReportView report={viewing} onClose={() => setViewing(null)} />}
    </div>
  );
}

function Roster({ canEdit, showReports, today, onView }: { canEdit: boolean; showReports: boolean; today: string; onView: (r: NightOdReport) => void }) {
  const qc = useQueryClient();
  const roster = useQuery(nightOdRosterOptions);
  const reports = useQuery({ ...nightOdReportsOptions, enabled: showReports });
  const officers = useQuery({ ...nightOdOfficersOptions, enabled: canEdit });
  const [busy, setBusy] = useState(false);
  const byDuty = new Map((reports.data ?? []).map(r => [r.roster_id, r]));

  const assign = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    setBusy(true);
    try {
      await assignNightOd(String(f.get("officer") ?? ""), String(f.get("date") ?? ""), String(f.get("notes") ?? ""));
      toast.success("Officer added to the Night OD roster and notified");
      form.reset();
      await refreshNightOd(qc);
    } catch (err) { toast.error(message(err)); } finally { setBusy(false); }
  };
  const remove = async (d: NightOdDuty) => {
    if (!window.confirm(`Remove ${d.officer_name} from Night OD on ${day(d.duty_date)}?`)) return;
    try { await removeNightOd(d.id); toast.success("Removed from the Night OD roster"); await refreshNightOd(qc); } catch (err) { toast.error(message(err)); }
  };

  return (
    <section id="night-od-roster" className="scroll-mt-6">
      <h2 className="font-semibold mb-1">Night OD Schedule &amp; Review</h2>
      <p className="text-sm text-muted-foreground mb-3">Review assigned officers, duty dates and report submission status. HR manages the schedule; report contents remain available only to the reporting officer and A-6.</p>
      <p className="text-sm text-muted-foreground mb-3">{canEdit ? "Select the officer and the night they will work as Night OD. The officer is notified at once." : "Officers selected by Human Resource, with the reports they submitted."}</p>
      {canEdit && (
        <form onSubmit={assign} className="grid gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,2fr)_auto] items-end border-y py-4 mb-4">
          <div className="space-y-1"><Label htmlFor="night-od-officer">Officer</Label>
            <select id="night-od-officer" name="officer" required defaultValue="" className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm">
              <option value="" disabled>{officers.data ? "Select officer" : "Loading officers…"}</option>
              {(officers.data ?? []).map(o => <option key={o.id} value={o.id} disabled={!o.user_id}>{o.full_name}{o.rank ? ` — ${o.rank}` : ""}{o.user_id ? "" : " (no account)"}</option>)}
            </select>
          </div>
          <div className="space-y-1"><Label htmlFor="night-od-date">Duty date</Label><Input id="night-od-date" name="date" type="date" min={today} required /></div>
          <div className="space-y-1"><Label htmlFor="night-od-notes">Note (optional)</Label><Input id="night-od-notes" name="notes" maxLength={200} /></div>
          <Button type="submit" disabled={busy}>Add to roster</Button>
        </form>
      )}
      {roster.error && <p role="alert">The roster could not be loaded.</p>}
      {roster.data && !roster.data.length && <p className="text-sm text-muted-foreground">No officer has been selected yet.</p>}
      {roster.data && roster.data.length > 0 && (
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Duty date</TableHead><TableHead>Officer</TableHead><TableHead>Rank</TableHead><TableHead>Note</TableHead>{showReports && <TableHead>Head count</TableHead>}<TableHead className="text-right">Action</TableHead></TableRow></TableHeader>
            <TableBody>
              {roster.data.map(d => {
                const report = byDuty.get(d.id);
                return (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium whitespace-nowrap">{day(d.duty_date)}{d.duty_date === today && <span className="ml-2 text-xs text-success">Tonight</span>}</TableCell>
                    <TableCell>{d.officer_name}</TableCell>
                    <TableCell>{d.officer_rank ?? "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{d.notes ?? "—"}</TableCell>
                    {showReports && <TableCell>{report ? `${report.total_male} male · ${report.total_female} female · ${report.total_sick_call} sick call · ${report.total_on_pass} on pass` : <span className="text-muted-foreground">{d.duty_date < today ? "No report" : "Awaiting"}</span>}</TableCell>}
                    <TableCell className="text-right whitespace-nowrap">
                      {report && <Button size="sm" variant="outline" onClick={() => onView(report)}>View report</Button>}
                      {!report && d.reported && <span className="text-xs text-muted-foreground">Report submitted</span>}
                      {canEdit && !report && !d.reported && d.duty_date >= today && <Button size="sm" variant="ghost" onClick={() => void remove(d)}>Remove</Button>}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

type Row = { platoon: string; male: string; female: string; sick_call: string; on_pass: string; dismissed: string };
const EMPTY: Row = { platoon: "", male: "", female: "", sick_call: "", on_pass: "", dismissed: "" };
const COUNTS = [["total_element", "Total Element"], ["dismissed", "Dismissed"], ["male", "Male"], ["female", "Female"], ["sick_call", "Sick call"], ["on_pass", "On pass"]] as const;

function ReportForm({ duty, onClose }: { duty: NightOdDuty; onClose: () => void }) {
  const qc = useQueryClient();
  const [rows, setRows] = useState<Row[]>([{ ...EMPTY }]);
  const [incidents, setIncidents] = useState("");
  const [noIncident, setNoIncident] = useState(false);
  const [remarks, setRemarks] = useState("");
  const [sickResponse, setSickResponse] = useState("");
  const [incidentResponse, setIncidentResponse] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (i: number, key: keyof Row, value: string) => setRows(rs => rs.map((r, n) => (n === i ? { ...r, [key]: value } : r)));
  const total = (key: (typeof COUNTS)[number][0]) => rows.reduce((s, r) => s + (key === "total_element" ? totalElementFor(r.male, r.female) : (Number(r[key]) || 0)), 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await submitNightOd(duty.id, {
        platoons: rows.map(r => ({ platoon: r.platoon.trim(), male: Number(r.male), female: Number(r.female), sick_call: Number(r.sick_call), on_pass: Number(r.on_pass), total_element: totalElementFor(r.male, r.female), dismissed: Number(r.dismissed) })),
        sick_call_response: sickResponse.trim(),
        incidents: noIncident ? "No incident" : incidents.trim(),
        incident_response: noIncident ? "" : incidentResponse.trim(),
        remarks: remarks.trim(),
      });
      toast.success("Night OD report submitted to A-6");
      await refreshNightOd(qc);
      onClose();
    } catch (err) { toast.error(message(err)); } finally { setBusy(false); }
  };

  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-5xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Night OD report — {day(duty.duty_date)}</DialogTitle>
          <DialogDescription>Recruit head count by platoon. Total Element is calculated automatically as Male + Female. Once submitted, the report goes to A-6 and cannot be changed.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-5">
          <div className="space-y-3">
            {rows.map((r, i) => (
              <fieldset key={i} className="grid grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(6,minmax(0,1fr))_auto] gap-2 items-end border-b pb-3">
                <legend className="sr-only">Platoon {i + 1}</legend>
                <div className="space-y-1 col-span-2 sm:col-span-1"><Label htmlFor={`platoon-${i}`}>Platoon</Label><Input id={`platoon-${i}`} value={r.platoon} onChange={e => set(i, "platoon", e.target.value)} placeholder="e.g. Platoon 1" maxLength={60} required /></div>
                {COUNTS.map(([key, label]) => (
                  <div key={key} className="space-y-1"><Label htmlFor={`${key}-${i}`}>{label}</Label><Input id={`${key}-${i}`} type="number" inputMode="numeric" min={0} step={1} value={key === "total_element" ? totalElementFor(r.male, r.female) : r[key]} readOnly={key === "total_element"} max={key === "total_element" ? 199998 : 99999} onChange={e => { if (key !== "total_element") set(i, key, e.target.value); }} required={key !== "total_element"} /></div>
                ))}
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove platoon ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rs => rs.filter((_, n) => n !== i))}><Trash2 className="h-4 w-4" /></Button>
              </fieldset>
            ))}
            <Button type="button" variant="outline" size="sm" onClick={() => setRows(rs => [...rs, { ...EMPTY }])}><Plus className="h-4 w-4" />Add platoon</Button>
          </div>
          <dl className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 border-y py-3 text-sm">
            <div><dt className="text-muted-foreground">Total recruits</dt><dd className="text-xl font-semibold">{total("male") + total("female")}</dd></div>
            {COUNTS.map(([key, label]) => <div key={key}><dt className="text-muted-foreground">{label}</dt><dd className="text-xl font-semibold">{total(key)}</dd></div>)}
          </dl>
          <div className="space-y-1">
            <Label htmlFor="night-od-sick-response">Sick call response{total("sick_call") > 0 ? "" : " (if any)"}</Label>
            <Textarea id="night-od-sick-response" value={sickResponse} onChange={e => setSickResponse(e.target.value)} required={total("sick_call") > 0} rows={2} placeholder="What was done for the recruits on sick call, e.g. taken to the clinic, given medication, referred to hospital." />
          </div>
          <div className="space-y-2">
            <Label htmlFor="night-od-incidents">Incidents</Label>
            <Textarea id="night-od-incidents" value={noIncident ? "" : incidents} onChange={e => setIncidents(e.target.value)} disabled={noIncident} required={!noIncident} rows={4} placeholder="Describe any incident during the night: what happened, when and who was involved." />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={noIncident} onChange={e => setNoIncident(e.target.checked)} />No incident during the night</label>
          </div>
          {!noIncident && <div className="space-y-1"><Label htmlFor="night-od-incident-response">Incident response</Label><Textarea id="night-od-incident-response" value={incidentResponse} onChange={e => setIncidentResponse(e.target.value)} required rows={2} placeholder="The action taken for the incident." /></div>}
          <div className="space-y-1"><Label htmlFor="night-od-remarks">Remarks (optional)</Label><Textarea id="night-od-remarks" value={remarks} onChange={e => setRemarks(e.target.value)} rows={2} /></div>
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Submitting…" : "Submit to A-6"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReportView({ report, onClose }: { report: NightOdReport; onClose: () => void }) {
  const platoons = platoonCounts(report.platoons);
  const sum = (key: "total_element" | "dismissed") => platoons.every(p => p[key] !== null) ? platoons.reduce((n, p) => n + (p[key] ?? 0), 0) : "—";
  return (
    <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Night OD report — {day(report.duty_date)}</DialogTitle>
          <DialogDescription>{[report.officer_rank, report.officer_name].filter(Boolean).join(" ")} · submitted {liberiaDateTime(report.submitted_at)}</DialogDescription>
        </DialogHeader>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader><TableRow><TableHead>Platoon</TableHead><TableHead className="text-right">Total Element</TableHead><TableHead className="text-right">Dismissed</TableHead><TableHead className="text-right">Male</TableHead><TableHead className="text-right">Female</TableHead><TableHead className="text-right">Total</TableHead><TableHead className="text-right">Sick call</TableHead><TableHead className="text-right">On pass</TableHead></TableRow></TableHeader>
            <TableBody>
              {platoons.map(p => <TableRow key={p.platoon}><TableCell>{p.platoon}</TableCell><TableCell className="text-right">{p.total_element ?? "—"}</TableCell><TableCell className="text-right">{p.dismissed ?? "—"}</TableCell><TableCell className="text-right">{p.male}</TableCell><TableCell className="text-right">{p.female}</TableCell><TableCell className="text-right">{p.male + p.female}</TableCell><TableCell className="text-right">{p.sick_call}</TableCell><TableCell className="text-right">{p.on_pass}</TableCell></TableRow>)}
              <TableRow className="font-semibold"><TableCell>Total</TableCell><TableCell className="text-right">{sum("total_element")}</TableCell><TableCell className="text-right">{sum("dismissed")}</TableCell><TableCell className="text-right">{report.total_male}</TableCell><TableCell className="text-right">{report.total_female}</TableCell><TableCell className="text-right">{report.total_male + report.total_female}</TableCell><TableCell className="text-right">{report.total_sick_call}</TableCell><TableCell className="text-right">{report.total_on_pass}</TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
        <div className="space-y-3 text-sm">
          {report.sick_call_response && <div><h3 className="font-semibold">Sick call response</h3><p className="whitespace-pre-wrap">{report.sick_call_response}</p></div>}
          <div><h3 className="font-semibold">Incidents</h3><p className="whitespace-pre-wrap">{report.incidents}</p></div>
          {report.incident_response && <div><h3 className="font-semibold">Incident response</h3><p className="whitespace-pre-wrap">{report.incident_response}</p></div>}
          {report.remarks && <div><h3 className="font-semibold">Remarks</h3><p className="whitespace-pre-wrap">{report.remarks}</p></div>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
