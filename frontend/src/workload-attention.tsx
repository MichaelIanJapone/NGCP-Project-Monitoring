import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { entry, type Row } from "./activities";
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
  { key: "review", label: "Waiting for review or approval" },
] as const;
type Filter = (typeof counts)[number]["key"];
const pageSize = 8;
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
  if (
    closed.test(status) ||
    (stage !== "pass" && item.release && item.release.slice(0, 10) <= today)
  )
    return null;
  const clock = activityClock(
    item.kind,
    item.start,
    item.release,
    today,
    false,
    item.stop,
    item.resume,
  );
  const due =
    stage === "pass"
      ? dateField(row, "activePassDeadline")
      : dueFrom(item.start, clock.limit, item.stop, item.resume, today);
  const deadline =
    stage === "pass" ? recordedDeadline(due, today, false) : clock;
  const review = /^(under review|pending approval)$/i.test(status);
  const approval = /^pending approval$/i.test(status);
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
    open: true,
    soon: deadline.label === "Due soon" || deadline.label === "Due today",
    overdue: deadline.label === "Overdue",
    review,
  };
  const paused = deadline.label === "Paused";
  const next = paused
    ? "Resume when ready"
    : review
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
    flags,
    paused,
    next,
    waitingDays: review ? elapsedDays(reviewDate, today) : null,
  };
}

export function WorkloadAttention({
  user,
  today,
}: {
  user: User;
  today: string;
}) {
  const [filter, setFilter] = useState<Filter | null>(null);
  const [section, setSection] = useState("");
  const [page, setPage] = useState(1);
  const queue = useQuery({
    queryKey: ["workload-attention", user.id, section],
    queryFn: ({ signal }) =>
      api<Queue>(
        "/workload/attention" +
          (section ? "?" + new URLSearchParams({ section }) : ""),
        { signal },
      ),
    refetchInterval: 30_000,
  });
  const assignments = stages.flatMap(({ key, stage, label }) =>
    (queue.data?.[key] ?? []).flatMap((row) => {
      const item = assignment(row, stage, label, today);
      return item ? [item] : [];
    }),
  );
  const rows = assignments.filter((row) =>
    filter
      ? row.flags[filter]
      : row.flags.overdue || row.flags.soon || row.flags.review || row.paused,
  );
  const urgency = (row: (typeof rows)[number]) =>
    row.flags.overdue
      ? 0
      : row.flags.soon
        ? 1
        : row.flags.review
          ? 2
          : row.paused
            ? 3
            : 4;
  rows.sort(
    (a, b) =>
      (filter === "review"
        ? (b.waitingDays ?? -1) - (a.waitingDays ?? -1)
        : urgency(a) - urgency(b)) ||
      (a.due ?? "9999").localeCompare(b.due ?? "9999") ||
      a.item.reference.localeCompare(b.item.reference) ||
      a.item.id.localeCompare(b.item.id),
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(rows.length / pageSize)),
  );
  const start = (currentPage - 1) * pageSize;
  const heading =
    counts.find((item) => item.key === filter)?.label ?? "Needs Attention";
  return (
    <section
      className="work-card workload-attention"
      aria-label="Workload dashboard"
      aria-busy={queue.isPending}
    >
      <div className="workload-section-heading">
        <h2>
          {user.role === "ENGINEER" ? "My workload" : "Assignment overview"}
        </h2>
        {user.role === "MANAGER" && (
          <select
            aria-label="Workload section"
            value={section}
            onChange={(event) => {
              setSection(event.target.value);
              setPage(1);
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
              setPage(1);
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
        <h3>{heading}</h3>
        {filter && (
          <Button
            onClick={() => {
              setFilter(null);
              setPage(1);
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
      ) : !rows.length ? (
        <p className="work-empty">
          {filter
            ? "No matching assignments."
            : "No assignments need attention."}
        </p>
      ) : (
        <div className="workload-roster">
          <table>
            <thead>
              <tr>
                <th scope="col">Assignment</th>
                <th scope="col">Engineer</th>
                <th scope="col">Status</th>
                <th scope="col">Due date</th>
                <th scope="col">Next action</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(start, start + pageSize).map((row) => {
                const { item, stage } = row;
                const path =
                  "/activities?" +
                  new URLSearchParams({ tab: stage, record: item.id });
                const plants = (item.plants ?? [])
                  .map((link) => link.target.name)
                  .filter(Boolean);
                return (
                  <tr key={stage + item.id}>
                    <th scope="row">
                      <Link className="work-record" to={path}>
                        {item.reference}
                      </Link>
                      <small>{[row.label, ...plants].join(" · ")}</small>
                    </th>
                    <td>{item.engineer?.name || "Unassigned"}</td>
                    <td>
                      {row.status || "Open"}
                      <small
                        className={"workload-deadline " + row.deadline.tone}
                      >
                        {row.deadline.label}
                      </small>
                    </td>
                    <td>
                      {row.due ? dateFormat.format(new Date(row.due)) : "—"}
                    </td>
                    <td>
                      {row.next}
                      {row.waitingDays !== null && (
                        <small>{row.waitingDays} days waiting</small>
                      )}
                      {user.role === "ENGINEER" && (
                        <small>
                          <Link
                            to={path + "&edit=1"}
                            aria-label={"Edit " + item.reference}
                          >
                            Edit
                          </Link>
                        </small>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > pageSize && (
        <nav className="work-pager" aria-label="Attention pages">
          <span>
            {start + 1}–{Math.min(start + pageSize, rows.length)} of{" "}
            {rows.length}
          </span>
          <Button
            disabled={currentPage === 1}
            onClick={() => setPage(currentPage - 1)}
          >
            Previous
          </Button>
          <Button
            disabled={start + pageSize >= rows.length}
            onClick={() => setPage(currentPage + 1)}
          >
            Next
          </Button>
        </nav>
      )}
    </section>
  );
}
