import { lazy, Suspense, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Details, entry, type Row } from "./activities";
import { Button } from "./components/ui/button";
import {
  activityClock,
  dueFrom,
  elapsedDays,
  recordedDeadline,
} from "./lib/activity-clock";
import { api, type User } from "./lib/api";

type Queue = { pass: Row[]; cota: Row[]; studies: Row[]; memos: Row[] };
type Stage = "pass" | "cota" | "sis-fs" | "memos";
const summaryViews = [
  { id: "sis-fs", label: "SIS" },
  { id: "cota", label: "COTA" },
  { id: "memos", label: "Memo" },
] as const;
const stages = [
  { key: "pass", stage: "pass", label: "OTCA / PASS" },
  { key: "cota", stage: "cota", label: "COTA" },
  { key: "studies", stage: "sis-fs", label: "SIS / FS" },
  { key: "memos", stage: "memos", label: "Memo" },
] as const;
const counts = [
  { key: "open", label: "Open assignments" },
  { key: "soon", label: "Due soon" },
  { key: "overdue", label: "Overdue" },
  { key: "review", label: "Under review" },
  { key: "approval", label: "Pending approval" },
  { key: "closed", label: "Completed or closed" },
] as const;
type Filter = (typeof counts)[number]["key"];
const pageSize = 8;
const lanes = [
  { key: "queued", label: "Queued" },
  { key: "progress", label: "In progress" },
  { key: "review", label: "Under review" },
  { key: "approval", label: "Pending approval" },
  { key: "closed", label: "Completed / closed" },
] as const;
type Lane = (typeof lanes)[number]["key"];
const QueueEditor = lazy(() => import("./work-queue").then(({ QueueEditor }) => ({ default: QueueEditor })));
const dateFormat = new Intl.DateTimeFormat("en-PH", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const dateField = (row: Row, key: string) =>
  typeof row[key] === "string" ? row[key] : null;
const closed = /^(completed|closed ticket|closed|cancelled|exempted)$/i;

function assignment(row: Row, stage: Stage, label: string, today: string) {
  const item = entry(
    row,
    stage === "pass" || stage === "cota" ? "otca" : stage,
  );
  const status = (stage === "pass" ? row.status : item.status)?.trim() ?? "";
  const finished = Boolean(
    closed.test(status) ||
    (stage !== "pass" && item.release && item.release.slice(0, 10) <= today)
  );
  const clock = activityClock(
    item.kind,
    item.start,
    item.release,
    today,
    finished,
    item.stop,
    item.resume,
  );
  const due =
    stage === "pass"
      ? dateField(row, "activePassDeadline")
      : dueFrom(item.start, clock.limit, item.stop, item.resume, today);
  const deadline =
    stage === "pass" ? recordedDeadline(due, today, finished) : clock;
  const paused = !finished && (deadline.label === "Paused" || deadline.label === "Stop Time");
  const review = !finished && !paused && /^under review$/i.test(status);
  const approval = !finished && !paused && /^pending approval$/i.test(status);
  const reviewDate =
    stage === "pass"
      ? null
      : dateField(
          row,
          stage === "cota"
            ? approval
              ? "cotaDashUploadingDate"
              : "cotaSubmissionDateForReview"
            : stage === "sis-fs"
              ? approval
                ? "sisDashUploadingDate"
                : "sisSubmissionDateForReview"
              : approval
                ? "dateUploadedToDash"
                : "dateSubmissionForReview",
        );
  const flags = {
    open: !finished,
    soon: !finished && (deadline.label === "Due soon" || deadline.label === "Due today"),
    overdue: !finished && deadline.label === "Overdue",
    review,
    approval,
    closed: finished,
  };
  const start = stage === "pass" ? dateField(row, "applicationDate") : item.start;
  const queued = /^queued\b/i.test(status) || (start ? start.slice(0, 10) > today : !/^ongoing\b/i.test(status));
  const lane: Lane = finished ? "closed" : paused ? "progress" : review ? "review" : approval ? "approval" : queued ? "queued" : "progress";
  const next = finished ? null : paused
    ? "Resume when ready"
    : review || approval
      ? approval
        ? "Approve submission"
        : "Review submission"
      : flags.overdue
        ? "Check overdue assignment"
        : stage === "pass"
          ? due
            ? "Check PASS progress"
            : "Set PASS deadline"
          : item.start
            ? "Update progress"
            : "Record start date";
  return {
    item,
    stage,
    label,
    status,
    due,
    deadline,
    limit: stage === "pass" ? null : clock.limit,
    flags,
    lane,
    paused,
    elapsed: stage === "pass" ? elapsedDays(start, finished ? null : today) : clock.days,
    next,
    waitingDays: review || approval ? elapsedDays(reviewDate, today) : null,
  };
}

function ActivitySummary({ label, rows, section }: {
  label: string;
  rows: ReturnType<typeof assignment>[];
  section: string;
}) {
  type Totals = { counts: Map<string, number>; total: number };
  const totals = (): Totals => ({ counts: new Map(), total: 0 });
  function increment(target: Totals, status: string) {
    target.counts.set(status, (target.counts.get(status) ?? 0) + 1);
    target.total++;
  }
  const grandTotal = totals();
  const sections = new Map<string, Totals & { engineers: Map<string, Totals & { name: string }> }>();
  for (const row of rows) {
    const engineer = row.item.engineer;
    const name = engineer?.name || "Unassigned";
    const groups = [...new Set(engineer?.group ?? [])].sort();
    const group = section || groups.join(" / ") || "No section";
    const key = engineer?.id ?? name;
    let status = row.paused ? row.deadline.label : row.status || "Not recorded";
    if (row.stage === "sis-fs") {
      if (/^(completed|transmitted to rra)$/i.test(row.status)) {
        status = row.item.release || /^transmitted to rra$/i.test(row.status)
          ? "Transmitted to RRA"
          : "Completed";
      } else if (/^queued(?: sis)?$/i.test(row.status)) {
        status = "Queued";
      } else if (row.paused || /^(ongoing(?: sis| assessment)?|under review|pending approval)$/i.test(row.status)) {
        status = "Ongoing";
      }
    }
    const groupTotals = sections.get(group) ?? { ...totals(), engineers: new Map() };
    const engineerTotals = groupTotals.engineers.get(key) ?? { ...totals(), name };
    increment(grandTotal, status);
    increment(groupTotals, status);
    increment(engineerTotals, status);
    groupTotals.engineers.set(key, engineerTotals);
    sections.set(group, groupTotals);
  }
  const standardStatuses = label === "SIS" ? ["Completed", "Transmitted to RRA", "Ongoing", "Queued"] : [];
  const statuses = [
    ...standardStatuses,
    ...[...grandTotal.counts.keys()]
      .filter(status => !standardStatuses.includes(status))
      .sort((a, b) => a.localeCompare(b)),
  ];
  const cells = (value: Totals) => (
    <>
      {statuses.map(status => <td key={status}>{value.counts.get(status) ?? 0}</td>)}
      <td>{value.total}</td>
    </>
  );
  return (
    <div className="workload-report" role="region" aria-label={label + " summary"} tabIndex={0}>
      <table>
        <caption className="sr-only">{label} by section and engineer</caption>
        <thead><tr>
          <th scope="col">Section / Engineer</th>
          {statuses.map(status => <th key={status} scope="col">{status}</th>)}
          <th scope="col">Total</th>
        </tr></thead>
        {[...sections.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([group, value]) => (
          <tbody key={group}>
            <tr className="workload-report-subtotal"><th scope="row">{group}</th>{cells(value)}</tr>
            {[...value.engineers.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([key, engineer]) => (
              <tr key={key}><th className="workload-report-engineer" scope="row">{engineer.name}</th>{cells(engineer)}</tr>
            ))}
          </tbody>
        ))}
        <tfoot><tr><th scope="row">Total</th>{cells(grandTotal)}</tr></tfoot>
      </table>
    </div>
  );
}

export function WorkloadAttention({
  user,
  today,
  engineerId,
  personnelId,
  overviewContainer,
  summaryContainer,
}: {
  user: User;
  today: string;
  engineerId?: string;
  personnelId?: string;
  overviewContainer: HTMLDivElement | null;
  summaryContainer: HTMLDivElement | null;
}) {
  const [filter, setFilter] = useState<Filter | null>(null);
  const [search, setSearch] = useState("");
  const [activityType, setActivityType] = useState<Stage | "">("");
  const [view, setView] = useState<(typeof summaryViews)[number]>(summaryViews[0]);
  const [section, setSection] = useState("");
  const [visible, setVisible] = useState<Partial<Record<Lane, number>>>({});
  const [selection, setSelection] = useState<{ id: string; stage: Stage; edit: boolean } | null>(null);
  const params = new URLSearchParams();
  if (section) params.set("section", section);
  if (engineerId) params.set("engineerId", engineerId);
  if (personnelId) params.set("personnelId", personnelId);
  const queue = useQuery({
    queryKey: ["workload-attention", user.id, params.toString()],
    queryFn: ({ signal }) =>
      api<Queue>(
        "/workload/attention" + (params.size ? "?" + params : ""),
        { signal },
      ),
    refetchInterval: 30_000,
  });
  const assignments = stages.flatMap(({ key, stage, label }) =>
    (queue.data?.[key] ?? []).map(row => assignment(row, stage, label, today)),
  );
  const selected = selection
    ? assignments.find(row => row.item.id === selection.id && row.stage === selection.stage)
    : undefined;
  const editRecord = useQuery({
    queryKey: ["work-queue", user.id, selection?.stage, selection?.id],
    queryFn: async ({ signal }) => {
      const records = await api<Row[]>(
        "/work-queue/" + selection!.stage + "?" + new URLSearchParams({ record: selection!.id }),
        { signal },
      );
      return records[0] ?? null;
    },
    enabled: Boolean(selection?.edit && selected && user.role === "ENGINEER"),
  });
  const selectedItem = selected && {
    ...selected.item,
    status: selected.status || null,
    milestones: selected.stage === "pass" ? selected.item.milestones.slice(0, 2)
      : selected.stage === "cota" ? selected.item.milestones.slice(2) : selected.item.milestones,
  };
  function openCard(trigger: HTMLElement, id: string, stage: Stage, edit = false) {
    document.querySelector("[data-active-work]")?.removeAttribute("data-active-work");
    trigger.setAttribute("data-active-work", "");
    setSelection({ id, stage, edit });
  }
  const searchTerm = search.trim().toLowerCase();
  const matchingType = assignments.filter(row => !activityType || row.stage === activityType);
  const rows = matchingType.filter(({ item, flags, label, status }) =>
    (!filter || flags[filter]) && (!searchTerm || [
      item.reference,
      item.engineer?.name,
      label,
      status,
      ...(item.plants ?? []).map(({ target }) => target.name),
    ].some(value => value?.toLowerCase().includes(searchTerm))),
  );
  const urgency = (row: (typeof rows)[number]) =>
    row.flags.overdue
      ? 0
      : row.flags.soon
        ? 1
        : row.flags.review || row.flags.approval
          ? 2
          : row.paused
            ? 3
            : 4;
  rows.sort(
    (a, b) =>
      (filter === "review" || filter === "approval"
        ? (b.waitingDays ?? -1) - (a.waitingDays ?? -1)
        : urgency(a) - urgency(b)) ||
      (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
      a.item.reference.localeCompare(b.item.reference) ||
      a.item.id.localeCompare(b.item.id),
  );
  return (
    <section
      className="work-card workload-attention"
      aria-label="Workload dashboard"
      aria-busy={queue.isPending}
    >
      {overviewContainer && createPortal(
        <section className="work-card workload-overview" aria-label="Assignment overview" aria-busy={queue.isPending}>
          <div className="workload-section-heading">
            <h2>
              {user.role === "ENGINEER" ? "My workload" : engineerId || personnelId ? "Engineer workload dashboard" : "Assignment overview"}
            </h2>
            {user.role === "MANAGER" && !engineerId && !personnelId && (
              <select
                aria-label="Workload section"
                value={section}
                onChange={(event) => {
                  setSection(event.target.value);
                  setVisible({});
                }}
              >
                <option value="">All sections</option>
                <option>Section 1</option>
                <option>Section 2</option>
              </select>
            )}
          </div>
          <div
            className="workload-counts"
            role="group"
            aria-label="Assignment filters"
          >
            {counts.map(({ key, label }) => (
              <button
                type="button"
                key={key}
                aria-pressed={filter === key}
                disabled={!queue.data}
                onClick={() => {
                  setFilter(filter === key ? null : key);
                  setVisible({});
                }}
              >
                <span>{label}</span>
                <strong>
                  {queue.data
                    ? matchingType.filter((row) => row.flags[key]).length
                    : "—"}
                </strong>
              </button>
            ))}
          </div>
        </section>,
        overviewContainer,
      )}
      {summaryContainer && createPortal(
        <section className="work-card" aria-label="Activity summaries">
          <div className="workload-section-heading"><h2>Activity summaries</h2></div>
          <div className="workload-summary-views" role="group" aria-label="Activity summary type">
            {summaryViews.map(option => (
              <Button key={option.id} disabled={!queue.isSuccess} aria-pressed={view.id === option.id}
                onClick={() => setView(option)}>
                {option.label}
              </Button>
            ))}
          </div>
          {queue.isSuccess && (
            <ActivitySummary label={view.label} rows={assignments.filter(row => row.stage === view.id)} section={section} />
          )}
        </section>,
        summaryContainer,
      )}
      <div className="workload-section-heading workload-attention-heading">
        <div className="workload-board-title">
        <h3>Assignment board</h3>
        <div className="queue-tabs workload-activity-types" role="group" aria-label="Activity type">
          {([{ stage: "", label: "All" }, ...stages] as const).map(({ stage, label }) => (
            <Button key={stage} aria-pressed={activityType === stage} onClick={() => {
              setActivityType(stage);
              setVisible({});
            }}>
              {label}
            </Button>
          ))}
        </div>
        </div>
        <label className="directory-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            aria-label="Search assignments"
            placeholder="Search assignments"
            value={search}
            onChange={event => {
              setSearch(event.target.value);
              setVisible({});
            }}
          />
        </label>
      </div>
      {queue.isPending ? (
        <p className="work-empty" role="status">
          Loading assignments…
        </p>
      ) : queue.isError ? (
        <div className="work-empty" role="alert">
          Couldn’t load workload counts.
          <Button onClick={() => void queue.refetch()}>Try again</Button>
        </div>
      ) : (searchTerm || activityType) && !rows.length ? (
        <p className="work-empty" role="status">No assignments match your filters.</p>
      ) : (
        <div className="workload-board" role="region" aria-label="Assignment board" tabIndex={0}>
          {lanes.map(({ key, label }) => {
            const cards = rows.filter(row => row.lane === key);
            const limit = visible[key] ?? pageSize;
            return (
              <section key={key} className="workload-lane" aria-labelledby={`workload-lane-${key}`}>
                <header className="workload-lane-heading">
                  <h4 id={`workload-lane-${key}`}>{label}</h4>
                  <span>{cards.length}</span>
                </header>
                {cards.length ? (
                  <ul className="workload-lane-cards">
                    {cards.slice(0, limit).map(row => {
                      const { item, stage } = row;
                      const plants = (item.plants ?? []).map(link => link.target.name).filter(Boolean);
                      return (
                        <li key={stage + item.id} className="workload-task">
                          <span className="workload-task-stage">{row.label}</span>
                          <button type="button" className="work-record"
                            onClick={event => openCard(event.currentTarget, item.id, stage)}>
                            {item.reference}
                          </button>
                          {!!plants.length && <small>{plants.join(" · ")}</small>}
                          {user.role !== "ENGINEER" && <small>{item.engineer?.name || "Unassigned"}</small>}
                          <div className="workload-task-status">
                            <span>{row.status || "Status unrecorded"}</span>
                            {!row.flags.closed && (
                              <span className={row.paused ? "workload-paused-badge" : "workload-deadline " + row.deadline.tone}>
                                {row.deadline.label}
                              </span>
                            )}
                          </div>
                          <dl className="workload-task-metrics">
                            <div><dt>Days elapsed</dt><dd>{row.elapsed ?? "—"}</dd></div>
                            <div><dt>Due</dt><dd>{row.due ? dateFormat.format(new Date(row.due)) : "—"}</dd></div>
                          </dl>
                          {(row.next || user.role === "ENGINEER") && (
                            <footer>
                              {row.next && <small>{row.next}{row.waitingDays != null && ` · ${row.waitingDays} days waiting`}</small>}
                              {user.role === "ENGINEER" && (
                                <button type="button" className="workload-task-edit" aria-label={"Edit " + item.reference}
                                  onClick={event => openCard(event.currentTarget, item.id, stage, true)}>Edit</button>
                              )}
                            </footer>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="workload-lane-empty">No assignments</p>}
                {limit < cards.length && (
                  <Button className="workload-lane-more" onClick={() => setVisible({ ...visible, [key]: limit + pageSize })}>
                    Show more
                  </Button>
                )}
              </section>
            );
          })}
        </div>
      )}
      {selected && selectedItem && (selection?.edit && user.role === "ENGINEER" && editRecord.data ? (
        <Suspense fallback={<p className="work-empty" role="status">Loading activity editor…</p>}>
          <QueueEditor
            state={{ stage: selected.stage, row: editRecord.data }}
            user={user}
            close={() => setSelection(null)}
            onSaved={() => setSelection(current => current && { ...current, edit: false })}
          />
        </Suspense>
      ) : (
        <Details
          key={selected.stage + selected.item.id}
          row={selectedItem}
          description={selected.label + " record"}
          clock={{ ...selected.deadline, days: selected.elapsed, limit: selected.limit }}
          close={() => setSelection(null)}
        >
          {selected.due && <section><h3>Due date</h3><p>{dateFormat.format(new Date(selected.due))}</p></section>}
          {selection?.edit && editRecord.isPending && <p role="status">Loading activity editor…</p>}
          {selection?.edit && (editRecord.isError || editRecord.data === null) && (
            <p role="alert">Couldn’t load the activity for editing. <Button onClick={() => void editRecord.refetch()}>Try again</Button></p>
          )}
        </Details>
      ))}
    </section>
  );
}
