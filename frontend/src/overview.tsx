import { DetailLink } from "./detail-links";
import { lazy, Suspense, useDeferredValue, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router-dom";
import { PlantPreview } from "./plant-directory";
import {
  ArrowLeftRight,
  Building2,
  CalendarClock,
  Check,
  CircleAlert,
  Search,
} from "lucide-react";
import {
  PlantFilters,
  plantFilterQuery,
  type PlantFilterValues,
} from "./components/plant-filters";

import {
  api,
  loadTimeline,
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
const PlantCapacityChart = lazy(
  () => import("./components/plant-capacity-chart"),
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
    key: "fullyGridReadyPlants",
    label: "Fully Grid Ready",
    detail: "Can Connect Immediately",
    icon: Check,
    tone: "green",
    filter: "fully-grid-ready",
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
    detail: "Intervention needed",
    icon: CircleAlert,
    tone: "red",
    filter: "mismatched",
  },
  {
    key: "interimCoveredPlants",
    label: "Interim Cover",
    detail: "Completed interim connection request",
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
const markerAlt = { cod: "Latest COD", etc: "TPDC ETC" } as const;
const capacityFormat = new Intl.NumberFormat("en-PH", {
  maximumFractionDigits: 10,
});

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
            750 +
            Math.max(410, length * (length > 72 ? 8 : length > 30 ? 14 : 26)),
        }}
      >
        <colgroup>
          <col className="plant-col" />
          <col className="date-col" />
          <col className="grid-requirements-col" />
          <col className="date-col" />
          <col />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">Power plant</th>
            <th scope="col">Latest COD</th>
            <th scope="col">Primary Grid Requirements</th>
            <th scope="col">TPDC ETC</th>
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
            const interim = row.hasInterimCoverage;
            const drawInterval = interim || mismatched || !incomplete ? interval : null;
            const intervalTone = interim ? "interim" : mismatched ? "mismatch" : "aligned";
            const label =
              gap === null || (incomplete && !mismatched)
                ? "Insufficient schedule data"
                : gap === 0
                  ? "Same month"
                  : `${Math.abs(gap)}-month ${mismatched ? "gap" : "lead"}`;
            const metadata = [
              row.company,
              row.ratedCapacityMw == null
                ? null
                : capacityFormat.format(row.ratedCapacityMw) + " MW",
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <tr key={row.plantId}>
                <th scope="row">
                  <button
                    className="plant-link"
                    onClick={() => onPlant(row.plantId)}
                  >
                    {row.plantName || "Unnamed plant"}
                  </button>
                  {metadata && <small>{metadata}</small>}
                  {row.hasInterimCoverage && (
                    <small className="interim-label">
                      <i />
                      Interim cover
                    </small>
                  )}
                </th>
                <td className="cod-date">{monthLabel(row.effectiveCod)}</td>
                <td colSpan={2} className="timeline-grid-requirements">
                  <div className="timeline-requirement-pairs">
                    {row.gridRequirementSchedules?.length ? (
                      row.gridRequirementSchedules.map(({ requirement, etc }) => (
                        <div className="timeline-requirement-pair" key={JSON.stringify([requirement, etc])}>
                          <span>{requirement}</span>
                          <span className="etc-date">{monthLabel(etc)}</span>
                        </div>
                      ))
                    ) : (
                      <div className="timeline-requirement-pair">
                        <span className="missing-text">&mdash;</span>
                        <span className="etc-date">{row.interimProjects?.length ? monthLabel(null) : monthLabel(latest)}</span>
                      </div>
                    )}
                    {row.interimProjects?.map(project => (
                      <div className="timeline-requirement-pair" key={project.memoId}>
                        <div className="timeline-interim-projects">
                          <strong>Interim project details</strong>
                          <div>
                            <DetailLink editable to={"/activities?" + new URLSearchParams({ tab: "memos", record: project.memoId })}>
                              {project.title || "Open interim memo"}
                            </DetailLink>
                          </div>
                          {project.details && <div>{project.details}</div>}
                          {project.documentUrl && (
                            <div><a href={project.documentUrl} target="_blank" rel="noopener noreferrer">Open memo copy</a></div>
                          )}
                        </div>
                        <span className="etc-date">
                          {monthLabel(project.etc)}
                          {project.etc && <small className="etc-source">Interim memo</small>}
                        </span>
                      </div>
                    ))}
                  </div>
                </td>
                <td>
                  <div
                    className="plot"
                    style={{ backgroundSize: 100 / length + "% 100%" }}
                  >
                    <span className="track" />
                    {drawInterval && (
                      <span
                        className={"interval " + intervalTone}
                        style={{
                          left: drawInterval.left + "%",
                          width: drawInterval.width + "%",
                        }}
                        title={interim ? "Interim cover · " + label : label}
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
                          markerAlt.cod + " " + monthLabel(row.effectiveCod)
                        }
                        title={
                          markerAlt.cod + " " + monthLabel(row.effectiveCod)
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
function TransmissionSchedule({ id, user }: { id: string; user: User }) {
  const schedule = useQuery({
    queryKey: ["plant-readiness", user.id, id],
    queryFn: ({ signal }) =>
      api<Readiness[]>("/dashboard/plant/" + id, { signal }),
  });
  const chart = (schedule.data ?? [])
    .filter((row) => row.monthGap !== null)
    .map((row, i) => ({
      name: row.componentName || "Component " + (i + 1),
      months: row.monthGap,
    }));
  return (
    <section aria-label="Transmission schedule">
      <h3>Transmission schedule</h3>
      {schedule.isPending && <p role="status">Loading transmission schedule...</p>}
      {schedule.isError && (
        <LoadError retry={() => void schedule.refetch()}>Could not load the component schedule.</LoadError>
      )}
      {schedule.data?.map((row) => (
        <section
          className="component-detail"
          key={row.componentId ?? "unlinked"}
        >
          <h4>{row.componentName || "Grid connection"}</h4>
          <p>
            Latest COD {monthLabel(row.effectiveCod)} · TPDC ETC{" "}
            {monthLabel(row.tpdcEtc)}
          </p>
          <p>
            {row.hasInterimCoverage
              ? "Interim cover"
              : row.scheduleStatus === "INSUFFICIENT_DATA"
              ? "Insufficient schedule data"
              : row.scheduleStatus === "MISMATCHED"
                ? "Mismatched"
                : "Aligned"}
          </p>
        </section>
      ))}
      {chart.length > 1 && (
        <Suspense fallback={<p role="status">Loading chart…</p>}>
          <ComponentGapChart data={chart} />
        </Suspense>
      )}
    </section>
  );
}
export function Overview() {
  const user = useOutletContext<User>();
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [plantFilters, setPlantFilters] = useState<PlantFilterValues>({});
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const query = plantFilterQuery(plantFilters, term);
  const querySuffix = query ? "?" + query : "";
  const [plantId, setPlantId] = useState<string | null>(null);
  const summary = useQuery({
    queryKey: ["summary", user.id, query],
    queryFn: ({ signal }) =>
      api<Summary>("/dashboard/summary" + querySuffix, { signal }),
  });
  const timeline = useQuery({
    queryKey: ["timeline", user.id, query],
    queryFn: ({ signal }) => loadTimeline(signal, query),
  });
  const rows = groupFilter(timeline.data ?? [], filter);
  const groups = groupPlants(rows);
  const chartQuery = filter === "all" ? summary : timeline;
  const capacityTotals = new Map<string, number>();
  if (filter !== "all") {
    for (const [plant] of groups) {
      const mw = plant.ratedCapacityMw ?? 0;
      if (mw <= 0) continue;
      const type = plant.plantType?.trim() || "Unspecified type";
      capacityTotals.set(type, (capacityTotals.get(type) ?? 0) + mw);
    }
  }
  const chartData = filter === "all"
    ? summary.data?.capacityByPlantType ?? []
    : [...capacityTotals].map(([name, capacityMw]) => ({ name, capacityMw }))
      .sort((a, b) => b.capacityMw - a.capacityMw || a.name.localeCompare(b.name));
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
    <div className="overview-page">
      <div className="overview-controls">
        <div className="overview-plant-filters">
          <PlantFilters
            userId={user.id}
            filters={plantFilters}
            onChange={(next) => {
              setPlantFilters(next);
              setPage(1);
            }}
          />
          <label className="directory-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search plants"
              placeholder="Search plant or developer"
              value={search}
              maxLength={100}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>
        </div>
        {summary.isError && (
          <LoadError retry={() => void summary.refetch()}>
            Could not load readiness counts.
          </LoadError>
        )}
        <div className="overview-summary-grid">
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
                  <span className="kpi-foot">
                    {key === "monitoredPlants"
                      ? summary.data?.totalRatedCapacityMw == null
                        ? "— MW"
                        : summary.data.totalRatedCapacityMw.toLocaleString(
                            "en-PH",
                            { maximumFractionDigits: 6 },
                          ) + " MW"
                      : detail}
                  </span>
                </button>
              ),
            )}
          </section>
          <section
            className="overview-capacity"
            aria-labelledby="overview-capacity-title"
            aria-busy={chartQuery.isPending}
          >
            <h2 id="overview-capacity-title">Rated capacity by plant type</h2>
            {chartQuery.isPending ? (
              <p className="empty" role="status">
                Loading rated capacity…
              </p>
            ) : (
              chartQuery.isSuccess && (
                <Suspense
                  fallback={
                    <p className="empty" role="status">
                      Loading chart…
                    </p>
                  }
                >
                  <PlantCapacityChart
                    data={chartData}
                  />
                </Suspense>
              )
            )}
          </section>
        </div>
      </div>
      <section
        className="timeline-panel"
        aria-labelledby="timeline-title"
        tabIndex={0}
      >
        <div className="timeline-heading">
          <h2 id="timeline-title">
            Generation–Transmission Readiness Timeline
          </h2>
          <p>Latest COD vs TPDC ETC • monthly comparison</p>
        </div>
        <div className="legend">
          <span>
            <img src="/cod-legend.svg" alt="" />
            Latest COD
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
                  .querySelector("[data-plant-focus]")
                  ?.removeAttribute("data-plant-focus");
                document.activeElement?.setAttribute("data-plant-focus", "");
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
            {filter === "all" && !query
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
      {plantId && (
        <PlantPreview key={plantId} id={plantId} user={user} close={() => setPlantId(null)}>
          <TransmissionSchedule id={plantId} user={user} />
        </PlantPreview>
      )}
    </div>
  );
}
