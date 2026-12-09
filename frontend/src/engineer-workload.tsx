import { DetailLink } from "./detail-links";
import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { Dialog } from "radix-ui";
import {
  Building2,
  Pencil,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "./components/ui/button";
import {
  PlantEntryFields,
  editablePlantLocation,
  readPlantEntry,
  usePlantEntryOptions,
} from "./components/plant-entry-fields";
import { api, ApiError, type User } from "./lib/api";
import { monthLabel } from "./lib/readiness";
import { activityClock } from "./lib/activity-clock";
import { useManilaToday } from "./lib/use-manila-today";
import { Details, Elapsed, entry, type Entry, type Row } from "./activities";
import { WorkloadAttention } from "./workload-attention";
import "./workload.css";

type Engineer = {
  id: string;
  name: string;
  source: "access" | "account";
  activeAssignments: number | null;
  activityCount: number | null;
};
type Project = {
  id: string;
  name: string | null;
  company: string | null;
  legacyId: number | null;
  doeTargetCod: string | null;
  latestCod: string | null;
  effectiveCod?: string | null;
  plantStatus: string | null;
  completionPercent: string | null;
  otcaByPlants: { owner: Row }[];
  studyByPlants: { owner: Row }[];
  memoByPlants: { owner: Row }[];
};
type Workload = {
  engineer: Pick<Engineer, "id" | "name">;
  total: number;
  projects: Project[];
};
type Profile = Record<string, unknown> & {
  locations: { targetId: string }[];
  effectiveCod: string | null;
};
const perPage = 12;
const clock = (item: Entry, today: string) =>
  activityClock(
    item.kind,
    item.start,
    item.release,
    today,
    /^(completed|closed|cancelled|exempted)$/i.test(item.status?.trim() ?? ""),
    item.stop,
    item.resume,
  );
const kindLabel = { otca: "OTCA / COTA", "sis-fs": "SIS / FS", memos: "Memo" };
const refreshKeys = new Set([
  "summary",
  "timeline",
  "plant-directory",
  "plant-map",
  "plant-region-summary",
  "directory-plant",
  "plant",
  "plant-readiness",
  "plant-links",
  "workload-projects",
  "activity-queue",
  "activity-events",
  "engineer-roster",
]);
function ActivityRows({
  items,
  open,
  today,
}: {
  items: Entry[];
  open: (item: Entry) => void;
  today: string;
}) {
  return (
    <ul>
      {items.map((item) => (
        <li key={item.kind + item.id}>
          <div>
            <button
              type="button"
              className="work-record"
              onClick={(event) => {
                document
                  .querySelector("[data-active-work]")
                  ?.removeAttribute("data-active-work");
                event.currentTarget.setAttribute("data-active-work", "");
                open(item);
              }}
            >
              {item.reference}
            </button>
            <small>
              {kindLabel[item.kind]}
              {item.status ? " · " + item.status : ""}
            </small>
          </div>
          <Elapsed clock={clock(item, today)} />
        </li>
      ))}
    </ul>
  );
}
export const refreshWorkloadQueries = (query: {
  queryKey: readonly unknown[];
}) => refreshKeys.has(String(query.queryKey[0]));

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

export function EditPlant({
  id,
  user,
  close,
  saved,
}: {
  id: string;
  user: User;
  close: () => void;
  saved: () => void;
}) {
  const cache = useQueryClient();
  const profile = useQuery({
    queryKey: ["directory-plant", user.id, id],
    queryFn: ({ signal }) => api<Profile>("/plants/" + id, { signal }),
    staleTime: 0,
  });
  const options = usePlantEntryOptions(user.id, true);
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api("/plants/" + id, { method: "PATCH", body }),
    onSuccess: () => {
      void cache.invalidateQueries({ predicate: refreshWorkloadQueries });
      saved();
    },
  });
  const [baseline, setBaseline] = useState<Profile | null>(null);
  if (profile.data && !profile.isFetching && !baseline)
    setBaseline(profile.data);
  const initial = Object.fromEntries(
    Object.entries(baseline ?? {}).flatMap(([key, value]) =>
      typeof value === "string" || typeof value === "number"
        ? [
            [
              key,
              key === "doeTargetCod" || key === "latestCod"
                ? String(value).slice(0, 7)
                : String(value),
            ],
          ]
        : [],
    ),
  );
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!baseline || !options.data || mutation.isPending) return;
    setError("");
    const data = new FormData(event.currentTarget);
    const { locationIds = [], location, plantTypeName, geaStatusName, typeId, geaId, latestCod, ...fields } = readPlantEntry(data);
    if (!fields.name) return setError("Enter a plant name.");
    const changes: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(fields)) {
      const previous = baseline[key];
      const comparable =
        typeof value === "number" && previous != null
          ? Number(previous)
          : initial[key];
      if ((value ?? null) !== (comparable ?? null))
        changes[key] = value ?? null;
    }
    const priorLocations = baseline.locations
      .map((link) => link.targetId)
      .sort();
    const primary = editablePlantLocation(options.data.locations, baseline.locations.map(link => link.targetId));
    const sameLocation = (location?.municipality ?? "") === (primary?.municipality?.trim() ?? "") &&
      (location?.province ?? "") === (primary?.province?.trim() ?? "");
    if (sameLocation && primary) locationIds.push(primary.id);
    if (!sameLocation && location) {
      if (!location.municipality || !location.province)
        return setError("Enter both a city or municipality and a province.");
      changes.location = location;
    }
    const priorType = options.data.types.find(row => row.id === initial.typeId)?.plantType?.trim();
    const priorGea = options.data.geaStatuses.find(row => row.id === initial.geaId)?.geaStatus?.trim();
    if ((plantTypeName ?? "") !== (priorType ?? "")) {
      if (plantTypeName) changes.plantTypeName = plantTypeName;
      else changes.typeId = null;
    }
    if ((geaStatusName ?? "") !== (priorGea ?? "")) {
      if (geaStatusName) changes.geaStatusName = geaStatusName;
      else changes.geaId = null;
    }
    if (
      changes.location || JSON.stringify([...locationIds].sort()) !== JSON.stringify(priorLocations)
    )
      changes.locationIds = locationIds;
    if (!Object.keys(changes).length) return setError("No changes to save.");
    mutation.mutate(changes);
  }
  const ready = !!baseline && options.isSuccess;
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="plant-modal plant-entry-modal">
          <Dialog.Close asChild>
            <Button
              aria-label="Close editor"
              className="close"
              disabled={mutation.isPending}
            >
              <X size={18} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>Edit power plant</Dialog.Title>
          <Dialog.Description>
            {initial.name || "Update this assigned plant."}
          </Dialog.Description>
          {profile.isError && !baseline ? (
            <p role="alert">
              Couldn’t load the plant.{" "}
              <Button onClick={() => void profile.refetch()}>Try again</Button>
            </p>
          ) : !baseline ? (
            <p role="status">Loading plant fields…</p>
          ) : (
            <form className="plant-form" onSubmit={submit}>
              <PlantEntryFields
                query={options}
                initial={initial}
                calculatedCod={baseline.effectiveCod ?? null}
                locationIds={baseline.locations.map((link) => link.targetId)}
              />
              {(error || mutation.isError) && (
                <p className="error" role="alert">
                  {error ||
                    (mutation.error instanceof ApiError &&
                    mutation.error.status === 404
                      ? "This plant is no longer assigned to you."
                      : "Couldn’t save the plant. Check the fields and try again.")}
                </p>
              )}
              <div className="plant-form-actions">
                <Button onClick={close} disabled={mutation.isPending}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="primary"
                  disabled={!ready || mutation.isPending}
                >
                  {mutation.isPending ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </form>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function AddPersonnel({
  close,
  added,
}: {
  close: () => void;
  added: (id: string) => void;
}) {
  const cache = useQueryClient();
  const [error, setError] = useState("");
  const mutation = useMutation({
    mutationFn: (body: { name: string; group: string[] }) =>
      api<{ id: string }>("/workload/personnel", { method: "POST", body }),
    onSuccess: ({ id }) => {
      void cache.invalidateQueries({ queryKey: ["engineer-roster"] });
      void cache.invalidateQueries({ queryKey: ["work-queue-options"] });
      added(id);
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (mutation.isPending) return;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const group = data.getAll("group").map(String);
    if (!name || !group.length) {
      setError(!name ? "Enter a full name." : "Select at least one section.");
      return;
    }
    setError("");
    mutation.mutate({ name, group });
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !mutation.isPending) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content className="plant-modal plant-entry-modal">
          <Dialog.Title>Add personnel</Dialog.Title>
          <Dialog.Description>
            Add an engineer to the SISD personnel roster.
          </Dialog.Description>
          <form className="plant-form" onSubmit={submit}>
            <label>
              Full name
              <input name="name" autoComplete="off" maxLength={255} required />
            </label>
            <fieldset className="personnel-sections">
              <legend>Section</legend>
              {["Section 1", "Section 2"].map((section) => (
                <label key={section}>
                  <input type="checkbox" name="group" value={section} />
                  {section}
                </label>
              ))}
            </fieldset>
            {(error || mutation.isError) && (
              <p className="error" role="alert">
                {error ||
                  (mutation.error instanceof ApiError &&
                  mutation.error.status === 409
                    ? "A personnel record with this name already exists."
                    : "Couldn’t add personnel. Check the fields and try again.")}
              </p>
            )}
            <div className="plant-form-actions">
              <Dialog.Close asChild>
                <Button type="button" disabled={mutation.isPending}>
                  Cancel
                </Button>
              </Dialog.Close>
              <Button
                className="primary"
                type="submit"
                disabled={mutation.isPending}
              >
                {mutation.isPending ? "Adding…" : "Add personnel"}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function EngineerWorkload() {
  const today = useManilaToday();
  const user = useOutletContext<User>();
  const owner = user.role === "ENGINEER";
  const [params, setParams] = useSearchParams();
  const accessId = user.role === "MANAGER" ? params.get("personnel") : null;
  const selection = owner ? user.id : accessId || params.get("engineer");
  const source = accessId ? "personnel" : "engineers";
  const [projectPage, setProjectPage] = useState(1);
  const [edit, setEdit] = useState<string | null>(null);
  const [activity, setActivity] = useState<Entry | null>(null);
  const [notice, setNotice] = useState("");
  const [addingPersonnel, setAddingPersonnel] = useState(false);
  const [summaryContainer, setSummaryContainer] = useState<HTMLDivElement | null>(null);
  const [overviewContainer, setOverviewContainer] = useState<HTMLDivElement | null>(null);
  const roster = useQuery({
    queryKey: ["engineer-roster", user.id],
    queryFn: async ({ signal }) => {
      const engineers: Engineer[] = [];
      const limit = 100;
      for (let page = 1; page <= 10000; page++) {
        const batch = await api<Engineer[]>("/workload/roster?" + new URLSearchParams({
          page: String(page), limit: String(limit),
        }), { signal });
        engineers.push(...batch);
        if (batch.length < limit) break;
      }
      return engineers.sort((a, b) => a.name.localeCompare(b.name));
    },
    enabled: !owner,
  });
  const workload = useQuery({
    queryKey: ["workload-projects", user.id, source, selection, projectPage],
    queryFn: ({ signal }) =>
      api<Workload>(
        `/workload/${source}/${encodeURIComponent(selection!)}/projects?page=${projectPage}&limit=${perPage}`,
        { signal },
      ),
    enabled: !!selection && user.role !== "MANAGER",
  });
  const teamLabel = user.role === "MANAGER" ? "All engineers" : "Your team";
  return (
    <section className="workload-page">
      <h1 className="sr-only">{owner ? "My projects" : "Engineer Workload"}</h1>
      {notice && (
        <p role="status" className="directory-notice">
          {notice}
        </p>
      )}
      {!owner && (
        <div className="workload-section-heading workload-engineer-filter">
          <label className="directory-region">
            Engineer
            <select
              value={selection ? (accessId ? "personnel:" : "engineer:") + selection : ""}
              disabled={roster.isPending}
              onChange={event => {
                const [source, id] = event.target.value.split(":");
                setParams(id ? { [source]: id } : {});
                setProjectPage(1);
                setNotice("");
              }}
            >
              <option value="">{roster.isPending ? "Loading engineers..." : teamLabel}</option>
              {selection && !roster.data?.some(item => item.id === selection) && (
                <option value={(accessId ? "personnel:" : "engineer:") + selection}>
                  {workload.data?.engineer.name ?? "Selected engineer"}
                </option>
              )}
              {roster.data?.map(item => (
                <option key={item.source + item.id} value={(item.source === "access" ? "personnel:" : "engineer:") + item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {roster.isError && <Button onClick={() => void roster.refetch()}>Retry loading engineers</Button>}
          {user.role === "MANAGER" && (
            <Button className="primary" onClick={() => setAddingPersonnel(true)}>
              <UserPlus size={16} aria-hidden="true" /> Add personnel
            </Button>
          )}
        </div>
      )}
      <div className="workload-overview-anchor" ref={setOverviewContainer} />
      <WorkloadAttention
        key={selection ?? "team"}
        user={user}
        today={today}
        engineerId={!owner && !accessId ? selection ?? undefined : undefined}
        personnelId={accessId ?? undefined}
        summaryContainer={summaryContainer}
        overviewContainer={overviewContainer}
      />
      {selection && user.role !== "MANAGER" && (
        <>
          <div className="workload-section-heading">
            <div>
              <h2>
                {owner
                  ? "Assigned power plants"
                  : workload.data?.engineer.name || "Engineer’s projects"}
              </h2>
              {workload.data && (
                <small>
                  {workload.data.total}{" "}
                  {workload.data.total === 1
                    ? "assigned plant"
                    : "assigned plants"}
                </small>
              )}
            </div>
          </div>
          {workload.isPending ? (
            <p className="work-empty" role="status">
              Loading projects…
            </p>
          ) : workload.isError ? (
            <p className="work-empty" role="alert">
              Couldn’t load these projects.{" "}
              <Button onClick={() => void workload.refetch()}>Try again</Button>
            </p>
          ) : !workload.data.projects.length ? (
            <p className="work-empty">
              <Building2 aria-hidden="true" />
              {projectPage > 1
                ? "No projects on this page."
                : "No plants are currently assigned."}
            </p>
          ) : (
            <div className="workload-grid">
              {workload.data.projects.map((project) => {
                const activities = [
                  ...project.otcaByPlants.map(({ owner }) =>
                    entry(owner, "otca"),
                  ),
                  ...project.studyByPlants.map(({ owner }) =>
                    entry(owner, "sis-fs"),
                  ),
                  ...project.memoByPlants.map(({ owner }) =>
                    entry(owner, "memos"),
                  ),
                ];
                return (
                  <article className="project-card" key={project.id}>
                    <header>
                      <span className="project-icon">
                        <Building2 size={18} aria-hidden="true" />
                      </span>
                      <div>
                        <h3>
                          <DetailLink to={"/power-plants?plant=" + project.id}>
                            {project.name || "Unnamed plant"}
                          </DetailLink>
                        </h3>
                        <small>
                          {[
                            project.legacyId == null
                              ? null
                              : "#" + project.legacyId,
                            project.company,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </div>
                    </header>
                    <dl className="project-facts">
                      <div>
                        <dt>Plant status</dt>
                        <dd>{project.plantStatus || "—"}</dd>
                      </div>
                      <div>
                        <dt>Completion</dt>
                        <dd>
                          {project.completionPercent == null
                            ? "—"
                            : project.completionPercent + "%"}
                        </dd>
                      </div>
                      <div>
                        <dt>DOE target COD</dt>
                        <dd>{monthLabel(project.doeTargetCod)}</dd>
                      </div>
                      <div>
                        <dt>Latest COD</dt>
                        <dd>
                          {monthLabel(
                            project.effectiveCod ?? project.latestCod,
                          )}
                        </dd>
                      </div>
                    </dl>
                    <section className="project-activities">
                      <h4>Assigned activities</h4>
                      {activities.length ? (
                        <ActivityRows
                          today={today}
                          items={activities}
                          open={(item) =>
                            setActivity({
                              ...item,
                              plants: [
                                {
                                  target: {
                                    id: project.id,
                                    name: project.name,
                                  },
                                },
                              ],
                            })
                          }
                        />
                      ) : (
                        <p>No assigned OTCA, SIS/FS, or Memo records.</p>
                      )}
                    </section>
                    {owner && (
                      <footer>
                        <Button
                          onClick={() => {
                            setNotice("");
                            setEdit(project.id);
                          }}
                        >
                          <Pencil size={15} aria-hidden="true" /> Edit plant
                        </Button>
                      </footer>
                    )}
                  </article>
                );
              })}
            </div>
          )}
          <Pager
            page={projectPage}
            more={
              !!workload.data &&
              projectPage * perPage < workload.data.total
            }
            change={setProjectPage}
          />
        </>
      )}
      <div ref={setSummaryContainer} />
      {edit && (
        <EditPlant
          key={edit}
          id={edit}
          user={user}
          close={() => setEdit(null)}
          saved={() => {
            setEdit(null);
            setNotice("Plant changes saved.");
          }}
        />
      )}
      {addingPersonnel && user.role === "MANAGER" && (
        <AddPersonnel
          close={() => setAddingPersonnel(false)}
          added={(id) => {
            setAddingPersonnel(false);
            setProjectPage(1);
            setParams({ personnel: id });
            setNotice("Personnel added.");
          }}
        />
      )}
      {activity && (
        <Details
          key={activity.id}
          row={activity}
          clock={clock(activity, today)}
          editable={owner}
          close={() => setActivity(null)}
        />
      )}
    </section>
  );
}
