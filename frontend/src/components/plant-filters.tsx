import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DropdownMenu, Popover } from "radix-ui";
import { CalendarDays, Check, ChevronDown } from "lucide-react";
import { api } from "../lib/api";
import { Button } from "./ui/button";
import "../plant-directory.css";

const regions = ["Luzon", "Visayas", "Mindanao"] as const;
const filterFields = [
  { key: "region", label: "Region" },
  { key: "doeStatus", label: "DOE Status" },
  { key: "geaId", label: "GEA Status" },
  { key: "plantTypeId", label: "Plant Type" },
  { key: "substationId", label: "Substation" },
] as const;
const powerPlantFields = [
  { key: "ngcpRegion", label: "NGCP Region" },
  { key: "ngcpDistrict", label: "NGCP District" },
  { key: "sisStatus", label: "SIS Status" },
] as const;
const overviewFields = [...filterFields, { key: "taskForce200", label: "TF200" }] as const;
const allFilterFields = [...overviewFields, ...powerPlantFields];
type FilterKey = (typeof allFilterFields)[number]["key"];
type FilterOption = { value: string; label: string };
type FilterOptions = Record<Exclude<FilterKey, "region" | "taskForce200">, FilterOption[]>;
const regionOptions = [
  ...regions.map((name) => ({ value: name, label: name })),
  { value: "unclassified", label: "Unclassified" },
];
const taskForceOptions = [
  { value: "yes", label: "Included" },
  { value: "no", label: "Not included" },
  { value: "unrecorded", label: "Not recorded" },
];
type CodRange = { from: string; to: string };
export type PlantFilterValues = Partial<Record<FilterKey, string[]>> & { codRange?: CodRange };

export function plantFilterQuery(filters: PlantFilterValues, search = "") {
  const query = new URLSearchParams();
  if (search) query.set("search", search);
  if (filters.codRange) {
    query.set("codFrom", filters.codRange.from);
    query.set("codTo", filters.codRange.to);
  }
  for (const { key } of allFilterFields)
    for (const value of filters[key] ?? []) query.append(key, value);
  return query.toString();
}

function CodDateFilter({ range, apply }: { range?: CodRange; apply: (range?: CodRange) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  return (
    <Popover.Root open={open} onOpenChange={next => {
      if (next) {
        setFrom(range?.from ?? "");
        setTo(range?.to ?? "");
      }
      setOpen(next);
    }}>
      <Popover.Trigger asChild>
        <Button data-filter-active={range ? "" : undefined}
          aria-label={range ? `COD date range, ${range.from} to ${range.to}` : undefined}>
          <CalendarDays size={14} aria-hidden="true" /> COD Date Range
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content className="directory-filter-menu cod-date-filter" align="start" sideOffset={6} aria-label="Latest COD date range">
          <form onSubmit={event => {
            event.preventDefault();
            if (!from || !to || to < from) return;
            apply({ from, to });
            setOpen(false);
          }}>
            <label>Start date<input type="date" required value={from} onChange={event => {
              const next = event.target.value;
              setFrom(next);
              if (!next || to < next) setTo("");
            }} /></label>
            <label>End date<input type="date" required disabled={!from} min={from || undefined}
              value={to} onChange={event => setTo(event.target.value)} /></label>
            <div className="cod-date-actions">
              {range && <Button onClick={() => { apply(); setOpen(false); }}>Clear range</Button>}
              <Button type="submit" className="primary" disabled={!from || !to || to < from}>Apply</Button>
            </div>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function PlantFilters({
  userId,
  filters,
  onChange,
  powerPlants = false,
}: {
  userId: string;
  filters: PlantFilterValues;
  onChange: (filters: PlantFilterValues) => void;
  powerPlants?: boolean;
}) {
  const filterOptions = useQuery({
    queryKey: ["plant-filter-options", userId, powerPlants],
    queryFn: ({ signal }) =>
      api<FilterOptions>("/plants/filter-options" + (powerPlants ? "?powerPlants=true" : ""), { signal }),
  });
  function toggleFilter(key: FilterKey, value: string, checked: boolean) {
    const values = filters[key] ?? [];
    onChange({
      ...filters,
      [key]: checked
        ? [...new Set([...values, value])].sort()
        : values.filter((item) => item !== value),
    });
  }
  const selectedCount = !!filters.codRange || allFilterFields.some(({ key }) => filters[key]?.length);
  return (
    <div className="directory-filters" role="group" aria-label="Plant filters">
      {(powerPlants ? [...filterFields, ...powerPlantFields] : overviewFields).map(({ key, label }) => {
        const staticOptions = key === "region" ? regionOptions : key === "taskForce200" ? taskForceOptions : null;
        const options = key === "region" ? regionOptions
          : key === "taskForce200" ? taskForceOptions : (filterOptions.data?.[key] ?? []);
        const values = filters[key] ?? [];
        return (
          <DropdownMenu.Root key={key}>
            <DropdownMenu.Trigger asChild>
              <Button
                disabled={!staticOptions && !filterOptions.data}
                data-filter-active={powerPlants && values.length > 0 ? "" : undefined}
                aria-label={powerPlants && values.length > 0 ? `${label}, ${values.length} selected` : undefined}
              >
                {label}
                {!powerPlants && values.length > 0 && ` (${values.length})`}
                <ChevronDown size={14} aria-hidden="true" />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                className="directory-filter-menu"
                align="start"
                sideOffset={6}
              >
                {options.length === 0 && (
                  <DropdownMenu.Item disabled>
                    No options available
                  </DropdownMenu.Item>
                )}
                {options.map(({ value, label }) => (
                  <DropdownMenu.CheckboxItem
                    key={value}
                    className="directory-filter-option"
                    checked={values.includes(value)}
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(checked) =>
                      toggleFilter(key, value, checked)
                    }
                  >
                    <span className="directory-filter-check">
                      <DropdownMenu.ItemIndicator>
                        <Check size={14} aria-hidden="true" />
                      </DropdownMenu.ItemIndicator>
                    </span>
                    {label}
                  </DropdownMenu.CheckboxItem>
                ))}
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        );
      })}
      {powerPlants && <CodDateFilter range={filters.codRange} apply={codRange => onChange({ ...filters, codRange })} />}
      {(powerPlants || selectedCount) && (
        <Button className={!selectedCount ? "invisible" : undefined} onClick={() => onChange({})}>
          Clear filters
        </Button>
      )}
      {filterOptions.isError && (
        <Button onClick={() => void filterOptions.refetch()}>
          Retry loading filters
        </Button>
      )}
    </div>
  );
}
