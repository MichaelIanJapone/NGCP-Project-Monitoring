import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Link,
  Navigate,
  useSearchParams,
  useOutletContext,
} from "react-router-dom";
import { Dialog } from "radix-ui";
import { ArrowUpRight, ClipboardList, Plus, Search, X } from "lucide-react";
import { Button } from "./components/ui/button";
import {
  DeadlineStatus,
  Details,
  Elapsed,
  entry,
  type Row,
} from "./activities";
import { api, ApiError, type User } from "./lib/api";
import {
  activityClock,
  dueFrom,
  elapsedDays,
  recordedDeadline,
} from "./lib/activity-clock";
import { useManilaToday } from "./lib/use-manila-today";
import "./work-queue.css";
import { MemoLettersPanel } from "./memo-letters-panel";

const tabs = [
  {
    id: "pass",
    title: "OTCA / PASS",
    status: "OTCA status",
    rule: "Due date uses the recorded Active PASS Deadline.",
  },
  {
    id: "cota",
    title: "COTA",
    status: "COTA status",
    rule: "Due 21 calendar days from COTA Start Date.",
  },
  {
    id: "sis-fs",
    title: "SIS / FS",
    status: "SIS status",
    rule: "Due 50 calendar days from Actual Start Date of SIS Engineer.",
  },
  {
    id: "memos",
    title: "Memo",
    status: "Memo status",
    rule: "Due 21 calendar days from Date Started by Engineer.",
  },
  {
    id: "tdp",
    title: "TDP Projects",
    status: "ERC status",
    rule: "Due dates use the recorded estimated completion dates.",
  },
] as const;
type Tab = (typeof tabs)[number]["id"];
type Stage = Tab | "component" | "connection";
type Field = {
  key: string;
  label: string;
  kind:
    "text" | "date" | "integer" | "decimal" | "lookup" | "multiple" | "choice";
  lookup?: string;
  choices?: string[];
  required?: boolean;
  min?: number;
  max?: number;
};
type Option = { id: string; label: string };
type QueueRow = Row & {
  name?: string | null;
  cotaStatus?: string | null;
  ercStatus?: string | null;
  types?: { targetId: string }[];
  tdpComponentByProject?: QueueRow[];
  connectionRequirementByStudy?: QueueRow[];
  connectionRequirementByComponent?: {
    study: { plants?: Row["plants"] } | null;
  }[];
  component?: {
    name: string | null;
    project: { name: string | null } | null;
  } | null;
};
type EditorState = {
  stage: Stage;
  row?: QueueRow;
  projectId?: string;
  studyId?: string;
};
const columns = [
  "Reference / plant",
  "Engineer",
  "Status",
  "Start date",
  "Due date",
  "Days elapsed",
  "Deadline",
  "Actions",
];
const perPage = 20;
const dates = new Intl.DateTimeFormat("en-PH", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const completed = (status: string | null) =>
  /^(completed|closed ticket|closed|cancelled|exempted)$/i.test(
    status?.trim() ?? "",
  );
const displayDate = (value: string | null) =>
  value && Number.isFinite(Date.parse(value))
    ? dates.format(new Date(value))
    : "—";
const string = (row: QueueRow | undefined, key: string) =>
  typeof row?.[key] === "string" ? row[key] : null;

async function allPages<T>(path: string, signal: AbortSignal) {
  const rows: T[] = [];
  for (let page = 1; page <= 10000; page++) {
    const next = await api<T[]>(`${path}?limit=100&page=${page}`, { signal });
    rows.push(...next);
    if (next.length < 100) return rows;
  }
  return rows;
}

function statusOf(stage: Tab, row: QueueRow) {
  return (
    (stage === "cota"
      ? row.cotaStatus
      : stage === "tdp"
        ? row.ercStatus
        : row.status) || "Not recorded"
  );
}

function stageEntry(stage: Exclude<Tab, "tdp">, row: QueueRow) {
  if (stage === "pass") {
    const common = entry(row, "otca");
    return {
      ...common,
      status: row.status,
      start: string(row, "applicationDate"),
      release: null,
      milestones: common.milestones.slice(0, 2),
    };
  }
  const item = entry(row, stage === "cota" ? "otca" : stage);
  return stage === "cota"
    ? { ...item, milestones: item.milestones.slice(2) }
    : item;
}

function schedule(stage: Tab, row: QueueRow, today: string) {
  const status = statusOf(stage, row);
  if (stage === "tdp") {
    const due = string(row, "etc");
    const components = row.tdpComponentByProject ?? [];
    const done =
      components.length > 0 &&
      components.every((component) => component.constructionCompletion === 100);
    return {
      start: null,
      due,
      clock: { ...recordedDeadline(due, today, done), days: null, limit: null },
    };
  }
  const item = stageEntry(stage, row);
  if (stage === "pass") {
    const due = string(row, "activePassDeadline");
    const since = !completed(status) ? elapsedDays(item.start, today) : null;
    return {
      start: item.start,
      due,
      clock: {
        ...recordedDeadline(due, today, completed(status)),
        days: since,
        limit: null,
      },
    };
  }
  const clock = activityClock(
    item.kind,
    item.start,
    item.release,
    today,
    completed(status),
    item.stop,
    item.resume,
  );
  const asOf =
    item.release && item.release.slice(0, 10) < today ? item.release : today;
  return {
    start: item.start,
    clock,
    due: dueFrom(item.start, clock.limit, item.stop, item.resume, asOf),
  };
}

function initialValue(field: Field, state: EditorState) {
  const row = state.row;
  if (field.key === "projectId") return state.projectId ?? row?.projectId ?? "";
  if (field.key === "studyId" && state.studyId) return state.studyId;
  if (field.key === "plantIds")
    return row?.plants?.map(({ target }) => target.id) ?? [];
  if (field.key === "typeIds")
    return row?.types?.map((link) => link.targetId) ?? [];
  const value = row?.[field.key];
  if (value == null) return "";
  return field.kind === "date" ? String(value).slice(0, 10) : String(value);
}

function InputField({
  field,
  options,
  initial,
}: {
  field: Field;
  options: Option[];
  initial: unknown;
}) {
  const id = "queue-field-" + field.key;
  const value = typeof initial === "string" ? initial : "";
  if (field.kind === "multiple") {
    const selected = Array.isArray(initial) ? initial : [];
    return (
      <fieldset className="plant-location-options queue-multiple">
        <legend>
          {field.label}
          {field.required ? " *" : ""}
        </legend>
        {options.length ? (
          <div>
            {options.map((opt) => (
              <label key={opt.id}>
                <input
                  type="checkbox"
                  name={field.key}
                  value={opt.id}
                  defaultChecked={selected.includes(opt.id)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        ) : (
          <p>No options available.</p>
        )}
      </fieldset>
    );
  }
  if (field.kind === "choice" || field.kind === "lookup") {
    const menu =
      field.kind === "choice"
        ? field.choices!.map((label) => ({ id: label, label }))
        : options;
    return (
      <div className="plant-select-field">
        <label htmlFor={id}>
          {field.label}
          {field.required ? " *" : ""}
        </label>
        <select
          id={id}
          name={field.key}
          required={field.required}
          defaultValue={value}
        >
          <option value="">Select an option</option>
          {value && !menu.some((option) => option.id === value) && (
            <option value={value}>
              {field.kind === "choice" ? value : "Current value"}
            </option>
          )}
          {menu.map((opt) => (
            <option key={opt.id} value={opt.id}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>
    );
  }
  const type =
    field.kind === "date"
      ? "date"
      : field.kind === "integer" || field.kind === "decimal"
        ? "number"
        : "text";
  return (
    <label htmlFor={id}>
      {field.label}
      {field.required ? " *" : ""}
      <input
        id={id}
        name={field.key}
        type={type}
        defaultValue={value}
        required={field.required}
        min={field.min}
        max={field.max}
        maxLength={type === "text" ? 255 : undefined}
        step={
          type === "number"
            ? field.kind === "decimal"
              ? "any"
              : "1"
            : undefined
        }
      />
    </label>
  );
}

const stageLabel = (stage: Stage) =>
  stage === "component"
    ? "TDP component"
    : stage === "connection"
      ? "grid connection requirement"
      : tabs.find((tab) => tab.id === stage)!.title;

function QueueEditor({
  state,
  user,
  close,
  onSaved,
}: {
  state: EditorState;
  user: User;
  close: () => void;
  onSaved: () => void;
}) {
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const create = !state.row;
  const config = useQuery({
    queryKey: ["work-queue-options", user.id, state.stage, create],
    queryFn: async ({ signal }) => {
      const spec = await api<{ create: Field[]; edit: Field[] }>(
        "/work-queue/fields/" + state.stage,
        { signal },
      );
      const fields = spec[create ? "create" : "edit"];
      const names = [
        ...new Set(
          fields.flatMap((field) => (field.lookup ? [field.lookup] : [])),
        ),
      ];
      const options = Object.fromEntries(
        await Promise.all(
          names.map(
            async (name) =>
              [
                name,
                (
                  await allPages<Option>("/work-queue/lookups/" + name, signal)
                ).sort((a, b) => a.label.localeCompare(b.label)),
              ] as const,
          ),
        ),
      );
      return { fields, options };
    },
    staleTime: 0,
  });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api(
        "/work-queue/" + state.stage + (state.row ? "/" + state.row.id : ""),
        { method: create ? "POST" : "PATCH", body },
      ),
    onSuccess: () => {
      void cache.invalidateQueries({
        predicate: ({ queryKey }) =>
          [
            "work-queue",
            "work-queue-options",
            "activity-queue",
            "activity-events",
            "workload-projects",
            "workload-attention",
            "engineer-roster",
            "plant-links",
            "timeline",
            "summary",
            "plant-readiness",
            "directory-plant",
            "plant-region-summary",
            "plant-map",
          ].includes(String(queryKey[0])),
      });
      onSaved();
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config.data || mutation.isPending) return;
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {};
    for (const field of config.data.fields) {
      const initial = initialValue(field, state);
      if (field.kind === "multiple") {
        const values = form.getAll(field.key).map(String).sort();
        if (field.required && !values.length)
          return setError(
            "Select at least one option for " + field.label + ".",
          );
        if (
          create ||
          JSON.stringify(values) !==
            JSON.stringify(Array.isArray(initial) ? [...initial].sort() : [])
        )
          body[field.key] = values;
      } else {
        const value = String(form.get(field.key) ?? "").trim();
        if (field.required && !value)
          return setError("Enter " + field.label + ".");
        if ((value === initial && !create) || (create && !value)) continue;
        body[field.key] = !value
          ? null
          : field.kind === "integer" || field.kind === "decimal"
            ? Number(value)
            : value;
      }
    }
    if (!Object.keys(body).length)
      return setError("Change at least one field.");
    setError("");
    mutation.mutate(body);
  }
  const missing = config.data?.fields.find(
    (field) =>
      field.required &&
      field.lookup &&
      !config.data?.options[field.lookup]?.length,
  );
  const missingMessage =
    missing?.key === "letterId"
      ? "An approved, unused Memo letter is required before a Memo can be added."
      : missing?.key === "otcaId"
        ? "There are no OTCA / PASS records waiting for a COTA stage."
        : missing
          ? "No options are available for " + missing.label + "."
          : null;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="plant-modal plant-entry-modal queue-editor">
          <Dialog.Close asChild>
            <Button
              className="close"
              aria-label="Close editor"
              disabled={mutation.isPending}
            >
              <X size={18} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>
            {create ? "Add " : "Edit "}
            {stageLabel(state.stage)}
          </Dialog.Title>
          <Dialog.Description>
            {state.stage === "cota" && create
              ? "Start COTA for an existing OTCA / PASS record."
              : state.stage === "memos" && create
                ? "Select an approved Memo letter to open the request."
                : "Enter the recorded assignment information."}
          </Dialog.Description>
          {config.isPending ? (
            <p role="status">Loading form…</p>
          ) : config.isError ? (
            <p role="alert">
              Couldn’t load the form.{" "}
              <Button onClick={() => void config.refetch()}>Try again</Button>
            </p>
          ) : (
            <form className="plant-form" onSubmit={submit}>
              {missingMessage && (
                <p className="error" role="alert">
                  {missingMessage}
                </p>
              )}
              <div className="queue-editor-fields">
                {config.data.fields.map((field) => (
                  <InputField
                    key={field.key}
                    field={field}
                    initial={initialValue(field, state)}
                    options={
                      field.lookup
                        ? (config.data.options[field.lookup] ?? [])
                        : []
                    }
                  />
                ))}
              </div>
              {(error || mutation.isError) && (
                <p className="error" role="alert">
                  {error ||
                    (mutation.error instanceof ApiError &&
                    mutation.error.status === 409
                      ? "A linked record changed or conflicts with an assignment. Refresh and try again."
                      : "Couldn’t save this assignment. Check the fields and try again.")}
                </p>
              )}
              <div className="plant-form-actions">
                <Button onClick={close} disabled={mutation.isPending}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="primary"
                  disabled={!!missing || mutation.isPending}
                >
                  {mutation.isPending ? "Saving…" : "Save assignment"}
                </Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function TdpDetails({
  row,
  close,
  edit,
  today,
}: {
  row: QueueRow;
  close: () => void;
  edit: (state: EditorState) => void;
  today: string;
}) {
  const plants = new Map(
    (row.tdpComponentByProject ?? []).flatMap((component) =>
      (component.connectionRequirementByComponent ?? []).flatMap(
        (requirement) =>
          (requirement.study?.plants ?? []).map(
            ({ target }) => [target.id, target.name] as const,
          ),
      ),
    ),
  );
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="details activity-details">
          <Dialog.Close asChild>
            <Button className="close" aria-label="Close project">
              <X size={18} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>{row.name || "Unnamed TDP project"}</Dialog.Title>
          <Dialog.Description>TDP mother project</Dialog.Description>
          <section>
            <dl>
              <div>
                <dt>Grid area</dt>
                <dd>{string(row, "gridArea") || "—"}</dd>
              </div>
              <div>
                <dt>ERC status</dt>
                <dd>{row.ercStatus || "—"}</dd>
              </div>
              <div>
                <dt>Estimated target completion</dt>
                <dd>{displayDate(string(row, "etc"))}</dd>
              </div>
            </dl>
          </section>
          {!!plants.size && (
            <section>
              <h3>Linked power plants</h3>
              <ul>
                {[...plants.entries()].map(([id, name]) => (
                  <li key={id}>
                    <Link to={"/power-plants?plant=" + id}>
                      {name || "Unnamed plant"}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section>
            <div className="queue-panel-heading">
              <h3>Project components</h3>
              <Button
                onClick={() => edit({ stage: "component", projectId: row.id })}
              >
                <Plus size={15} /> Add component
              </Button>
            </div>
            {row.tdpComponentByProject?.length ? (
              <ul>
                {row.tdpComponentByProject.map((component) => (
                  <li className="queue-component" key={component.id}>
                    <div className="queue-panel-heading">
                      <strong>{component.name || "Unnamed component"}</strong>
                      <Button
                        onClick={() =>
                          edit({
                            stage: "component",
                            row: component,
                            projectId: row.id,
                          })
                        }
                      >
                        Edit
                      </Button>
                    </div>
                    <dl>
                      <div>
                        <dt>Estimated target completion</dt>
                        <dd>{displayDate(string(component, "etc"))}</dd>
                      </div>
                      <div>
                        <dt>Preconstruction activities</dt>
                        <dd>
                          {component.preconActivities == null
                            ? "—"
                            : component.preconActivities + "%"}
                        </dd>
                      </div>
                      <div>
                        <dt>Construction completion</dt>
                        <dd>
                          {component.constructionCompletion == null
                            ? "—"
                            : component.constructionCompletion + "%"}
                        </dd>
                      </div>
                    </dl>
                    <Elapsed
                      clock={{
                        ...recordedDeadline(
                          string(component, "etc"),
                          today,
                          component.constructionCompletion === 100,
                        ),
                        days: null,
                        limit: null,
                      }}
                    />
                    {string(component, "remarks") && (
                      <p>{string(component, "remarks")}</p>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No components recorded.</p>
            )}
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function WorkQueue({ tdpOnly = false }: { tdpOnly?: boolean }) {
  const user = useOutletContext<User>();
  const [params, setParams] = useSearchParams();
  const activityTabs = tabs.filter((tab) => tab.id !== "tdp");
  const legacyTdpRoute = !tdpOnly && params.get("tab") === "tdp";
  const kind: Tab = tdpOnly
    ? "tdp"
    : (activityTabs.find((tab) => tab.id === params.get("tab"))?.id ?? "pass");
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditorState | null>(null);
  const [notice, setNotice] = useState("");
  const [letters, setLetters] = useState(false);
  const tab = tabs.find((tab) => tab.id === kind)!;
  const query = useQuery({
    queryKey: ["work-queue", user.id, kind],
    queryFn: async ({ signal }) => {
      const [records, fields] = await Promise.all([
        allPages<QueueRow>("/work-queue/" + kind, signal),
        api<{ edit: Field[] }>("/work-queue/fields/" + kind, { signal }),
      ]);
      const statusKey =
        kind === "cota"
          ? "cotaStatus"
          : kind === "tdp"
            ? "ercStatus"
            : "status";
      return {
        records,
        statuses:
          fields.edit.find((field) => field.key === statusKey)?.choices ?? [],
      };
    },
    refetchInterval: 30_000,
    enabled: !legacyTdpRoute,
  });
  const records = query.data?.records ?? [];
  const recordId = params.get("record");
  const selection = records.find((row) => row.id === recordId);
  const editingLinked = !!selection && params.get("edit") === "1";
  const activeEditor =
    editing ?? (editingLinked ? { stage: kind, row: selection } : null);
  function setRecord(record: string | null) {
    const next = new URLSearchParams(params);
    next.delete("edit");
    if (record) next.set("record", record);
    else next.delete("record");
    setParams(next, { replace: true });
  }
  const statuses = new Map<string, number>(
    query.data?.statuses.map((status) => [status, 0]),
  );
  for (const row of records) {
    const status = statusOf(kind, row);
    statuses.set(status, (statuses.get(status) ?? 0) + 1);
  }
  const title = (row: QueueRow) =>
    kind === "tdp"
      ? row.name || "Unnamed TDP project"
      : stageEntry(kind, row).reference;
  const term = search.trim().toLowerCase();
  const rows = records.filter(
    (row) =>
      (!filter || statusOf(kind, row) === filter) &&
      (!term ||
        [
          title(row),
          row.engineer?.name,
          ...(row.plants ?? []).map((link) => link.target.name),
        ].some((value) => value?.toLowerCase().includes(term))),
  );
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  const currentPage = Math.min(page, totalPages);
  const today = useManilaToday();
  if (legacyTdpRoute)
    return (
      <Navigate
        to={
          recordId
            ? "/tdp-projects?" + new URLSearchParams({ record: recordId })
            : "/tdp-projects"
        }
        replace
      />
    );
  const heading = tdpOnly ? "TDP Projects" : "Activities";
  return (
    <section className="queue">
      <header className="work-heading">
        <p className="eyebrow">Project Performance / {heading}</p>
        <h1>{heading}</h1>
      </header>
      {!tdpOnly && (
        <div className="queue-tabs" role="group" aria-label="Activity type">
          {activityTabs.map((item) => (
            <Button
              key={item.id}
              aria-pressed={kind === item.id}
              onClick={() => {
                setParams({ tab: item.id });
                setPage(1);
                setFilter(null);
                setSearch("");
                setNotice("");
              }}
            >
              {item.title}
            </Button>
          ))}
        </div>
      )}
      {query.isSuccess && (
        <section className="queue-counts" aria-label={tab.status + " counts"}>
          <button
            type="button"
            aria-pressed={filter === null}
            onClick={() => {
              setFilter(null);
              setPage(1);
            }}
          >
            <span>All records</span>
            <strong>{records.length}</strong>
          </button>
          {[...statuses.entries()].map(([status, count]) => (
            <button
              type="button"
              key={status}
              aria-pressed={filter === status}
              onClick={() => {
                setFilter(filter === status ? null : status);
                setPage(1);
              }}
            >
              <span>{status}</span>
              <strong>{count}</strong>
            </button>
          ))}
        </section>
      )}
      {notice && (
        <p className="directory-notice" role="status">
          {notice}
        </p>
      )}
      <div className="work-card">
        <div className="work-tools queue-toolbar">
          <label className="work-search">
            <Search size={17} aria-hidden="true" />
            <input
              aria-label="Search assignments"
              type="search"
              value={search}
              placeholder={
                tdpOnly
                  ? "Search project name"
                  : "Search reference, plant, or engineer"
              }
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>
          <div className="queue-toolbar-actions">
            {kind === "memos" && (
              <Button onClick={() => setLetters(true)}>Memo letters</Button>
            )}
            <Button
              className="primary"
              onClick={() => {
                setNotice("");
                setEditing({ stage: kind });
              }}
            >
              <Plus size={16} /> Add{" "}
              {kind === "memos"
                ? "Memo"
                : kind === "tdp"
                  ? "TDP project"
                  : kind === "cota"
                    ? "COTA stage"
                    : kind === "pass"
                      ? "OTCA / PASS"
                      : "SIS / FS"}
            </Button>
          </div>
        </div>
        {query.isPending ? (
          <div
            className="directory-skeleton"
            role="status"
            aria-label="Loading assignments"
          >
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        ) : query.isError ? (
          <div className="work-empty" role="alert">
            Couldn’t load assignments.{" "}
            <Button onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : !rows.length ? (
          <div className="work-empty">
            <ClipboardList size={24} aria-hidden="true" />
            <strong>
              {search || filter
                ? "No assignments match the filters."
                : "No assignments recorded."}
            </strong>
          </div>
        ) : (
          <div
            className="work-scroll"
            role="region"
            aria-label="Scrollable activity assignments"
            tabIndex={0}
          >
            <table className="work-table">
              <thead>
                <tr>
                  {columns.map((label, index) => (
                    <th key={label} scope="col">
                      {index === 1 && kind === "tdp"
                        ? "Grid area"
                        : index === 2
                          ? tab.status
                          : label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows
                  .slice((currentPage - 1) * perPage, currentPage * perPage)
                  .map((row) => {
                    const { start, due, clock } = schedule(kind, row, today);
                    return (
                      <tr key={row.id}>
                        <th scope="row">
                          <button
                            type="button"
                            className="work-record"
                            onClick={(event) => {
                              document
                                .querySelector("[data-active-work]")
                                ?.removeAttribute("data-active-work");
                              event.currentTarget.setAttribute(
                                "data-active-work",
                                "",
                              );
                              setRecord(row.id);
                            }}
                          >
                            {title(row)}{" "}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                          <small>
                            {kind === "tdp"
                              ? `${row.tdpComponentByProject?.length ?? 0} components`
                              : row.plants
                                  ?.map((link) => link.target.name)
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                          </small>
                        </th>
                        <td>
                          {kind === "tdp"
                            ? string(row, "gridArea") || "—"
                            : row.engineer?.name || "—"}
                        </td>
                        <td>{statusOf(kind, row)}</td>
                        <td className="work-date">{displayDate(start)}</td>
                        <td className="work-date">{displayDate(due)}</td>
                        <td>{clock.days ?? "—"}</td>
                        <td>
                          <DeadlineStatus clock={clock} />
                        </td>
                        <td>
                          <Button
                            onClick={() => setEditing({ stage: kind, row })}
                            aria-label={"Edit " + title(row)}
                          >
                            Edit
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
        {totalPages > 1 && (
          <div className="work-pager">
            <span>
              Page {currentPage} of {totalPages}
            </span>
            <Button
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              Previous
            </Button>
            <Button
              disabled={currentPage === totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              Next
            </Button>
          </div>
        )}
        <p className="work-rule">{tab.rule}</p>
      </div>
      {recordId && query.isSuccess && !selection && (
        <div className="work-empty" role="status">
          The linked record is unavailable in this view.{" "}
          <Button onClick={() => setRecord(null)}>Dismiss</Button>
        </div>
      )}
      {selection && !editingLinked && kind === "tdp" && (
        <TdpDetails
          row={selection}
          today={today}
          close={() => setRecord(null)}
          edit={(state) => {
            setRecord(null);
            setEditing(state);
          }}
        />
      )}
      {selection && !editingLinked && kind !== "tdp" && (
        <Details
          key={kind + selection.id}
          row={stageEntry(kind, selection)}
          user={user}
          clock={schedule(kind, selection, today).clock}
          close={() => setRecord(null)}
        >
          {kind === "sis-fs" && (
            <section>
              <div className="queue-panel-heading">
                <h3>Grid connection requirements</h3>
                <Button
                  onClick={() => {
                    setEditing({ stage: "connection", studyId: selection.id });
                    setRecord(null);
                  }}
                >
                  Add requirement
                </Button>
              </div>
              {selection.connectionRequirementByStudy?.length ? (
                <ul>
                  {selection.connectionRequirementByStudy.map((requirement) => (
                    <li className="queue-component" key={requirement.id}>
                      <div className="queue-panel-heading">
                        <strong>
                          {[
                            requirement.component?.project?.name,
                            requirement.component?.name,
                          ]
                            .filter(Boolean)
                            .join(" / ") || "Connection requirement"}
                        </strong>
                        <Button
                          onClick={() => {
                            setEditing({
                              stage: "connection",
                              row: requirement,
                            });
                            setRecord(null);
                          }}
                        >
                          Edit
                        </Button>
                      </div>
                      {string(
                        requirement,
                        "detailsOfGridConnectionRequirements",
                      ) && (
                        <p>
                          {string(
                            requirement,
                            "detailsOfGridConnectionRequirements",
                          )}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              ) : (
                <p>No requirements recorded.</p>
              )}
            </section>
          )}
        </Details>
      )}
      {activeEditor && (
        <QueueEditor
          key={activeEditor.stage + (activeEditor.row?.id ?? "")}
          state={activeEditor}
          user={user}
          close={() => {
            setEditing(null);
            if (editingLinked) setRecord(null);
          }}
          onSaved={() => {
            setEditing(null);
            if (editingLinked) setRecord(null);
            setNotice("Assignment saved.");
          }}
        />
      )}
      {letters && (
        <MemoLettersPanel user={user} close={() => setLetters(false)} />
      )}
    </section>
  );
}
