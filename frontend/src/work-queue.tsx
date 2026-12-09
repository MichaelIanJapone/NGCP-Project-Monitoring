import { DetailLink } from "./detail-links";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Navigate,
  useSearchParams,
  useOutletContext,
} from "react-router-dom";
import { Dialog } from "radix-ui";
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, ClipboardList, Plus, Search, X } from "lucide-react";
import { Button } from "./components/ui/button";
import { NamedChoiceField } from "./components/plant-entry-fields";
import {
  DeadlineStatus,
  Details,
  Elapsed,
  entry,
  type Row,
} from "./activities";
import { api, ApiError, type User } from "./lib/api";
import { monthLabel } from "./lib/readiness";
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
    title: "TDP Mother Project List",
    status: "ERC status",
    rule: "",
  },
] as const;
type Tab = (typeof tabs)[number]["id"];
type Stage = Tab | "component" | "connection";
type Field = {
  key: string;
  label: string;
  kind:
    "text" | "link" | "date" | "integer" | "decimal" | "lookup" | "multiple" | "choice";
  lookup?: string;
  choices?: string[];
  required?: boolean;
  min?: number;
  max?: number;
};
type Option = { id: string; label: string };
type ComponentPlant = { id: string; name: string | null; ratedMwacCapacityAsPerDoeFile: number | null };
type QueueRow = Row & {
  name?: string | null;
  cotaStatus?: string | null;
  ercStatus?: string | null;
  types?: { targetId: string }[];
  tdpComponentByProject?: QueueRow[];
  project?: { id: string; name: string | null; gridArea: string | null; ercStatus: string | null } | null;
  connectionRequirementByStudy?: QueueRow[];
  study?: { sisCode: string | null; plants: NonNullable<Row["plants"]> } | null;
  category?: { categories: string | null } | null;
  connectionRequirementByComponent?: {
    study: { plants: { target: ComponentPlant }[] } | null;
  }[];
  component?: {
    name: string | null;
    etc?: string | null;
    project: { id?: string; name: string | null } | null;
  } | null;
};
type EditorState = {
  stage: Stage;
  row?: QueueRow;
  projectId?: string;
  projectName?: string;
  studyId?: string;
  plant?: { id: string; name: string };
};
const columns = [
  "Reference / plant",
  "Engineer",
  "Status",
  "Start date",
  "Due date",
  "Days elapsed",
  "Remarks",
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
const mwac = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 6 });
const componentPlants = (component: QueueRow) =>
  (component.connectionRequirementByComponent ?? []).flatMap(
    ({ study }) => study?.plants.map(({ target }) => target) ?? [],
  );
const uniquePlants = (plants: ComponentPlant[]) =>
  [...new Map(plants.map(plant => [plant.id, plant])).values()];

function TdpPlantLink({ plant }: { plant: ComponentPlant }) {
  const capacity = plant.ratedMwacCapacityAsPerDoeFile;
  return (
    <DetailLink to={"/power-plants?plant=" + plant.id}>
      {plant.name || "Unnamed plant"}
      {capacity != null && <small>{mwac.format(capacity)} MWac</small>}
    </DetailLink>
  );
}

async function allPages<T>(path: string, signal: AbortSignal) {
  const rows: T[] = [];
  for (let page = 1; page <= 10000; page++) {
    const separator = path.includes("?") ? "&" : "?";
    const next = await api<T[]>(`${path}${separator}limit=100&page=${page}`, { signal });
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

const monthFields = new Set(["targetCommercialOperationDateAsApplied", "etc"]);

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
  if (monthFields.has(field.key)) return String(value).slice(0, 7);
  return field.kind === "date" ? String(value).slice(0, 10) : String(value);
}

function PlantPicker({ field, options, initial }: {
  field: Field;
  options: Option[];
  initial: unknown;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string[]>(Array.isArray(initial) ? initial : []);
  const matches = options.filter(option =>
    option.label.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <fieldset className="plant-location-options queue-multiple">
      <legend>{field.label}{field.required ? " *" : ""}</legend>
      {selected.map(id => <input key={id} type="hidden" name={field.key} value={id} />)}
      <details>
        <summary>{selected.length ? `${selected.length} selected` : "Select power plants"}</summary>
        <input
          type="search"
          aria-label="Search power plants"
          placeholder="Type a plant name"
          value={search}
          onChange={event => setSearch(event.target.value)}
          onKeyDown={event => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
        <div className="queue-plant-options">
          {matches.map(option => (
            <label key={option.id}>
              <input
                type="checkbox"
                checked={selected.includes(option.id)}
                onChange={event => {
                  const checked = event.target.checked;
                  setSelected(ids => checked ? [...ids, option.id] : ids.filter(id => id !== option.id));
                }}
              />
              <span>{option.label}</span>
            </label>
          ))}
          {!matches.length && <p>No matching power plants.</p>}
        </div>
      </details>
    </fieldset>
  );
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
    if (field.key === "plantIds") {
      return <PlantPicker field={field} options={options} initial={initial} />;
    }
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
    monthFields.has(field.key)
      ? "month"
      : field.kind === "date"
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
        maxLength={field.kind === "link" ? 4096 : type === "text" ? 255 : undefined}
        inputMode={field.kind === "link" ? "url" : undefined}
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

export function QueueEditor({
  state,
  user,
  close,
  onSaved,
  besidePlant = false,
}: {
  state: EditorState;
  user: User;
  close: () => void;
  onSaved: () => void;
  besidePlant?: boolean;
}) {
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const [extraRequirements, setExtraRequirements] = useState<number[]>([]);
  const [editedMemoTypes, setEditedMemoTypes] = useState<string[] | null>(null);
  const [formContext, setFormContext] = useState(() => ({
    creator: String(state.row?.sisCreatorType ?? ""),
    uploaded: Boolean(state.row?.sisDashUploadingDate),
    category: String(state.row?.categoryId ?? ""),
  }));
  const create = !state.row;
  const addingRequirements = create && state.stage === "connection";
  const requirementFields = ["detailsOfGridConnectionRequirements", "componentId"];
  const fixedProject = create && state.stage === "component" ? state.projectId : undefined;
  const config = useQuery({
    queryKey: ["work-queue-options", user.id, state.stage, create, state.plant?.id, fixedProject],
    queryFn: async ({ signal }) => {
      const spec = await api<{ create: Field[]; edit: Field[] }>(
        "/work-queue/fields/" + state.stage,
        { signal },
      );
      const fields = spec[create ? "create" : "edit"];
      const names = [
        ...new Set(
          fields.flatMap((field) =>
            field.lookup && !(state.plant && field.key === "plantIds") &&
              !(fixedProject && field.key === "projectId") ? [field.lookup] : [],
          ),
        ),
      ];
      const options = Object.fromEntries(
        await Promise.all(
          names.map(
            async (name) =>
              [
                name,
                (
                  await allPages<Option>(
                    "/work-queue/lookups/" + name +
                      (state.plant && (name === "pendingCota" || (state.stage === "connection" && name === "studies"))
                        ? "?plantId=" + encodeURIComponent(state.plant.id)
                        : ""),
                    signal,
                  )
                ).sort((a, b) => {
                  if (name === "categories") return 0;
                  if (name === "voltages") {
                    const voltage = (label: string) => Number(label.match(/^(\d+(?:\.\d+)?)\s*kV\b/i)?.[1] ?? -1);
                    return voltage(b.label) - voltage(a.label) || a.label.localeCompare(b.label);
                  }
                  return a.label.localeCompare(b.label);
                }),
              ] as const,
          ),
        ),
      );
      return { fields, options };
    },
    staleTime: 0,
  });
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown> | Record<string, unknown>[]) =>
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
            "plant-directory",
            "plant-region-summary",
            "plant-map",
            "plant-filter-options",
          ].includes(String(queryKey[0])),
      });
      onSaved();
    },
  });
  const memoTypeOptions = config.data?.options.memoTypes ?? [];
  const initialMemoTypes = (state.row?.types ?? []).flatMap(({ targetId }) =>
    memoTypeOptions.find(option => option.id === targetId)?.label ?? [],
  );
  const memoTypes = editedMemoTypes ?? (initialMemoTypes.length ? initialMemoTypes : [""]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!config.data || mutation.isPending) return;
    const form = new FormData(event.currentTarget);
    if (state.stage === "cota" || state.stage === "sis-fs") {
      const isSis = state.stage === "sis-fs";
      const prefix = isSis ? "sis" : "cota";
      const label = isSis ? "SIS" : "COTA";
      const has = (field: string) => Boolean(String(form.get(field) ?? "").trim());
      const messages = [];
      if (has(prefix + "DashUploadingDate") && !has(prefix + "DashLink"))
        messages.push(`Enter the ${label} DASH link when a DASH upload date is set.`);
      if (has(prefix + "ReleasedDateToRra") && !has(prefix + "DocumentLink"))
        messages.push(`Enter the ${label} document link when a release-to-RRA date is set.`);
      if (messages.length) return setError(messages.join(" "));
    }
    const body: Record<string, unknown> = {};
    if (state.stage === "memos") {
      const types = memoTypes.map(value => value.trim()).filter(Boolean);
      if (!types.length) return setError("Select or enter at least one memo request type.");
      if (create || JSON.stringify(types) !== JSON.stringify(initialMemoTypes)) body.typeNames = types;
    }
    for (const field of config.data.fields.filter(fieldVisible)) {
      if (field.key === "typeIds") continue;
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
            : monthFields.has(field.key) ? value + "-01" : value;
      }
    }
    if (!Object.keys(body).length)
      return setError("Change at least one field.");
    if (addingRequirements && extraRequirements.length) {
      const rows = [body, ...extraRequirements.map(index => ({
        studyId: body.studyId,
        ...Object.fromEntries(requirementFields.flatMap(key => {
          const value = String(form.get(key + "-" + index) ?? "").trim();
          return value ? [[key, value]] : [];
        })),
      }))];
      if (rows.some(row => requirementFields.every(key => !(key in row))))
        return setError("Enter details or select a TDP component for each requirement.");
      setError("");
      mutation.mutate(rows);
      return;
    }
    setError("");
    mutation.mutate(body);
  }
  function fieldVisible(field: Field) {
    if (state.stage === "sis-fs" && field.key === "status") return false;
    if (field.key === "providerId") return formContext.creator.trim().toLowerCase() === "third party";
    const memoType = field.key === "newTargetCodEtc" ? "change in cod/sis validity"
      : field.key === "detailsOfApprovedInterimConnection" || field.key === "estimatedTargetCompletionOfInterimConnection"
        ? "request for interim connection" : null;
    return !memoType || memoTypes.some(value => value.trim().toLowerCase() === memoType);
  }
  const categoryPending = state.stage === "sis-fs" && formContext.uploaded &&
    (!formContext.category || config.data?.options.categories?.some(option =>
      option.id === formContext.category && option.label.trim().toLowerCase() === "no assessment yet"));
  const missing = config.data?.fields.find(
    (field) =>
      field.required &&
      field.lookup &&
      field.key !== "typeIds" &&
      !(state.plant && field.key === "plantIds") &&
      !(fixedProject && field.key === "projectId") &&
      !config.data?.options[field.lookup]?.length,
  );
  const missingMessage =
    missing?.key === "otcaId"
        ? state.plant
          ? "This plant has no linked OTCA / PASS record waiting for a COTA stage."
          : "There are no OTCA / PASS records waiting for a COTA stage."
        : missing
          ? state.stage === "connection" && state.plant && missing.key === "studyId"
            ? "Link a SIS/FS report to this plant before adding a requirement."
            : "No options are available for " + missing.label + "."
          : null;
  const overlayClass = besidePlant ? "overlay plant-linked-overlay"
    : state.plant ? "overlay plant-activity-overlay" : "overlay";
  const editorClass = "plant-modal plant-entry-modal queue-editor" +
    (besidePlant ? " details plant-linked-preview"
      : state.plant ? " plant-activity-editor" : "");
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={overlayClass} />
        <Dialog.Content className={editorClass}>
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
            <form className="plant-form" onSubmit={submit} onChange={event => {
              const target: EventTarget = event.target;
              if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement)) return;
              const name = target.name;
              if (!["sisCreatorType", "sisDashUploadingDate", "categoryId"].includes(name)) return;
              const form = new FormData(event.currentTarget);
              setFormContext({
                creator: String(form.get("sisCreatorType") ?? ""),
                uploaded: Boolean(form.get("sisDashUploadingDate")),
                category: String(form.get("categoryId") ?? ""),
              });
            }}>
              {missingMessage && (
                <p className="error" role="alert">
                  {missingMessage}
                </p>
              )}
              {categoryPending && <p role="status">Select a grid connection requirement category for the uploaded SIS report.</p>}
              <div className="queue-editor-fields">
                {state.plant && (
                  <div>
                    <strong>Power plant</strong>
                    <p>{state.plant.name}</p>
                  </div>
                )}
                {config.data.fields.filter(fieldVisible).map((field) => fixedProject && field.key === "projectId" ? (
                  <div key={field.key}>
                    <strong>TDP mother project</strong>
                    <p>{state.projectName || "Unnamed TDP project"}</p>
                    <input type="hidden" name={field.key} value={fixedProject} />
                  </div>
                ) : state.plant && field.key === "plantIds" ? (
                  <input key={field.key} type="hidden" name={field.key} value={state.plant.id} />
                ) : field.key === "typeIds" ? (
                  <div className="queue-multiple" key={field.key}>
                    {memoTypes.map((value, index) => (
                      <NamedChoiceField key={index} name="memoTypeName"
                        label={index === 0 ? "Memo request type" : `Memo request type ${index + 1}`}
                        choices={memoTypeOptions.map(option => option.label)} initial={value}
                        onValueChange={next => setEditedMemoTypes(memoTypes.map((type, position) => position === index ? next : type))}
                      />
                    ))}
                    <Button disabled={memoTypes.length >= 50} onClick={() => setEditedMemoTypes([...memoTypes, ""])}>
                      Add another type
                    </Button>
                    {memoTypes.length > 1 && <Button onClick={() => setEditedMemoTypes(memoTypes.slice(0, -1))}>
                      Remove last type
                    </Button>}
                  </div>
                ) : (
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
              {addingRequirements && (
                <>
                  {extraRequirements.map((index, position) => (
                    <fieldset className="plant-entry-section" key={index}>
                      <legend>Requirement {position + 2}</legend>
                      <div className="queue-editor-fields">
                        {config.data.fields.filter(field => requirementFields.includes(field.key)).map(field => (
                          <InputField
                            key={field.key}
                            field={{ ...field, key: field.key + "-" + index }}
                            initial=""
                            options={field.lookup ? config.data.options[field.lookup] ?? [] : []}
                          />
                        ))}
                      </div>
                      <Button onClick={() => setExtraRequirements(rows => rows.filter(row => row !== index))}>
                        Remove requirement
                      </Button>
                    </fieldset>
                  ))}
                  <div>
                    <Button disabled={mutation.isPending || extraRequirements.length >= 49}
                      onClick={() => setExtraRequirements(rows => [...rows, (rows.at(-1) ?? 0) + 1])}>
                      Add another requirement
                    </Button>
                  </div>
                </>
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
                {(error || mutation.isError) && (
                  <p className="error queue-save-error" role="alert">
                  {error ||
                    (mutation.error instanceof ApiError &&
                    mutation.error.status === 409
                      ? "A linked record changed or conflicts with an assignment. Refresh and try again."
                      : "Couldn’t save this assignment. Check the fields and try again.")}
                  </p>
                )}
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
  besidePlant = false,
}: {
  row: QueueRow;
  close: () => void;
  edit: (state: EditorState) => void;
  today: string;
  besidePlant?: boolean;
}) {
  const plants = uniquePlants((row.tdpComponentByProject ?? []).flatMap(componentPlants));
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={besidePlant ? "overlay plant-linked-overlay" : "overlay"} />
        <Dialog.Content className={besidePlant ? "details activity-details plant-linked-preview" : "details activity-details"}>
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
                <dd>{monthLabel(string(row, "etc"))}</dd>
              </div>
            </dl>
          </section>
          {!!plants.length && (
            <section>
              <h3>Linked power plants</h3>
              <ul>
                {plants.map(plant => <li key={plant.id}><TdpPlantLink plant={plant} /></li>)}
              </ul>
            </section>
          )}
          <section>
            <div className="queue-panel-heading">
              <h3>Project components</h3>
              <Button
                onClick={() => edit({ stage: "component", projectId: row.id, projectName: row.name ?? undefined })}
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
                        <dd>{monthLabel(string(component, "etc"))}</dd>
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

function GridRequirements({ study, edit }: { study: QueueRow; edit: (state: EditorState) => void }) {
  return (
    <section>
      <div className="queue-panel-heading">
        <h3>Grid connection requirements</h3>
        <Button onClick={() => edit({ stage: "connection", studyId: study.id })}>Add requirement</Button>
      </div>
      {study.category?.categories && <p>Category · {study.category.categories}</p>}
      {study.connectionRequirementByStudy?.length ? (
        <ul>
          {study.connectionRequirementByStudy.map(requirement => {
            const component = requirement.component;
            const project = component?.project;
            const name = [project?.name, component?.name].filter(Boolean).join(" / ");
            return (
              <li className="queue-component" key={requirement.id}>
                <div className="queue-panel-heading">
                  <strong>{string(requirement, "detailsOfGridConnectionRequirements") || "Connection requirement"}</strong>
                  <Button onClick={() => edit({ stage: "connection", row: requirement })}>Edit</Button>
                </div>
                {name && <p>TDP component{" "}{project?.id ? (
                  <DetailLink to={"/tdp-projects?" + new URLSearchParams({ record: project.id })}>{name}</DetailLink>
                ) : name}</p>}
                {component?.etc && <p>Component ETC {monthLabel(component.etc)}</p>}
              </li>
            );
          })}
        </ul>
      ) : <p>No requirements recorded.</p>}
    </section>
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
  const [sort, setSort] = useState({ column: 0, ascending: true });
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
  const matches = records.filter(
    (row) =>
      (!filter || statusOf(kind, row) === filter) &&
      (!term ||
        [
          title(row),
          row.engineer?.name,
          ...(row.plants ?? []).map((link) => link.target.name),
        ].some((value) => value?.toLowerCase().includes(term))),
  );
  const today = useManilaToday();
  function sortValue(row: QueueRow): string | number | null {
    if (sort.column === 0) return title(row);
    if (sort.column === 1) return row.engineer?.name ?? null;
    if (sort.column === 2) return statusOf(kind, row);
    const { start, due, clock } = schedule(kind, row, today);
    return [start, due, clock.days, clock.label][sort.column - 3] ?? null;
  }
  const rows = tdpOnly ? matches : matches
    .map(row => ({ row, value: sortValue(row) }))
    .sort((a, b) => {
      if (a.value == null) return b.value == null ? 0 : 1;
      if (b.value == null) return -1;
      const order = typeof a.value === "number" && typeof b.value === "number"
        ? a.value - b.value
        : String(a.value).localeCompare(String(b.value), "en-PH", { numeric: true, sensitivity: "base" });
      return sort.ascending ? order : -order;
    })
    .map(({ row }) => row);
  const totalPages = Math.max(1, Math.ceil(rows.length / perPage));
  const currentPage = Math.min(page, totalPages);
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
  return (
    <section className="queue">
      {!tdpOnly && (
        <header className="work-heading">
          <p className="eyebrow">Project Performance / Activities</p>
          <h1>Activities</h1>
        </header>
      )}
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
                  ? "TDP mother project"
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
                  {(tdpOnly ? ["Mother project", "Grid area", "ERC status", "Estimated completion", "Project components", "Actions"] : columns).map((label, index) => {
                    const heading = index === 2 ? tab.status : label;
                    if (tdpOnly || label === "Actions") return <th key={label} scope="col">{heading}</th>;
                    const active = sort.column === index;
                    const Icon = active ? (sort.ascending ? ArrowUp : ArrowDown) : ArrowUpDown;
                    return (
                      <th key={label} scope="col" aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}>
                        <button type="button" className="queue-sort-column" onClick={() => {
                          setSort(current => ({ column: index, ascending: current.column !== index || !current.ascending }));
                          setPage(1);
                        }}>
                          {heading} <Icon size={13} aria-hidden="true" />
                        </button>
                      </th>
                    );
                  })}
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
                            {!tdpOnly && (row.plants
                                  ?.map((link) => link.target.name)
                                  .filter(Boolean)
                                  .join(" · ") || "—")}
                          </small>
                        </th>
                        <td>
                          {kind === "tdp"
                            ? string(row, "gridArea") || "—"
                            : row.engineer?.name || "—"}
                        </td>
                        <td>{statusOf(kind, row)}</td>
                        {tdpOnly ? (
                          <>
                            <td className="work-date">{monthLabel(string(row, "etc"))}</td>
                            <td>
                              <div className="queue-toolbar-actions">
                                <span>{row.tdpComponentByProject?.length ?? 0}</span>
                                <Button onClick={() => setEditing({ stage: "component", projectId: row.id, projectName: row.name ?? undefined })}>
                                  <Plus size={15} /> Add component
                                </Button>
                              </div>
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="work-date">{displayDate(start)}</td>
                            <td className="work-date">{displayDate(due)}</td>
                            <td>{clock.days ?? "—"}</td>
                            <td><DeadlineStatus clock={clock} /></td>
                          </>
                        )}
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
        {tab.rule && <p className="work-rule">{tab.rule}</p>}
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
          clock={schedule(kind, selection, today).clock}
          close={() => setRecord(null)}
        >
          {kind === "sis-fs" && <GridRequirements study={selection} edit={state => {
            setEditing(state);
            setRecord(null);
          }} />}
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
            setNotice(activeEditor.stage === "component" ? "Component saved." : activeEditor.stage === "tdp" ? "Mother project saved." : "Assignment saved.");
          }}
        />
      )}
      {letters && (
        <MemoLettersPanel user={user} close={() => setLetters(false)} />
      )}
    </section>
  );
}

export function QueuePreview({
  stage, id, user, close, besidePlant = false, editable = besidePlant,
}: { stage: Tab; id: string; user: User; close: () => void; besidePlant?: boolean; editable?: boolean }) {
  const today = useManilaToday();
  const [editing, setEditing] = useState<EditorState | null>(null);
  const [saved, setSaved] = useState(false);
  const query = useQuery({
    queryKey: ["work-queue", user.id, stage, id],
    queryFn: async ({ signal }) => {
      const rows = await api<QueueRow[]>("/work-queue/" + stage + "?" + new URLSearchParams({ record: id }), { signal });
      return rows[0] ?? null;
    },
  });
  if (editing) {
    return (
      <QueueEditor
        state={editing}
        user={user}
        besidePlant={besidePlant}
        close={() => setEditing(null)}
        onSaved={() => {
          setSaved(true);
          setEditing(null);
        }}
      />
    );
  }
  const row = query.data;
  if (!row) {
    return (
      <Dialog.Root open onOpenChange={open => { if (!open) close(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className={besidePlant ? "overlay plant-linked-overlay" : "overlay"} />
          <Dialog.Content className={besidePlant ? "details activity-details plant-linked-preview" : "details activity-details"} aria-describedby={undefined}>
            <Dialog.Close asChild><Button className="close" aria-label="Close details"><X size={18} /></Button></Dialog.Close>
            <Dialog.Title>Record details</Dialog.Title>
            {query.isPending ? <p role="status">Loading details…</p> : (
              <p role="alert">This record couldn’t be loaded.{" "}<Button onClick={() => void query.refetch()}>Try again</Button></p>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }
  if (stage === "tdp") return <TdpDetails row={row} today={today} close={close} edit={setEditing} besidePlant={besidePlant} />;
  return (
    <Details row={stageEntry(stage, row)} clock={schedule(stage, row, today).clock}
      description={stageLabel(stage) + " record"} close={close} besidePlant={besidePlant}
      actions={editable && (
        <section className="activity-preview-actions" aria-label="Activity actions">
          <Button onClick={() => {
            setSaved(false);
            setEditing({ stage, row });
          }}>Edit activity</Button>
          {saved && <p className="plant-message" role="status">Activity saved.</p>}
        </section>
      )}>
      {stage === "sis-fs" && <GridRequirements study={row} edit={setEditing} />}
    </Details>
  );
}

export function TdpProjectList() {
  const [params, setParams] = useSearchParams();
  const components = params.get("view") === "components" && !params.has("record");
  return (
    <section>
      <header className="work-heading"><h1>TDP Project List</h1></header>
      <div className="queue-tabs" role="group" aria-label="TDP project view">
        <Button aria-pressed={!components} onClick={() => { if (components) setParams({}); }}>
          Mother Projects
        </Button>
        <Button aria-pressed={components} onClick={() => { if (!components) setParams({ view: "components" }); }}>
          Project Components
        </Button>
      </div>
      {components ? <TdpComponents /> : <WorkQueue tdpOnly />}
    </section>
  );
}

function TdpComponents() {
  const user = useOutletContext<User>();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [region, setRegion] = useState("");
  const [ercStatus, setErcStatus] = useState("");
  const [editing, setEditing] = useState<QueueRow | null>(null);
  const [saved, setSaved] = useState(false);
  const query = useQuery({
    queryKey: ["work-queue", user.id, "component"],
    queryFn: async ({ signal }) => {
      const [records, fields] = await Promise.all([
        allPages<QueueRow>("/work-queue/component", signal),
        api<{ edit: Field[] }>("/work-queue/fields/tdp", { signal }),
      ]);
      return { records, fields: fields.edit };
    },
  });

  const term = search.trim().toLowerCase();
  const records = query.data?.records ?? [];
  const regionOf = (row: QueueRow) => row.project?.gridArea?.trim() || "Unclassified";
  const statusOfComponent = (row: QueueRow) => row.project?.ercStatus?.trim() || "Not recorded";
  const options = (key: string, values: string[]) =>
    [...new Set([...(query.data?.fields.find(field => field.key === key)?.choices ?? []), ...values])];
  const regions = options("gridArea", records.map(regionOf));
  const statuses = options("ercStatus", records.map(statusOfComponent));
  const candidates = records.filter((row) =>
    (!region || regionOf(row) === region) &&
    (!term || [row.name, row.project?.name, ...componentPlants(row).map(plant => plant.name)]
      .some(value => value?.toLowerCase().includes(term))),
  );
  const statusCounts = new Map<string, number>();
  for (const row of candidates) {
    const status = statusOfComponent(row);
    statusCounts.set(status, (statusCounts.get(status) ?? 0) + 1);
  }
  const rows = ercStatus ? candidates.filter(row => statusOfComponent(row) === ercStatus) : candidates;
  function changeStatus(status: string) {
    setErcStatus(status);
    setPage(1);
  }
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const current = Math.min(page, pages);
  const percent = (value: unknown) => typeof value === "number" ? value + "%" : "—";

  return (
    <section className="queue">
      {query.isSuccess && (
        <section className="queue-counts" aria-label="ERC status counts">
          <button type="button" aria-pressed={!ercStatus} onClick={() => changeStatus("")}>
            <span>Total components</span><strong>{candidates.length}</strong>
          </button>
          {statuses.map(status => (
            <button key={status} type="button" aria-pressed={ercStatus === status}
              onClick={() => changeStatus(ercStatus === status ? "" : status)}>
              <span>{status}</span><strong>{statusCounts.get(status) ?? 0}</strong>
            </button>
          ))}
        </section>
      )}
      <div className="work-card">
        <div className="directory-toolbar">
          <label className="directory-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search TDP components"
              placeholder="Search component, project or plant"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
        <div className="directory-filters" role="group" aria-label="TDP component filters">
          <label className="directory-region">
            Region
            <select value={region} onChange={event => {
              setRegion(event.target.value);
              setPage(1);
            }}>
              <option value="">All regions</option>
              {regions.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="directory-region">
            ERC Status
            <select value={ercStatus} onChange={event => changeStatus(event.target.value)}>
              <option value="">All statuses</option>
              {statuses.map(value => <option key={value}>{value}</option>)}
            </select>
          </label>
        </div>
        {saved && <p className="directory-notice" role="status">Component saved.</p>}
        {query.isPending ? (
          <p className="work-empty" role="status">Loading TDP components…</p>
        ) : query.isError ? (
          <div className="work-empty" role="alert">
            Couldn’t load TDP components.
            <Button onClick={() => void query.refetch()}>Try again</Button>
          </div>
        ) : rows.length ? (
          <div className="work-scroll" role="region" aria-label="TDP project components" tabIndex={0}>
            <table className="work-table">
              <thead>
                <tr>
                  {["Component", "Mother project", "Region", "ERC status", "Linked power plants", "Preconstruction", "Construction", "Actions", "ETC"].map(label => (
                    <th key={label} scope="col">{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice((current - 1) * perPage, current * perPage).map(row => (
                  <tr key={row.id}>
                    <th scope="row">{row.name || "Unnamed component"}</th>
                    <td>{row.project ? (
                      <DetailLink className="work-record" to={"/tdp-projects?record=" + row.project.id}>
                        {row.project.name || "Unnamed mother project"} <ArrowUpRight size={14} aria-hidden="true" />
                      </DetailLink>
                    ) : "Unassigned"}</td>
                    <td>{regionOf(row)}</td>
                    <td>{statusOfComponent(row)}</td>
                    <td className="tdp-linked-plants">
                      {uniquePlants(componentPlants(row)).map(plant => <TdpPlantLink key={plant.id} plant={plant} />)}
                      {componentPlants(row).length === 0 && "—"}
                    </td>
                    <td>{percent(row.preconActivities)}</td>
                    <td>{percent(row.constructionCompletion)}</td>
                    <td><Button onClick={() => { setSaved(false); setEditing(row); }}>Edit</Button></td>
                    <td className="work-date">{monthLabel(string(row, "etc"))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="work-empty">{term || region || ercStatus ? "No matching components." : "No TDP components recorded."}</p>
        )}
        {pages > 1 && (
          <div className="work-pager">
            <span>Page {current} of {pages}</span>
            <Button disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</Button>
            <Button disabled={current === pages} onClick={() => setPage(current + 1)}>Next</Button>
          </div>
        )}
      </div>
      {editing && (
        <QueueEditor
          state={{ stage: "component", row: editing }}
          user={user}
          close={() => setEditing(null)}
          onSaved={() => { setEditing(null); setSaved(true); }}
        />
      )}
    </section>
  );
}
