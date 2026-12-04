import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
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
  const paused = !finished && deadline.label === "Paused";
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

export function WorkloadAttention({
  user,
  today,
  engineerId,
  personnelId,
}: {
  user: User;
  today: string;
  engineerId?: string;
  personnelId?: string;
}) {
  const [filter, setFilter] = useState<Filter | null>(null);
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
  const rows = assignments.filter((row) =>
    !filter || row.flags[filter],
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
                ? assignments.filter((row) => row.flags[key]).length
                : "—"}
            </strong>
          </button>
        ))}
      </div>
      <div className="workload-section-heading workload-attention-heading">
        <h3>Assignment board</h3>
        {filter && (
          <Button
            onClick={() => {
              setFilter(null);
              setVisible({});
            }}
          >
            Clear filter
          </Button>
        )}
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
