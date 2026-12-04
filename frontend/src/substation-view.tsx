import { DetailLink } from "./detail-links";
import { useDeferredValue, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useOutletContext } from "react-router-dom";
import { Dialog } from "radix-ui";
import { Search, X, Zap } from "lucide-react";
import { Button } from "./components/ui/button";
import { api, type User } from "./lib/api";

type Substation = {
  id: string;
  legacyId: number | null;
  substationName: string | null;
  grid: string | null;
  substationStatus: string | null;
  region: { regionDistrict: string | null; ngcpArea: string | null } | null;
  location: { province: string | null; municipality: string | null } | null;
  _count: { otcaBySubstation: number };
};
type Connection = {
  id: string;
  number: number | null;
  status: string | null;
  cotaStatus: string | null;
  plants: { target: { id: string; name: string | null } }[];
};
const grids = ["Luzon", "Visayas", "Mindanao"];
const pageSize = 20;
const location = (row: Substation) =>
  [row.location?.municipality, row.location?.province]
    .filter(Boolean)
    .join(", ") || "—";
const name = (row: Substation) =>
  row.substationName ||
  (row.legacyId === null
    ? "Unnamed substation"
    : "Substation #" + row.legacyId);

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

function SubstationDetails({
  row,
  close,
  restoreFocus,
}: {
  row: Substation;
  close: () => void;
  restoreFocus: () => void;
}) {
  const user = useOutletContext<User>();
  const [page, setPage] = useState(1);
  const records = useQuery({
    queryKey: ["substation-connections", user.id, row.id, page],
    queryFn: ({ signal }) =>
      api<Connection[]>(
        `/substations/${row.id}/otca?limit=${pageSize}&page=${page}`,
        { signal },
      ),
    refetchInterval: 30_000,
  });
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
          className="details activity-details"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreFocus();
          }}
        >
          <Dialog.Close asChild>
            <Button className="close" aria-label="Close substation">
              <X size={18} />
            </Button>
          </Dialog.Close>
          <Dialog.Title>{name(row)}</Dialog.Title>
          <Dialog.Description>Substation record</Dialog.Description>
          <section>
            <dl>
              <div>
                <dt>Grid</dt>
                <dd>{row.grid || "—"}</dd>
              </div>
              <div>
                <dt>NGCP region / district</dt>
                <dd>{row.region?.regionDistrict || "—"}</dd>
              </div>
              <div>
                <dt>NGCP area</dt>
                <dd>{row.region?.ngcpArea || "—"}</dd>
              </div>
              <div>
                <dt>Location</dt>
                <dd>{location(row)}</dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>{row.substationStatus || "—"}</dd>
              </div>
            </dl>
          </section>
          <section>
            <h3>Linked OTCA applications</h3>
            {records.isPending ? (
              <p role="status">Loading connections…</p>
            ) : records.isError ? (
              <p role="alert">
                Couldn’t load connections.{" "}
                <Button onClick={() => void records.refetch()}>
                  Try again
                </Button>
              </p>
            ) : records.data.length ? (
              <ul>
                {records.data.map((record) => (
                  <li key={record.id}>
                    <DetailLink className="work-record" to={"/activities?" + new URLSearchParams({
                      tab: record.cotaStatus ? "cota" : "pass",
                      record: record.id,
                    })}>
                      {record.number == null
                        ? "OTCA application"
                        : "OTCA " + record.number}
                    </DetailLink>
                    <p>
                      {record.cotaStatus ||
                        record.status ||
                        "Status not recorded"}
                    </p>
                    {record.plants.map(({ target }) => (
                      <p key={target.id}>
                        <DetailLink to={"/power-plants?plant=" + target.id}>
                          {target.name || "Unnamed plant"}
                        </DetailLink>
                      </p>
                    ))}
                  </li>
                ))}
              </ul>
            ) : (
              <p>No linked OTCA applications.</p>
            )}
            <Pager
              page={page}
              more={records.data?.length === pageSize}
              change={setPage}
            />
          </section>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SubstationView() {
  const user = useOutletContext<User>();
  const [grid, setGrid] = useState("");
  const [application, setApplication] = useState("");
  const [search, setSearch] = useState("");
  const term = useDeferredValue(search.trim());
  const [pagination, setPagination] = useState({ term: "", page: 1 });
  const [selected, setSelected] = useState<Substation | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const page = pagination.term === term ? pagination.page : 1;
  const list = useQuery({
    queryKey: ["substations", user.id, grid, application, term, page],
    queryFn: ({ signal }) => {
      const query = new URLSearchParams({
        page: String(page),
        limit: String(pageSize),
      });
      if (term) query.set("search", term);
      if (grid) query.set("grid", grid);
      if (application) query.set("application", application);
      return api<Substation[]>("/substations?" + query, { signal });
    },
    refetchInterval: 30_000,
  });
  return (
    <section>
      <header className="work-heading">
        <p className="eyebrow">Project Performance / Substations</p>
        <h1>Substation View</h1>
      </header>
      <div className="work-card">
        <div className="work-tools">
          <label className="work-search">
            <Search size={17} aria-hidden="true" />
            <input
              type="search"
              aria-label="Search substations"
              placeholder="Search substation name"
              maxLength={100}
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
          <select
            aria-label="Grid"
            value={grid}
            onChange={(event) => {
              setGrid(event.target.value);
              setPagination({ term, page: 1 });
            }}
          >
            <option value="">All grids</option>
            {grids.map((grid) => (
              <option key={grid}>{grid}</option>
            ))}
          </select>
          <select
            aria-label="Application"
            value={application}
            onChange={(event) => {
              setApplication(event.target.value);
              setPagination({ term, page: 1 });
            }}
          >
            <option value="">All substations</option>
            <option value="with">With applications</option>
            <option value="without">Without applications</option>
          </select>
        </div>
        {list.isPending ? (
          <div
            className="directory-skeleton"
            role="status"
            aria-label="Loading substations"
          >
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        ) : list.isError ? (
          <p className="work-empty" role="alert">
            Couldn’t load substations.{" "}
            <Button onClick={() => void list.refetch()}>Try again</Button>
          </p>
        ) : list.data.length ? (
          <div
            className="work-scroll"
            role="region"
            aria-label="Scrollable substations"
            tabIndex={0}
          >
            <table className="work-table">
              <thead>
                <tr>
                  {[
                    "Substation",
                    "Grid",
                    "Region / district",
                    "Location",
                    "Status",
                    "Linked OTCA",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {list.data.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <button
                        className="work-record"
                        type="button"
                        onClick={(event) => {
                          trigger.current = event.currentTarget;
                          setSelected(row);
                        }}
                      >
                        {name(row)}
                      </button>
                    </th>
                    <td>{row.grid || "—"}</td>
                    <td>{row.region?.regionDistrict || "—"}</td>
                    <td>{location(row)}</td>
                    <td>{row.substationStatus || "—"}</td>
                    <td>{row._count.otcaBySubstation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="work-empty">
            <Zap size={23} aria-hidden="true" />
            <strong>
              {term || grid || application
                ? "No substations match these filters."
                : "No substations recorded."}
            </strong>
          </div>
        )}
        <Pager
          page={page}
          more={list.data?.length === pageSize}
          change={(next) => setPagination({ term, page: next })}
        />
      </div>
      {selected && (
        <SubstationDetails
          key={selected.id}
          row={selected}
          close={() => setSelected(null)}
          restoreFocus={() => trigger.current?.focus()}
        />
      )}
    </section>
  );
}
