import { useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Dialog } from "radix-ui";
import { X } from "lucide-react";
import { api, type User } from "./lib/api";
import { activityClock, type ActivityKind } from "./lib/activity-clock";
import { Button } from "./components/ui/button";
import "./activities.css";

type Context = {
  id: string;
  legacyId: number | null;
  status: string | null;
  engineer?: { name: string | null } | null;
  plants?: { target: { id: string; name: string | null } }[];
};
type Raw = Context & {
  number?: number | null;
  cotaStatus?: string | null;
  fsStatus?: string | null;
  sisCode?: string | null;
  title?: string | null;
};
export type Row = Raw & { [key: string]: unknown };
export type Entry = Row & {
  kind: ActivityKind;
  reference: string;
  start: string | null;
  release: string | null;
  stop: string | null;
  resume: string | null;
  milestones: [string, string | null][];
};
type Event = { id: string; kind: string; occurredAt: string };

const stages = {
  otca: {
    label: "OTCA / PASS / COTA",
    start: "cotaStartDate",
    release: "cotaReleasedDateToRra",
    fields: {
      applicationDate: "OTCA / EVOSS application date",
      activePassDeadline: "Active PASS deadline",
      cotaStartDate: "COTA start date",
      cotaStopDate: "COTA stop date",
      cotaResumeDate: "COTA resume date",
      cotaSubmissionDateForReview: "COTA submission for review",
      cotaDashUploadingDate: "COTA DASH upload",
      cotaReleasedDateToRra: "COTA released to RRA",
    },
  },
  "sis-fs": {
    label: "SIS / FS",
    start: "actualStartDateOfSisEngineer",
    release: "sisReleasedDateToRra",
    fields: {
      targetStartDateInOos: "Target start date in OOS",
      actualStartDateOfSisEngineer: "Actual SIS engineer start date",
      finalSubmissionDateOfQsp: "Final QSP submission",
      sisSubmissionDateForReview: "SIS submission for review",
      sisDashUploadingDate: "SIS DASH upload",
      sisStopDate: "SIS stop date",
      sisResumeDate: "SIS resume date",
      sisReleasedDateToRra: "SIS released to RRA",
    },
  },
  memos: {
    label: "Memo",
    start: "dateStartedByEngineer",
    release: "dateForwardedToRra",
    fields: {
      dateAssigned: "Date assigned",
      dateStartedByEngineer: "Date started by engineer",
      dateSubmissionForReview: "Submission for review",
      dateUploadedToDash: "DASH upload",
      dateForwardedToRra: "Forwarded to RRA",
    },
  },
};
const formatter = new Intl.DateTimeFormat("en-PH", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const date = (value: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? formatter.format(new Date(value))
    : "—";

export function entry(row: Row, kind: ActivityKind): Entry {
  const stage = stages[kind];
  const field = (key: string) =>
    typeof row[key] === "string" ? row[key] : null;
  const reference =
    kind === "otca"
      ? "OTCA " + (row.number ?? row.legacyId ?? "application")
      : kind === "sis-fs"
        ? row.sisCode || "SIS/FS " + (row.legacyId ?? "application")
        : row.title || "Memo " + (row.legacyId ?? "request");
  return {
    ...row,
    kind,
    reference,
    status: kind === "otca" ? (row.cotaStatus ?? null) : row.status,
    start: field(stage.start),
    release: field(stage.release),
    stop: field(kind === "otca" ? "cotaStopDate" : "sisStopDate"),
    resume: field(kind === "otca" ? "cotaResumeDate" : "sisResumeDate"),
    milestones: Object.entries(stage.fields).map(([key, label]) => [
      label,
      field(key),
    ]),
  };
}

type Clock = Omit<ReturnType<typeof activityClock>, "limit"> & {
  limit: number | null;
};
export function Elapsed({ clock }: { clock: Clock }) {
  return (
    <div className="elapsed-clock">
      {clock.days !== null && (
        <strong>
          {clock.days} {clock.days === 1 ? "day" : "days"}
        </strong>
      )}
      <DeadlineStatus clock={clock} />
    </div>
  );
}
export function DeadlineStatus({
  clock,
}: {
  clock: Pick<Clock, "tone" | "label">;
}) {
  return (
    <span className={"clock-status " + clock.tone}>
      <i aria-hidden="true" />
      {clock.label}
    </span>
  );
}
function Pager({
  page,
  more,
  change,
}: {
  page: number;
  more: boolean;
  change: (page: number) => void;
}) {
  if (page === 1 && !more) return null;
  return (
    <div className="work-pager">
      <span>Page {page}</span>
      <Button disabled={page === 1} onClick={() => change(page - 1)}>
        Previous
      </Button>
      <Button disabled={!more} onClick={() => change(page + 1)}>
        Next
      </Button>
    </div>
  );
}

export function Details({
  row,
  user,
  clock,
  close,
  editable = false,
  children,
}: {
  row: Entry;
  user: User;
  clock: Clock;
  close: () => void;
  editable?: boolean;
  children?: ReactNode;
}) {
  const [historyPage, setHistoryPage] = useState(1);
  const path = `/${row.kind}/${row.id}`;
  const cache = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState("");
  const editableKeys = {
    otca: [
      "activePassDeadline",
      "cotaStartDate",
      "cotaSubmissionDateForReview",
    ],
    "sis-fs": [
      "targetStartDateInOos",
      "actualStartDateOfSisEngineer",
      "finalSubmissionDateOfQsp",
      "sisSubmissionDateForReview",
    ],
    memos: ["dateStartedByEngineer", "dateSubmissionForReview"],
  }[row.kind];
  const save = useMutation({
    mutationFn: (body: Record<string, string>) =>
      api(path, { method: "PATCH", body }),
    onSuccess: () => {
      void cache.invalidateQueries({
        predicate: (query) =>
          [
            "workload-projects",
            "workload-attention",
            "activity-queue",
            "activity-events",
            "plant-links",
          ].includes(String(query.queryKey[0])),
      });
      close();
    },
  });
  function submitMilestones(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const changes = Object.fromEntries(
      editableKeys.flatMap((key) => {
        const value = String(form.get(key) ?? "");
        return value && value !== String(row[key] ?? "").slice(0, 10)
          ? [[key, value]]
          : [];
      }),
    );
    if (!Object.keys(changes).length)
      return setFormError("Choose a new milestone date to save.");
    setFormError("");
    save.mutate(changes);
  }
  const events = useQuery({
    queryKey: ["activity-events", user.id, row.kind, row.id, historyPage],
    queryFn: ({ signal }) =>
      api<Event[]>(path + `/events?limit=25&page=${historyPage}`, { signal }),
  });
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !save.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="details activity-details"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLElement>("[data-active-work]")?.focus();
          }}
        >
          <Dialog.Close asChild>
            <Button
              aria-label="Close activity"
              className="close"
              disabled={save.isPending}
            >
              <X size={18} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>{row.reference}</Dialog.Title>
          <Dialog.Description>
            {stages[row.kind].label} record
          </Dialog.Description>
          <div className="activity-summary">
            <span>
              {row.status || "Status not recorded"}
              <small>{row.engineer?.name || "Engineer not recorded"}</small>
              {row.fsStatus && <small>FS status {row.fsStatus}</small>}
            </span>
            <Elapsed clock={clock} />
          </div>
          {!!row.plants?.length && (
            <section>
              <h3>Linked power plants</h3>
              <ul>
                {row.plants.map(({ target }) => (
                  <li key={target.id}>
                    <Link to={"/power-plants?plant=" + target.id}>
                      {target.name || "Unnamed plant"}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {children}
          <section>
            <h3>Recorded milestones</h3>
            <dl>
              {row.milestones.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{date(value)}</dd>
                </div>
              ))}
            </dl>
            {editable && !editing && (
              <Button onClick={() => setEditing(true)}>
                Edit milestone dates
              </Button>
            )}
            {editable && editing && (
              <form className="plant-form" onSubmit={submitMilestones}>
                {editableKeys.map((key) => (
                  <label key={key}>
                    {(stages[row.kind].fields as Record<string, string>)[key]}
                    <input
                      name={key}
                      type="date"
                      defaultValue={String(row[key] ?? "").slice(0, 10)}
                    />
                  </label>
                ))}
                {(formError || save.isError) && (
                  <p className="error" role="alert">
                    {formError || "Couldn’t save these milestone dates."}
                  </p>
                )}
                <div className="plant-form-actions">
                  <Button
                    disabled={save.isPending}
                    onClick={() => {
                      setEditing(false);
                      setFormError("");
                      save.reset();
                    }}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="primary"
                    disabled={save.isPending}
                  >
                    {save.isPending ? "Saving…" : "Save milestone dates"}
                  </Button>
                </div>
              </form>
            )}
          </section>
          <section>
            <h3>Activity history</h3>
            {events.isPending ? (
              <p>Loading history…</p>
            ) : events.isError ? (
              <p role="alert">
                Couldn’t load history.{" "}
                <Button onClick={() => void events.refetch()}>Try again</Button>
              </p>
            ) : events.data.length ? (
              <ul>
                {events.data.map((event) => (
                  <li key={event.id}>
                    {event.kind.replaceAll("_", " ")} · {date(event.occurredAt)}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No recorded activity history.</p>
            )}
            <Pager
              page={historyPage}
              more={events.data?.length === 25}
              change={setHistoryPage}
            />
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
