import { DetailLink } from "./detail-links";
import {
  lazy,
  Suspense,
  useDeferredValue,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { Dialog, DropdownMenu, Tabs } from "radix-ui";
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  Download,
  FileSpreadsheet,
  FolderOpen,
  Plus,
  Search,
  X,
} from "lucide-react";
import { api, ApiError, type Summary, type User } from "./lib/api";
import { headers, parsePlantRows } from "./lib/plant-import";
import { monthLabel } from "./lib/readiness";
import { activityClock } from "./lib/activity-clock";
import { useManilaToday } from "./lib/use-manila-today";
import { DeadlineStatus } from "./activities";
import { Button } from "./components/ui/button";
import {
  PlantFilters,
  describePowerPlantFilters,
  plantFilterQuery,
  type PlantFilterValues,
} from "./components/plant-filters";
import type { MapPlant } from "./plant-map";
import { EditPlant } from "./engineer-workload";
import {
  PlantEntryFields,
  readPlantEntry,
  usePlantEntryOptions,
  type ManualPlantInput,
} from "./components/plant-entry-fields";
import "./plant-directory.css";

const PlantMap = lazy(() => import("./plant-map"));
const PlantCapacityChart = lazy(() => import("./components/plant-capacity-chart"));
const QueueEditor = lazy(() => import("./work-queue").then(({ QueueEditor }) => ({ default: QueueEditor })));
const connectionActivity = { stage: "connection", tab: "tdp", label: "Grid Connection Requirement" } as const;
const plantActivityTypes = [
  { stage: "pass", tab: "otca", label: "OTCA / PASS" },
  { stage: "cota", tab: "cota", label: "COTA" },
  { stage: "sis-fs", tab: "sis-fs", label: "SIS / FS" },
  connectionActivity,
  { stage: "memos", tab: "memo", label: "Memo" },
] as const;
const locationCapacityFormat = new Intl.NumberFormat("en-PH", { maximumFractionDigits: 6 });
type RegionSummary = {
  capacityByPlantType: Summary["capacityByPlantType"];
  plantsByNgcpLocation: {
    region: string | null;
    plantCount: number;
    capacityMw: number;
    districts: { district: string | null; plantCount: number; capacityMw: number }[];
  }[];
  totalRatedCapacityMwac: number | null;
  plantsWithRatedCapacity: number;
  totalPlants: number;
};

type Plant = {
  id: string;
  name: string | null;
  company: string | null;
  plantStatus: string | null;
  doeTargetCod: string | null;
  legacyId: number | null;
  completionPercent: string | number | null;
  latestCod: string | null;
  effectiveCod?: string | null;
  includedInDoeTaskForce200Projects: string | null;
  gea: { geaStatus: string | null } | null;
  doeStatus: string | null;
  calculatedPlanningRiskStatus?: string;
  sisExempted?: boolean;
  connectionStatus: { classification: string | null } | null;
  connectionSubstation?: { substationName: string | null } | null;
  voltageLevel?: string | null;
  connectionConfiguration?: string | null;
  proposedConnectionScheme?: string | null;
  assignments?: { engineer: { id: string } }[];
  groupImplementor: string | null;
  ratedMwacCapacityAsPerDoeFile: number | null;
  type: { plantType: string | null } | null;
  locations: {
    target: { province: string | null; municipality: string | null };
  }[];
};
type Otca = {
  id: string;
  legacyId: number | null;
  number: number | null;
  status: string | null;
  cotaStatus: string | null;
  cotaStartDate: string | null;
  cotaStopDate: string | null;
  cotaResumeDate: string | null;
  cotaSubmissionDateForReview: string | null;
  cotaDashUploadingDate: string | null;
  cotaReleasedDateToRra: string | null;
  cotaDashLink: string | null;
  cotaDocumentLink: string | null;
  applicationDate: string | null;
};
type Study = {
  sisDashLink: string | null;
  sisDocumentLink: string | null;
  id: string;
  legacyId: number | null;
  sisCode: string | null;
  sisReportType: string | null;
  status: string | null;
  fsStatus: string | null;
  connectionRequirementByStudy: {
    id: string;
    detailsOfGridConnectionRequirements: string | null;
    component: { name: string | null } | null;
  }[];
};
type Memo = {
  id: string;
  title: string | null;
  status: string | null;
  dateAssigned: string | null;
};
type Connection = {
  id: string;
  studyId: string | null;
  componentId: string | null;
  study?: { sisCode: string | null } | null;
  detailsOfGridConnectionRequirements: string | null;
  component: {
    name: string | null;
    etc: string | null;
    project: {
      id: string;
      name: string | null;
      ercStatus: string | null;
      etc: string | null;
    } | null;
  } | null;
};

const limit = 20;
const activityLink = (tab: string, record: string) =>
  "/activities?" + new URLSearchParams({ tab, record });
const dateFormat = new Intl.DateTimeFormat("en-PH", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
const formatDate = (date: string | null) =>
  date && Number.isFinite(Date.parse(date))
    ? dateFormat.format(new Date(date))
    : "—";
const locations = (plant: Plant) =>
  [
    ...new Set(
      plant.locations
        .map(({ target }) =>
          [target.municipality, target.province].filter(Boolean).join(", "),
        )
        .filter(Boolean),
    ),
  ].join(" · ");
const capacity = (value: number | null) =>
  value == null
    ? "—"
    : new Intl.NumberFormat("en-PH", { maximumFractionDigits: 10 }).format(
        value,
      ) + " MWac";
const validId = (id: string | null): id is string =>
  Boolean(id && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id));

function Panel({
  title,
  description,
  close,
  children,
  wide = false,
  entryForm = false,
}: {
  title: string;
  description: string;
  close: () => void;
  children: ReactNode;
  wide?: boolean;
  entryForm?: boolean;
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className={
            wide
              ? "details plant-details"
              : entryForm
                ? "plant-modal plant-entry-modal"
                : "plant-modal"
          }
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLElement>("[data-plant-focus]")?.focus();
          }}
        >
          <Dialog.Close asChild>
            <Button className="close" aria-label="Close">
              <X size={19} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{description}</Dialog.Description>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
function Status({ value }: { value: string | null }) {
  return value ? (
    <span className="plant-status">{value}</span>
  ) : (
    <span className="plant-muted">—</span>
  );
}
function Pagination({
  page,
  next,
  change,
}: {
  page: number;
  next: boolean;
  change: (page: number) => void;
}) {
  return (
    <div className="plant-pagination">
      <span>Page {page}</span>
      <div>
        <Button disabled={page <= 1} onClick={() => change(page - 1)}>
          Previous
        </Button>
        <Button disabled={!next} onClick={() => change(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}
function ApplicationLinks({ stage, dash, document }: {
  stage: "COTA" | "SIS";
  dash: string | null;
  document: string | null;
}) {
  const links = [
    { label: stage + " DASH link", value: dash },
    { label: stage + " document link", value: document },
  ].flatMap(({ label, value }) => {
    const url = value ? URL.parse(value.trim()) : null;
    return url && (url.protocol === "https:" || url.protocol === "http:")
      ? [{ label, href: url.href }]
      : [];
  });
  if (!links.length) return null;
  return (
    <div className="plant-application-links">
      {links.map(({ label, href }) => (
        <a key={label} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
      ))}
    </div>
  );
}

function LinkedRecords<T extends { id: string }>({
  user,
  plant,
  type,
  empty,
  render,
}: {
  user: User;
  plant: string;
  type: string;
  empty: string;
  render: (row: T) => ReactNode;
}) {
  const [page, setPage] = useState(1);
  const query = useQuery({
    queryKey: ["plant-links", user.id, plant, type, page],
    queryFn: ({ signal }) =>
      api<T[]>(`/plants/${plant}/${type}?page=${page}&limit=${limit}`, {
        signal,
      }),
  });
  if (query.isPending)
    return (
      <p className="plant-message" role="status">
        Loading linked records…
      </p>
    );
  if (query.isError)
    return (
      <p className="plant-message" role="alert">
        Linked records couldn’t be loaded.{" "}
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </p>
    );
  return (
    <>
      {query.data.length ? (
        <ul className="plant-references">
          {query.data.map((row) => (
            <li key={row.id}>{render(row)}</li>
          ))}
        </ul>
      ) : (
        <p className="plant-message">{empty}</p>
      )}
      {(page > 1 || query.data.length === limit) && (
        <Pagination
          page={page}
          next={query.data.length === limit}
          change={setPage}
        />
      )}
    </>
  );
}
function PlantDetails({
  id,
  user,
  close,
  edit,
  children,
}: {
  id: string;
  user: User;
  close: () => void;
  edit: () => void;
  children?: ReactNode;
}) {
  const today = useManilaToday();
  const [activity, setActivity] = useState<((typeof plantActivityTypes)[number] & { requirement?: Connection }) | null>(null);
  const [linkedTab, setLinkedTab] = useState("otca");
  const [activityNotice, setActivityNotice] = useState("");
  const plant = useQuery({
    queryKey: ["directory-plant", user.id, id],
    queryFn: ({ signal }) => api<Plant>("/plants/" + id, { signal }),
  });
  const record = plant.data;
  return (
    <Panel
      title={record?.name || "Plant details"}
      description={
        record?.company || "Plant profile and linked project records"
      }
      close={close}
      wide
    >
      {plant.isPending && (
        <p className="plant-message" role="status">
          Loading plant details…
        </p>
      )}
      {plant.isError && (
        <p className="plant-message" role="alert">
          This plant couldn’t be loaded.{" "}
          <Button onClick={() => void plant.refetch()}>Try again</Button>
        </p>
      )}
      {record && (
        <>
          <div className="directory-actions">
            {(user.role === "MANAGER" ||
              (user.role === "ENGINEER" &&
                record.assignments?.some(({ engineer }) => engineer.id === user.id))) && (
              <Button onClick={edit}>Edit plant</Button>
            )}
            <DropdownMenu.Root modal={false}>
              <DropdownMenu.Trigger asChild>
                <Button className="primary"><Plus size={16} /> Add activity</Button>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content className="directory-filter-menu" align="start" sideOffset={6}>
                  {plantActivityTypes.map((type) => (
                    <DropdownMenu.Item
                      key={type.stage}
                      className="directory-filter-option"
                      onSelect={() => {
                        setActivityNotice("");
                        setActivity(type);
                      }}
                    >
                      {type.label}
                    </DropdownMenu.Item>
                  ))}
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
          </div>
          {activityNotice && <p className="plant-message" role="status">{activityNotice}</p>}
          {activity && (
            <Suspense fallback={<p className="plant-message" role="status">Loading activity form…</p>}>
              <QueueEditor
                state={{
                  stage: activity.stage,
                  plant: { id, name: record.name || "Unnamed plant" },
                  row: activity.requirement ? {
                    id: activity.requirement.id,
                    studyId: activity.requirement.studyId,
                    componentId: activity.requirement.componentId,
                    detailsOfGridConnectionRequirements: activity.requirement.detailsOfGridConnectionRequirements,
                    legacyId: null,
                    status: null,
                  } : undefined,
                }}
                user={user}
                close={() => setActivity(null)}
                onSaved={() => {
                  setLinkedTab(activity.tab);
                  setActivityNotice(activity.label + " saved.");
                  setActivity(null);
                }}
              />
            </Suspense>
          )}
          <dl className="plant-facts">
            <div>
              <dt>Plant type</dt>
              <dd>{record.type?.plantType || "—"}</dd>
            </div>
            <div>
              <dt>Rated capacity</dt>
              <dd>{capacity(record.ratedMwacCapacityAsPerDoeFile)}</dd>
            </div>
            <div>
              <dt>Location</dt>
              <dd>{locations(record) || "—"}</dd>
            </div>
            <div>
              <dt>DOE target COD</dt>
              <dd>{monthLabel(record.doeTargetCod)}</dd>
            </div>
            {record.connectionSubstation?.substationName && (
              <div>
                <dt>Connection substation</dt>
                <dd>{record.connectionSubstation.substationName}</dd>
              </div>
            )}
            <div>
              <dt>Voltage level</dt>
              <dd>{record.voltageLevel?.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Connection configuration</dt>
              <dd>{record.connectionConfiguration?.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Proposed connection scheme</dt>
              <dd>{record.proposedConnectionScheme?.trim() || "—"}</dd>
            </div>
            <div>
              <dt>Plant status</dt>
              <dd>
                <Status value={record.plantStatus} />
              </dd>
            </div>
            <div>
              <dt>Planning risk status</dt>
              <dd><Status value={record.calculatedPlanningRiskStatus ?? null} /></dd>
            </div>
          </dl>
          {children}
          <details className="plant-source">
            <summary>DOE and legacy record fields</summary>
            <dl className="plant-facts">
              <div>
                <dt>Plant completion</dt>
                <dd>
                  {record.completionPercent == null
                    ? "—"
                    : record.completionPercent + "%"}
                </dd>
              </div>
              <div>
                <dt>Latest COD</dt>
                <dd>{monthLabel(record.effectiveCod ?? record.latestCod)}</dd>
              </div>
              <div>
                <dt>DOE Task Force 200</dt>
                <dd>{record.includedInDoeTaskForce200Projects || "—"}</dd>
              </div>
              <div>
                <dt>GEA status</dt>
                <dd>{record.gea?.geaStatus || "—"}</dd>
              </div>
              <div>
                <dt>DOE status</dt>
                <dd>{record.doeStatus || "—"}</dd>
              </div>
              <div>
                <dt>Plant connection status (EDD)</dt>
                <dd>{record.connectionStatus?.classification || "—"}</dd>
              </div>
              <div>
                <dt>Group implementor</dt>
                <dd>{record.groupImplementor || "—"}</dd>
              </div>
            </dl>
          </details>
          <h3>Linked records</h3>
          <Tabs.Root value={linkedTab} onValueChange={setLinkedTab} className="plant-tabs">
            <Tabs.List aria-label="Linked record type">
              <Tabs.Trigger value="otca">OTCA / PASS</Tabs.Trigger>
              <Tabs.Trigger value="cota">COTA</Tabs.Trigger>
              <Tabs.Trigger value="sis-fs">SIS/FS</Tabs.Trigger>
              <Tabs.Trigger value="tdp">Grid Connection Requirements</Tabs.Trigger>
              <Tabs.Trigger value="memo">Memos</Tabs.Trigger>
            </Tabs.List>
            <Tabs.Content value="otca">
              <LinkedRecords<Otca>
                user={user}
                plant={id}
                type="otca"
                empty="No OTCA applications are available for this plant."
                render={(row) => (
                  <>
                    <DetailLink besidePlant
                      className="work-record"
                      to={activityLink("pass", row.id)}
                    >
                      {row.number != null
                        ? "OTCA " + row.number
                        : row.legacyId != null
                          ? "OTCA record #" + row.legacyId
                          : "OTCA application"}
                    </DetailLink>
                    <Status value={row.status} />
                    <p>Application date {formatDate(row.applicationDate)}</p>
                    {[
                      row.cotaStatus,
                      row.cotaStartDate,
                      row.cotaStopDate,
                      row.cotaResumeDate,
                      row.cotaSubmissionDateForReview,
                      row.cotaDashUploadingDate,
                      row.cotaReleasedDateToRra,
                    ].some((value) => value != null) && (
                      <p>
                        <DetailLink besidePlant
                          className="work-record"
                          to={activityLink("cota", row.id)}
                        >
                          Open COTA stage
                        </DetailLink>
                      </p>
                    )}
                  </>
                )}
              />
            </Tabs.Content>
            <Tabs.Content value="cota">
              <LinkedRecords<Otca>
                user={user}
                plant={id}
                type="cota"
                empty="No COTA stages are linked to this plant."
                render={(row) => {
                  const clock = activityClock("otca", row.cotaStartDate, row.cotaReleasedDateToRra, today,
                    /^(completed|closed|cancelled|exempted)$/i.test(row.cotaStatus?.trim() ?? ""),
                    row.cotaStopDate, row.cotaResumeDate);
                  return <>
                    <DetailLink besidePlant className="work-record" to={activityLink("cota", row.id)}>
                      {row.number != null ? "COTA · OTCA " + row.number : "COTA stage"}
                    </DetailLink>
                    <Status value={row.cotaStatus} />
                    {clock.label === "Stop Time" && <DeadlineStatus clock={{ ...clock, tone: "amber" }} />}
                    <p>COTA start date {formatDate(row.cotaStartDate)}</p>
                    <ApplicationLinks stage="COTA" dash={row.cotaDashLink} document={row.cotaDocumentLink} />
                  </>;
                }}
              />
            </Tabs.Content>
            <Tabs.Content value="sis-fs">
              {record.sisExempted && <p className="plant-message">SIS status <Status value="Exempted" /></p>}
              <LinkedRecords<Study>
                user={user}
                plant={id}
                type="sis-fs"
                empty="No SIS/FS applications are available for this plant."
                render={(row) => (
                  <>
                    <DetailLink besidePlant
                      className="work-record"
                      to={activityLink("sis-fs", row.id)}
                    >
                      {row.sisCode ||
                        (row.legacyId == null
                          ? "SIS/FS application"
                          : "SIS/FS record #" + row.legacyId)}
                    </DetailLink>
                    <Status value={row.status} />
                    {row.connectionRequirementByStudy?.map((requirement) => (
                      <p key={requirement.id}>
                        {requirement.detailsOfGridConnectionRequirements?.trim() ||
                          requirement.component?.name || "Grid connection requirement"}
                      </p>
                    ))}
                    {row.sisReportType && <p>{row.sisReportType}</p>}
                    {row.fsStatus && <p>FS status {row.fsStatus}</p>}
                    <ApplicationLinks stage="SIS" dash={row.sisDashLink} document={row.sisDocumentLink} />
                  </>
                )}
              />
            </Tabs.Content>
            <Tabs.Content value="memo">
              <LinkedRecords<Memo>
                user={user}
                plant={id}
                type="memos"
                empty="No memos are available for this plant."
                render={(row) => (
                  <>
                    <DetailLink besidePlant
                      className="work-record"
                      to={activityLink("memos", row.id)}
                    >
                      {row.title || "Untitled memo"}
                    </DetailLink>
                    <Status value={row.status} />
                    <p>Assigned {formatDate(row.dateAssigned)}</p>
                  </>
                )}
              />
            </Tabs.Content>
            <Tabs.Content value="tdp">
              <div className="directory-actions">
                <Button onClick={() => {
                  setActivityNotice("");
                  setActivity(connectionActivity);
                }}><Plus size={16} aria-hidden="true" /> Add requirement</Button>
              </div>
              <LinkedRecords<Connection>
                user={user}
                plant={id}
                type="connections"
                empty="No transmission connection requirements are linked to this plant."
                render={(row) => {
                  const project = row.component?.project;
                  const componentName = row.component?.name || project?.name || "TDP component";
                  return (
                    <>
                      <strong>{row.detailsOfGridConnectionRequirements || "Connection requirement"}</strong>
                      <Button onClick={() => {
                        setActivityNotice("");
                        setActivity({ ...connectionActivity, requirement: row });
                      }}>Edit</Button>
                      {row.studyId && (
                        <p>SIS/FS report{" "}<DetailLink besidePlant className="work-record" to={activityLink("sis-fs", row.studyId)}>
                          {row.study?.sisCode || "Open SIS/FS report"}
                        </DetailLink></p>
                      )}
                      {row.component && (
                        <p>TDP component{" "}{project ? (
                          <DetailLink besidePlant className="work-record" to={"/tdp-projects?" + new URLSearchParams({ record: project.id })}>
                            {componentName}
                          </DetailLink>
                        ) : componentName}</p>
                      )}
                      {project?.ercStatus && <Status value={project.ercStatus} />}
                      {row.component && (
                        <p>Component ETC {formatDate(row.component.etc)}</p>
                      )}
                    </>
                  );
                }}
              />
            </Tabs.Content>
          </Tabs.Root>
        </>
      )}
    </Panel>
  );
}

export function PlantPreview({ id, user, close, children }: { id: string; user: User; close: () => void; children?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  if (editing) {
    return <EditPlant id={id} user={user} close={() => setEditing(false)} saved={() => setEditing(false)} />;
  }
  return <PlantDetails id={id} user={user} close={close} edit={() => setEditing(true)}>{children}</PlantDetails>;
}

function PlantEntry({
  mode,
  user,
  close,
  complete,
}: {
  mode: "manual" | "import";
  user: User;
  close: () => void;
  complete: (count: number) => void;
}) {
  const [preview, setPreview] = useState<ReturnType<
    typeof parsePlantRows
  > | null>(null);
  const [readError, setReadError] = useState("");
  const [reading, setReading] = useState(false);
  const cache = useQueryClient();
  const options = usePlantEntryOptions(user.id, mode === "manual");
  const mutation = useMutation({
    mutationFn: async (rows: ManualPlantInput[]) => {
      if (mode === "import")
        return (
          await api<{ created: number }>("/plants/import", {
            method: "POST",
            body: { rows },
          })
        ).created;
      await api("/plants", { method: "POST", body: rows[0] });
      return 1;
    },
    onSuccess: (count) => {
      void cache.invalidateQueries({
        predicate: (query) =>
          query.queryKey[1] === user.id &&
          [
            "plant-directory",
            "plant-map",
            "plant-region-summary",
            "plant-entry-options",
            "plant-filter-options",
            "summary",
            "timeline",
            "workload-projects",
            "engineer-roster",
          ].includes(String(query.queryKey[0])),
      });
      complete(count);
    },
  });
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mode === "import") {
      if (preview?.rows.length && !preview.errors.length && !reading)
        mutation.mutate(preview.rows);
      return;
    }
    if (!options.isSuccess) return;
    const plant = readPlantEntry(new FormData(event.currentTarget));
    if (!plant.name) return setReadError("Enter a plant name.");
    if (plant.location && (!plant.location.municipality || !plant.location.province)) {
      return setReadError("Enter both the city or municipality and the province.");
    }
    setReadError("");
    mutation.mutate([plant]);
  }
  async function readWorkbook(file?: File) {
    mutation.reset();
    setPreview(null);
    setReadError("");
    if (!file) return;
    if (!/\.xlsx$/i.test(file.name) || file.size > 2_000_000)
      return setReadError("Choose an .xlsx file up to 2 MB.");
    setReading(true);
    try {
      const { readSheet } = await import("read-excel-file/browser");
      const rows = await readSheet(file, 1).catch(() => {
        throw new Error(
          "This workbook couldn’t be read. Save it as an .xlsx file and try again.",
        );
      });
      setPreview(parsePlantRows(rows));
    } catch (error) {
      setReadError(
        error instanceof Error
          ? error.message
          : "The workbook couldn’t be read.",
      );
    } finally {
      setReading(false);
    }
  }
  const error =
    mutation.error instanceof ApiError && mutation.error.status === 409
      ? "This import contains a duplicate, or a matching plant and developer already exists in the directory."
      : mutation.error instanceof ApiError && mutation.error.status === 403
        ? "Your account does not have permission to create these plants."
        : mutation.isError
          ? "Plant records couldn’t be saved. Check the fields and try again."
          : "";
  return (
    <Panel
      entryForm={mode === "manual"}
      title={mode === "manual" ? "Add power plant" : "Import power plants"}
      description={
        mode === "manual"
          ? user.role === "ENGINEER"
            ? "The plant will be assigned to you."
            : "Enter the plant’s project information and DOE classification."
          : "Review the first worksheet before creating plant records."
      }
      close={() => {
        if (!mutation.isPending) close();
      }}
    >
      <form onSubmit={submit} className="plant-form">
        {mode === "manual" ? (
          <PlantEntryFields query={options} />
        ) : (
          <>
            <div className="import-guide">
              <strong>Worksheet columns</strong>
              <p>Use Plant Name in row 1. The other columns are optional.</p>
              <code>
                {headers
                  .map((header) =>
                    header
                      .replace(/\b\w/g, (letter) => letter.toUpperCase())
                      .replace("Mwac", "MWac")
                      .replace("Doe", "DOE")
                      .replace("Cod", "COD"),
                  )
                  .join(" · ")}
              </code>
            </div>
            <label className="import-file">
              <FileSpreadsheet size={21} /> Excel workbook{" "}
              <input
                type="file"
                accept=".xlsx"
                disabled={reading || mutation.isPending}
                onChange={(event) => void readWorkbook(event.target.files?.[0])}
              />
              <span>Up to 100 plants and 2 MB</span>
            </label>
            {reading && <p role="status">Reading worksheet…</p>}
            {preview && (
              <div className="import-preview">
                {preview.errors.length ? (
                  <>
                    <strong role="alert">
                      Fix {preview.errors.length}{" "}
                      {preview.errors.length === 1 ? "row" : "rows"} before
                      importing.
                    </strong>
                    <ul>
                      {preview.errors.map((issue) => (
                        <li key={issue}>{issue}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <>
                    <strong>
                      {preview.rows.length}{" "}
                      {preview.rows.length === 1 ? "plant" : "plants"} ready to
                      import
                    </strong>
                    <ul>
                      {preview.rows.slice(0, 5).map((row) => (
                        <li key={JSON.stringify([row.name, row.company])}>
                          {row.name}
                          {row.company ? " · " + row.company : ""}
                        </li>
                      ))}
                      {preview.rows.length > 5 && (
                        <li>And {preview.rows.length - 5} more</li>
                      )}
                    </ul>
                  </>
                )}
              </div>
            )}
          </>
        )}
        {(readError || error) && (
          <p className="error" role="alert">
            {readError || error}
          </p>
        )}
        <div className="plant-form-actions">
          <Button disabled={mutation.isPending} onClick={close}>
            Cancel
          </Button>
          <Button
            className="primary"
            type="submit"
            disabled={
              mutation.isPending ||
              (mode === "manual" && !options.isSuccess) ||
              (mode === "import" &&
                (!preview?.rows.length || !!preview.errors.length || reading))
            }
          >
            {mutation.isPending
              ? "Saving…"
              : mode === "manual"
                ? "Add plant"
                : "Import plants"}
          </Button>
        </div>
      </form>
    </Panel>
  );
}

export function PowerPlants() {
  const user = useOutletContext<User>();
  const [params, setParams] = useSearchParams();
  const selected = params.get("plant");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<PlantFilterValues>({});
  const queryText = useDeferredValue(search.trim());
  const [pagination, setPagination] = useState({ term: "", page: 1 });
  const page = pagination.term === queryText ? pagination.page : 1;
  const [entry, setEntry] = useState<"manual" | "import" | null>(null);
  const [editingPlant, setEditingPlant] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [expandedRegion, setExpandedRegion] = useState<{ name: string | null } | null>(null);
  const hasFilters = Boolean(plantFilterQuery(filters));
  const filterQuery = plantFilterQuery(filters, queryText);
  const exportPlants = useMutation({
    mutationFn: async (query: string) => {
      const summaryRequest = Promise.all([
        api<RegionSummary>("/plants/region-summary?" + query),
        describePowerPlantFilters(query),
      ]);
      const [summary, filterRows] = await summaryRequest;
      const params = new URLSearchParams(query);
      params.set("limit", "100");
      const plants: Plant[] = [];
      for (let page = 1; ; page++) {
        params.set("page", String(page));
        const batch = await api<Plant[]>("/plants?" + params);
        plants.push(...batch);
        if (batch.length < 100) break;
        if (page === 10000) throw new Error("Export exceeds the plant directory page limit.");
      }
      const { downloadPlants } = await import("./lib/plant-export");
      downloadPlants([
        {
          name: "Summary", widths: [34, 58], rows: [
            ["Metric", "Value"],
            ["Total plants", summary.totalPlants],
            ["Total rated capacity (MWac)", summary.totalRatedCapacityMwac],
            ["Plants with rated capacity", summary.plantsWithRatedCapacity],
            [], ["Applied filter", "Selection"], ...filterRows,
          ],
        },
        {
          name: "NGCP Region and District", widths: [25, 28, 17, 30], rows: [
            ["NGCP Region", "NGCP District", "Total Plants", "Total Rated Capacity (MWac)"],
            ...summary.plantsByNgcpLocation.flatMap(({ region, plantCount, capacityMw, districts }) => [
              [region ?? "Unassessed", "Region subtotal", plantCount, capacityMw],
              ...districts.map(district => [
                region ?? "Unassessed", district.district ?? "Unclassified", district.plantCount, district.capacityMw,
              ]),
            ]),
            ["Grand total", null, summary.totalPlants, summary.totalRatedCapacityMwac],
          ],
        },
        {
          name: "Power Plants", widths: [56, 34, 20, 33, 24, 16, 32, 20, 24], filter: true, rows: [
            ["Power Plant", "Developer / Company", "Plant Type", "Location", "Rated Capacity (MWac)", "Latest COD", "Plant Status", "DOE Status", "DOE Task Force 200"],
            ...plants.map(plant => {
              const cod = plant.effectiveCod ?? plant.latestCod;
              return [
              plant.name, plant.company, plant.type?.plantType, locations(plant),
              plant.ratedMwacCapacityAsPerDoeFile, cod ? new Date(cod.slice(0, 10) + "T00:00:00Z") : null,
              plant.plantStatus, plant.doeStatus, plant.includedInDoeTaskForce200Projects,
              ];
            }),
          ],
        },
      ]);
    },
  });
  const regionalSummary = useQuery({
    queryKey: ["plant-region-summary", user.id, filterQuery],
    queryFn: ({ signal }) =>
      api<RegionSummary>("/plants/region-summary?" + filterQuery, { signal }),
  });
  const list = useQuery({
    queryKey: ["plant-directory", user.id, filterQuery, page],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(filterQuery);
      params.set("page", String(page));
      params.set("limit", String(limit));
      return api<Plant[]>("/plants?" + params, { signal });
    },
  });
  const mapPlants = useQuery({
    queryKey: ["plant-map", user.id, filterQuery],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams(filterQuery);
      params.set("limit", "100");
      const plants: MapPlant[] = [];
      for (let page = 1; ; page++) {
        params.set("page", String(page));
        const batch = await api<MapPlant[]>("/plants/map?" + params, {
          signal,
        });
        plants.push(...batch);
        if (batch.length < 100) return plants;
      }
    },
  });
  const canCreate = user.role === "MANAGER" || user.role === "ENGINEER";
  const remember = (element: HTMLElement) => {
    document
      .querySelector("[data-plant-focus]")
      ?.removeAttribute("data-plant-focus");
    element.setAttribute("data-plant-focus", "");
  };
  return (
    <section className="plant-directory" aria-label="Power Plants">
      <div className="directory-actions plant-directory-actions">
        <Button disabled={exportPlants.isPending} onClick={() => exportPlants.mutate(filterQuery)}>
          <Download size={17} aria-hidden="true" /> {exportPlants.isPending ? "Exporting…" : "Export to Excel"}
        </Button>
        {canCreate && (
          <>
            <Button
              onClick={(event) => {
                remember(event.currentTarget);
                setEntry("import");
              }}
            >
              <FileSpreadsheet size={17} /> Import Excel
            </Button>
            <Button
              className="primary"
              onClick={(event) => {
                remember(event.currentTarget);
                setEntry("manual");
              }}
            >
              <Plus size={17} /> Add plant
            </Button>
          </>
        )}
      </div>
      {exportPlants.isError && <p className="directory-notice" role="alert">Couldn’t export plants. Try again.</p>}
      <div className="plant-directory-controls">
        <PlantFilters
          powerPlants
          userId={user.id}
          filters={filters}
          onChange={(next) => {
            setFilters(next);
            setPagination({ term: queryText, page: 1 });
          }}
        />
      </div>
      {regionalSummary.data && (
        <div className="plant-summary-split">
        <section className="plant-ngcp-breakdown" aria-labelledby="ngcp-location-heading">
          <h2 id="ngcp-location-heading">NGCP region and district</h2>
        <div className="ngcp-location-table" role="region" aria-labelledby="ngcp-location-heading" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">NGCP Region</th>
                <th scope="col">NGCP District</th>
                <th scope="col">Total Plants</th>
                <th scope="col">Total Rated Capacity (MW)</th>
              </tr>
            </thead>
            {regionalSummary.data.plantsByNgcpLocation.map(({ region, plantCount, capacityMw, districts }) => {
              const expanded = expandedRegion?.name === region;
              return (
                <tbody key={JSON.stringify(region)}>
                  <tr className="ngcp-region-total">
                    <th scope="row">
                      <Button aria-expanded={expanded} onClick={() => setExpandedRegion(expanded ? null : { name: region })}>
                        <span aria-hidden="true">{expanded ? "▾" : "▸"}</span>
                        {region ?? "Unassessed"}
                      </Button>
                    </th>
                    <td>Region subtotal</td>
                    <td>{plantCount.toLocaleString("en-PH")}</td>
                    <td>{locationCapacityFormat.format(capacityMw)}</td>
                  </tr>
                  {expanded && districts.map(({ district, plantCount, capacityMw }) => (
                    <tr key={JSON.stringify(district)}>
                      <td>{region ?? "Unassessed"}</td>
                      <th scope="row">{district ?? "Unclassified"}</th>
                      <td>{plantCount.toLocaleString("en-PH")}</td>
                      <td>{locationCapacityFormat.format(capacityMw)}</td>
                    </tr>
                  ))}
                </tbody>
              );
            })}
            <tfoot>
              <tr>
                <th scope="row" colSpan={2}>Total</th>
                <td>{regionalSummary.data.totalPlants.toLocaleString("en-PH")}</td>
                <td>{locationCapacityFormat.format(regionalSummary.data.totalRatedCapacityMwac ?? 0)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        </section>
        <section className="overview-capacity" aria-labelledby="directory-capacity-heading">
          <h2 id="directory-capacity-heading">Rated capacity by plant type</h2>
          <Suspense fallback={<p className="empty" role="status">Loading chart…</p>}>
            <PlantCapacityChart data={regionalSummary.data.capacityByPlantType ?? []} />
          </Suspense>
        </section>
        </div>
      )}
      {regionalSummary.isError && (
        <p className="notice" role="alert">
          Couldn’t load plant metrics.{" "}
          <Button onClick={() => void regionalSummary.refetch()}>
            Try again
          </Button>
        </p>
      )}
      {notice && (
        <p className="directory-notice" role="status">
          {notice}
        </p>
      )}
      <div className="plant-directory-split">
        <div className="directory-card">
          <div className="directory-toolbar">
            <h2>Plant directory</h2>
            <label className="directory-search">
              <Search size={17} />
              <input
                type="search"
                aria-label="Search plants"
                placeholder="Search plant or developer"
                value={search}
                maxLength={100}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          </div>
          {list.isPending ? (
            <div
              className="directory-skeleton"
              role="status"
              aria-label="Loading plants"
            >
              {[1, 2, 3].map((row) => (
                <span key={row} className="skeleton" />
              ))}
            </div>
          ) : list.isError ? (
            <div className="plant-empty" role="alert">
              <FolderOpen size={26} />
              <strong>Couldn’t load the directory</strong>
              <Button onClick={() => void list.refetch()}>Try again</Button>
            </div>
          ) : list.data.length ? (
            <div className="directory-overflow">
              <table className="directory-table">
                <thead>
                  <tr>
                    <th scope="col">Power plant</th>
                    <th scope="col">Location</th>
                    <th scope="col">Capacity</th>
                    <th scope="col">Latest COD</th>
                    <th scope="col">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.map((plant) => (
                    <tr key={plant.id}>
                      <th scope="row">
                        <Link
                          className="directory-plant"
                          to={"?plant=" + plant.id}
                          preventScrollReset
                          onClick={(event) => remember(event.currentTarget)}
                        >
                          <span className="plant-icon">
                            <Building2 size={18} />
                          </span>
                          <span>
                            <strong>{plant.name || "Unnamed plant"}</strong>
                            <small>
                              {[
                                plant.legacyId == null
                                  ? null
                                  : "#" + plant.legacyId,
                                plant.company,
                                plant.type?.plantType,
                              ]
                                .filter(Boolean)
                                .join(" · ") || "Plant profile"}
                            </small>
                          </span>
                          <ArrowUpRight
                            size={15}
                            className="plant-arrow"
                            aria-hidden="true"
                          />
                        </Link>
                      </th>
                      <td>{locations(plant) || "—"}</td>
                      <td>{capacity(plant.ratedMwacCapacityAsPerDoeFile)}</td>
                      <td>
                        <span className="plant-date">
                          {(plant.effectiveCod ?? plant.latestCod) && (
                            <CalendarDays size={14} aria-hidden="true" />
                          )}
                          {monthLabel(plant.effectiveCod ?? plant.latestCod)}
                        </span>
                      </td>
                      <td>
                        <Status value={plant.plantStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="plant-empty">
              <Building2 size={27} />
              <strong>
                {queryText || hasFilters
                  ? "No matching plants"
                  : page > 1
                    ? "No more plants"
                    : "No plants in the directory"}
              </strong>
              {queryText && (
                <Button onClick={() => setSearch("")}>Clear search</Button>
              )}
            </div>
          )}
          {(page > 1 || list.data?.length === limit) && (
            <Pagination
              page={page}
              next={list.data?.length === limit}
              change={(next) => setPagination({ term: queryText, page: next })}
            />
          )}
        </div>
        <aside className="plant-map-panel" aria-label="Plant directory map">
          {mapPlants.isPending ? (
            <p className="plant-empty" role="status">
              Loading plant locations…
            </p>
          ) : mapPlants.isError ? (
            <div className="plant-empty" role="alert">
              Couldn’t load plant locations.
              <Button onClick={() => void mapPlants.refetch()}>
                Try again
              </Button>
            </div>
          ) : (
            <Suspense
              fallback={
                <p className="plant-empty" role="status">
                  Loading map…
                </p>
              }
            >
              <PlantMap
                plants={mapPlants.data}
                  focusResults={Boolean(filterQuery)}
                openPlant={(id, trigger) => {
                  remember(trigger);
                  setParams({ plant: id });
                }}
              />
            </Suspense>
          )}
        </aside>
      </div>
      {validId(selected) && !editingPlant && (
        <PlantDetails
          key={selected}
          id={selected}
          user={user}
          close={() => setParams({}, { replace: true })}
          edit={() => setEditingPlant(selected)}
        />
      )}
      {editingPlant && (
        <EditPlant
          key={editingPlant}
          id={editingPlant}
          user={user}
          close={() => setEditingPlant(null)}
          saved={() => {
            setEditingPlant(null);
            setNotice("Plant updated.");
          }}
        />
      )}
      {entry && (
        <PlantEntry
          mode={entry}
          user={user}
          close={() => setEntry(null)}
          complete={(count) => {
            setEntry(null);
            setSearch("");
            setFilters({});
            setPagination({ term: "", page: 1 });
            setNotice(
              count === 1 ? "1 plant added." : count + " plants added.",
            );
          }}
        />
      )}
    </section>
  );
}
