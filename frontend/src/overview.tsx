import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router-dom";
import { Dialog } from "radix-ui";
import { ArrowLeftRight, Building2, CalendarClock, Check, CircleAlert, X } from "lucide-react";

import {
  api,
  loadTimeline,
  type Plant,
  type Readiness,
  type Summary,
  type User,
} from "./lib/api";
import {
  defaultRange,
  groupFilter,
  groupPlants,
  monthInput,
  monthLabel,
  positions,
  plantSchedule,
  type Filter,
  type Range,
} from "./lib/readiness";
import { Button } from "./components/ui/button";

const ComponentGapChart = lazy(
  () => import("./components/component-gap-chart"),
);

const cards = [
  {
    key: "monitoredPlants",
    label: "Monitored Plants",
    detail: "Plants in your monitoring scope",
    icon: Building2,
    tone: "blue",
    filter: "all",
  },
  {
    key: "alignedPlants",
    label: "Aligned",
    detail: "On track with target dates",
    icon: Check,
    tone: "green",
    filter: "aligned",
  },
  {
    key: "mismatchedPlants",
    label: "Mismatched",
    detail: "Schedule intervention needed",
    icon: CircleAlert,
    tone: "red",
    filter: "mismatched",
  },
  {
    key: "interimCoveredPlants",
    label: "Interim Cover",
    detail: "Temporary coverage in place",
    icon: ArrowLeftRight,
    tone: "amber",
    filter: "interim",
  },
  {
    key: "unassessedPlants",
    label: "Unassessed",
    detail: "No TPDC ETC recorded",
    icon: CalendarClock,
    tone: "blue",
    filter: "unassessed",
  },
] as const;
function LoadError({
  children,
  retry,
}: {
  children: string;
  retry: () => void;
}) {
  return (
    <div className="notice" role="alert">
      <span>{children}</span>
      <Button onClick={retry}>Try again</Button>
    </div>
  );
}
const markerAlt = { cod: "DOE Target COD", etc: "TPDC ETC" } as const;

function ReadinessTimeline({
  rows,
  range,
  onPlant,
}: {
  rows: Readiness[][];
  range: Range;
  onPlant: (id: string) => void;
}) {
  const length = range.end - range.start + 1;
  const stride = length > 72 ? 12 : length > 30 ? 3 : 1;
  const ticks = Array.from({ length }, (_, index) => range.start + index);
  return (
    <div
      className="timeline-scroll"
      tabIndex={0}
      aria-label="Scrollable readiness timeline"
    >
      <table
        className="timeline-table"
        style={{
          minWidth:
            490 +
            Math.max(410, length * (length > 72 ? 8 : length > 30 ? 14 : 26)),
        }}
      >
        <colgroup>
          <col className="plant-col" />
          <col className="date-col" />
          <col className="date-col" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Power plant</th>
            <th scope="col">DOE COD</th>
            <th scope="col">Latest TPDC ETC</th>
            <th scope="col" aria-label="Timeline months">
              <div className="axis">
                {ticks.map(
                  (month, index) =>
                    (index % stride === 0 || month % 12 === 0) && (
                      <span
                        key={month}
                        style={{ left: ((index + 0.5) / length) * 100 + "%" }}
                        title={monthLabel(monthInput(month))}
                      >
                        {month % 12 === 0 || stride === 12
                          ? Math.floor(month / 12)
                          : monthLabel(monthInput(month)).split(" ")[0]}
                      </span>
                    ),
                )}
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((group) => {
            const row = group[0];
            const { completions, latest, gap, incomplete } =
              plantSchedule(group);
            const { cod, interval } = positions(
              { ...row, tpdcEtc: latest },
              range,
            );
            const mismatched = gap !== null && gap > 0;
            const drawInterval = mismatched || !incomplete ? interval : null;
            const label =
              gap === null || (incomplete && !mismatched)
                ? "Insufficient schedule data"
                : gap === 0
                  ? "Same month"
                  : `${Math.abs(gap)}-month ${mismatched ? "gap" : "lead"}`;
            const componentCount = group.filter(
              (item) => item.componentId,
            ).length;
            return (
              <tr key={row.plantId}>
                <th scope="row">
                  <button
                    className="plant-link"
                    onClick={() => onPlant(row.plantId)}
                  >
                    {row.plantName || "Unnamed plant"}
                  </button>
                  <small>
                    {componentCount === 0
                      ? "No linked components"
                      : componentCount === 1
                        ? group[0].componentName || "Unnamed component"
                        : `${componentCount} linked components`}
                  </small>
                  {row.hasInterimCoverage && (
                    <small className="interim-label">
                      <i />
                      Interim cover
                    </small>
                  )}
                </th>
                <td className="cod-date">{monthLabel(row.doeTargetCod)}</td>
                <td className="etc-date">{monthLabel(latest)}</td>
                <td>
                  <div
                    className="plot"
                    style={{ backgroundSize: 100 / length + "% 100%" }}
                  >
                    <span className="track" />
                    {drawInterval && (
                      <span
                        className={
                          "interval " + (mismatched ? "mismatch" : "aligned")
                        }
                        style={{
                          left: drawInterval.left + "%",
                          width: drawInterval.width + "%",
                        }}
                        title={label}
                      />
                    )}
                    {completions.map(({ date, components }) => {
                      const { etc } = positions(
                        { ...row, tpdcEtc: date },
                        range,
                      );
                      const completionLabel = `${markerAlt.etc} ${monthLabel(date)} · ${components.join(", ")}`;
                      return (
                        etc !== null && (
                          <span
                            key={date}
                            tabIndex={0}
                            aria-label={completionLabel}
                            title={completionLabel}
                            className="marker etc"
                            style={{ left: etc + "%" }}
                          />
                        )
                      );
                    })}
                    {cod !== null && (
                      <span
                        tabIndex={0}
                        aria-label={
                          markerAlt.cod + " " + monthLabel(row.doeTargetCod)
                        }
                        title={
                          markerAlt.cod + " " + monthLabel(row.doeTargetCod)
                        }
                        className="marker cod"
                        style={{ left: cod + "%" }}
                      >
                        <img src="/cod-marker.svg" alt="" />
                      </span>
                    )}
                    <span
                      className={
                        "gap " +
                        (mismatched
                          ? "mismatch-text"
                          : incomplete
                            ? "missing-text"
                            : "")
                      }
                    >
                      {label}
                    </span>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
function PlantDetailsPanel({
  id,
  user,
  onClose,
}: {
  id: string | null;
  user: User;
  onClose: () => void;
}) {
  const plant = useQuery({
    queryKey: ["plant", user.id, id],
    queryFn: ({ signal }) => api<Plant>("/plants/" + id, { signal }),
    enabled: Boolean(id),
  });
  const schedule = useQuery({
    queryKey: ["plant-readiness", user.id, id],
    queryFn: ({ signal }) =>
      api<Readiness[]>("/dashboard/plant/" + id, { signal }),
    enabled: Boolean(id),
  });
  const chart = (schedule.data ?? [])
    .filter((row) => row.monthGap !== null)
    .map((row, i) => ({
      name: row.componentName || "Component " + (i + 1),
      months: row.monthGap,
    }));
  return (
    <Dialog.Root
      open={id !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="overlay" />
        <Dialog.Content
          className="details"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            document.querySelector<HTMLElement>("[data-last-plant]")?.focus();
          }}
        >
          <Dialog.Close asChild>
            <Button className="close" aria-label="Close plant details">
              <X size={20} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>{plant.data?.name || "Plant details"}</Dialog.Title>
          <Dialog.Description>
            Project information and transmission readiness.
          </Dialog.Description>
          {(plant.isPending || schedule.isPending) && (
            <p role="status">Loading plant details…</p>
          )}
          {plant.isError && (
            <LoadError retry={() => void plant.refetch()}>
              Could not load plant details.
            </LoadError>
          )}
          {schedule.isError && (
            <LoadError retry={() => void schedule.refetch()}>
              Could not load the component schedule.
            </LoadError>
          )}
          {plant.data && (
            <dl className="details-fields">
              <div>
                <dt>Company</dt>
                <dd>{plant.data.company || "Unavailable"}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{plant.data.plantStatus || "Unavailable"}</dd>
              </div>
            </dl>
          )}
          {schedule.data?.map((row) => (
            <section
              className="component-detail"
              key={row.componentId ?? "unlinked"}
            >
              <h3>{row.componentName || "Transmission schedule"}</h3>
              <p>
                DOE COD {monthLabel(row.doeTargetCod)} · TPDC ETC{" "}
                {monthLabel(row.tpdcEtc)}
              </p>
              <p>
                {row.scheduleStatus === "INSUFFICIENT_DATA"
                  ? "Insufficient schedule data"
                  : row.scheduleStatus === "MISMATCHED"
                    ? "Mismatched"
                    : "Aligned"}
                {row.hasInterimCoverage ? " · Interim cover" : ""}
              </p>
            </section>
          ))}
          {chart.length > 1 && (
            <Suspense fallback={<p role="status">Loading chart…</p>}>
              <ComponentGapChart data={chart} />
            </Suspense>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Overview() {
  const user = useOutletContext<User>();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [plantId, setPlantId] = useState<string | null>(null);
  const summary = useQuery({
    queryKey: ["summary", user.id],
    queryFn: ({ signal }) => api<Summary>("/dashboard/summary", { signal }),
  });
  const timeline = useQuery({
    queryKey: ["timeline", user.id],
    queryFn: ({ signal }) => loadTimeline(signal),
  });
  const rows = groupFilter(timeline.data ?? [], filter);
  const groups = groupPlants(rows);
  const pageSize = 10;
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(groups.length / pageSize)),
  );
  const start = (currentPage - 1) * pageSize;
  const range = defaultRange(rows);
  function changeFilter(next: Filter) {
    setFilter(next);
    setPage(1);
  }
  return (
    <>
      <header className="page-header">
        <div>
          <p className="eyebrow">Project Performance / Overview</p>
          <h1>Power Plant Monitoring Dashboard</h1>
        </div>
      </header>
      {summary.isError && (
        <LoadError retry={() => void summary.refetch()}>
          Could not load readiness counts.
        </LoadError>
      )}
      <section
        className="kpis"
        aria-label="Readiness indicators"
        aria-busy={summary.isPending}
      >
        {cards.map(
          ({ key, label, detail, icon: Icon, tone, filter: value }) => (
            <button
              key={key}
              className={"kpi " + tone}
              type="button"
              aria-pressed={filter === value}
              disabled={!timeline.data}
              onClick={() => changeFilter(filter === value ? "all" : value)}
            >
              <span className="kpi-content">
                <span className="kpi-icon">
                  <Icon size={19} aria-hidden="true" />
                </span>
                <span>
                  <span className="kpi-label">{label}</span>
                  {summary.isPending ? (
                    <span className="skeleton count" />
                  ) : (
                    <strong>{summary.data?.[key] ?? "—"}</strong>
                  )}
                </span>
              </span>
              <span className="kpi-foot">{detail}</span>
            </button>
          ),
        )}
      </section>
      <section className="timeline-panel" aria-labelledby="timeline-title">
        <div className="timeline-heading">
          <h2 id="timeline-title">
            Generation–Transmission Readiness Timeline
          </h2>
          <p>Target COD (As Per DOE) vs TPDC ETC • monthly comparison</p>
        </div>
        <div className="legend">
          <span>
            <img src="/cod-legend.svg" alt="" />
            DOE Target COD
          </span>
          <span>
            <i className="legend-etc" />
            TPDC ETC
          </span>
          <span>
            <i className="mismatch" />
            Mismatch gap
          </span>
          <span>
            <i className="aligned" />
            Aligned lead
          </span>
          <span>
            <i className="interim" />
            Interim cover
          </span>
        </div>
        {filter !== "all" && (
          <div className="filter-note">
            Showing{" "}
            {cards.find((card) => card.filter === filter)?.label.toLowerCase()}{" "}
            plants{" "}
            <Button onClick={() => changeFilter("all")}>Clear filter</Button>
          </div>
        )}
        {timeline.isPending ? (
          <div
            className="timeline-loading"
            role="status"
            aria-label="Loading timeline"
          >
            {[0, 1, 2].map((index) => (
              <span key={index} className="skeleton" />
            ))}
          </div>
        ) : timeline.isError ? (
          <LoadError retry={() => void timeline.refetch()}>
            Could not load the readiness timeline.
          </LoadError>
        ) : rows.length ? (
          <>
            <ReadinessTimeline
              rows={groups.slice(start, start + pageSize)}
              range={range}
              onPlant={(id) => {
                document
                  .querySelector("[data-last-plant]")
                  ?.removeAttribute("data-last-plant");
                document.activeElement?.setAttribute("data-last-plant", "");
                setPlantId(id);
              }}
            />
            {groups.length > pageSize && (
              <nav
                className="plant-pagination"
                aria-label="Readiness timeline pages"
              >
                <span>
                  {start + 1}–{Math.min(start + pageSize, groups.length)} of{" "}
                  {groups.length} plants
                </span>
                <div>
                  <Button
                    disabled={currentPage === 1}
                    onClick={() => setPage(currentPage - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    disabled={start + pageSize >= groups.length}
                    onClick={() => setPage(currentPage + 1)}
                  >
                    Next
                  </Button>
                </div>
              </nav>
            )}
          </>
        ) : (
          <p className="empty">
            {filter === "all"
              ? "No power plants are available in the directory."
              : "No plants match this readiness filter."}
          </p>
        )}
        {Boolean(summary.data?.insufficientScheduleDataPlants) && (
          <p className="schedule-note">
            {summary.data!.insufficientScheduleDataPlants}{" "}
            {summary.data!.insufficientScheduleDataPlants === 1
              ? "plant has"
              : "plants have"}{" "}
            insufficient schedule data.
          </p>
        )}
      </section>
      <PlantDetailsPanel
        id={plantId}
        user={user}
        onClose={() => setPlantId(null)}
      />
    </>
  );
}
