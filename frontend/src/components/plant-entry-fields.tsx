import { useQuery } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { api } from "../lib/api";
import type { PlantInput } from "../lib/plant-import";
import { Button } from "./ui/button";

type Choice = { id: string; label: string | null };
type Options = {
  types: { id: string; plantType: string | null }[];
  locationDirectory: { combined: string | null; municipality: string | null; province: string | null }[];
  locations: {
    id: string;
    combined: string | null;
    municipality: string | null;
    province: string | null;
    region: string | null;
  }[];
  geaStatuses: { id: string; geaStatus: string | null }[];
  connectionStatuses: { id: string; classification: string | null }[];
  plantStatuses: string[];
  taskForceOptions: string[];
  doeStatuses: string[];
  groupImplementors: string[];
};

export type ManualPlantInput = PlantInput & {
  typeId?: string;
  plantTypeName?: string;
  locationIds?: string[];
  location?: { municipality: string; province: string };
  completionPercent?: number;
  latestCod?: string;
  includedInDoeTaskForce200Projects?: string;
  geaId?: string;
  geaStatusName?: string;
  doeStatus?: string;
  connectionStatusId?: string;
  groupImplementor?: string;
};

export function readPlantEntry(fields: FormData): ManualPlantInput {
  const value = (name: string) =>
    String(fields.get(name) ?? "").trim() || undefined;
  const number = (name: string) =>
    value(name) === undefined ? undefined : Number(value(name));
  const municipality = value("municipality");
  const province = value("province");
  return {
    name: value("name") ?? "",
    company: value("company"),
    typeId: value("typeId"),
    plantTypeName: value("plantTypeName"),
    locationIds: fields.getAll("locationIds").map(String),
    location: municipality || province ? { municipality: municipality ?? "", province: province ?? "" } : undefined,
    ratedMwacCapacityAsPerDoeFile: number("capacity"),
    doeTargetCod: value("doeTargetCod"),
    plantStatus: value("plantStatus"),
    completionPercent: number("completionPercent"),
    latestCod: value("latestCod"),
    includedInDoeTaskForce200Projects: value(
      "includedInDoeTaskForce200Projects",
    ),
    geaId: value("geaId"),
    geaStatusName: value("geaStatusName"),
    doeStatus: value("doeStatus"),
    connectionStatusId: value("connectionStatusId"),
    groupImplementor: value("groupImplementor"),
  };
}

function SelectField({
  name,
  label,
  choices,
  initial = "",
}: {
  name: string;
  label: string;
  choices: Choice[] | string[];
  initial?: string;
}) {
  return (
    <div className="plant-select-field">
      <label htmlFor={"plant-entry-" + name}>{label}</label>
      <select id={"plant-entry-" + name} name={name} defaultValue={initial}>
        <option value="">Select an option</option>
        {initial &&
          !choices.some((choice) =>
            typeof choice === "string"
              ? choice === initial
              : choice.id === initial && choice.label,
          ) && (
            <option value={initial}>
              {"Current value" +
                (typeof choices[0] === "string" ? ": " + initial : "")}
            </option>
          )}
        {choices.map((choice) =>
          typeof choice === "string" ? (
            <option key={choice} value={choice}>
              {choice}
            </option>
          ) : (
            choice.label && (
              <option key={choice.id} value={choice.id}>
                {choice.label}
              </option>
            )
          ),
        )}
      </select>
    </div>
  );
}

export function usePlantEntryOptions(userId: string, enabled: boolean) {
  return useQuery({
    queryKey: ["plant-entry-options", userId],
    queryFn: ({ signal }) => api<Options>("/plants/entry-options", { signal }),
    enabled,
  });
}

export function editablePlantLocation(locations: Options["locations"], ids: string[]) {
  return ids.map(id => locations.find(row => row.id === id))
    .find(row => row?.municipality || row?.province);
}

function PlantLocationEntry({ locations, primary }: {
  locations: Options["locationDirectory"];
  primary?: Options["locations"][number];
}) {
  const [search, setSearch] = useState([primary?.municipality, primary?.province].filter(Boolean).join(", "));
  const [searching, setSearching] = useState(false);
  const [municipality, setMunicipality] = useState(primary?.municipality ?? "");
  const [province, setProvince] = useState(primary?.province ?? "");
  const term = search.trim().toLowerCase();
  const matches = new Map<string, { municipality: string; province: string; label: string }>();
  if (searching && term) {
    for (const location of locations) {
      const city = location.municipality?.trim() ?? "";
      const region = location.province?.trim() ?? "";
      const label = [city, region].filter(Boolean).join(", ");
      if (!label || ![label, location.combined].some(value => value?.toLowerCase().includes(term))) continue;
      matches.set(label.toLowerCase(), { municipality: city, province: region, label });
      if (matches.size === 8) break;
    }
  }
  return (
    <>
      <label>
        Location
        <input type="search" value={search} placeholder="Search by city, municipality, or province"
          autoComplete="off" onChange={event => {
            setSearch(event.target.value);
            setSearching(true);
          }} />
      </label>
      {searching && term && (matches.size ? (
        <ul className="plant-location-matches" aria-label="Matching locations">
          {[...matches.entries()].map(([key, location]) => (
            <li key={key}>
              <Button onClick={() => {
                setSearch(location.label);
                setMunicipality(location.municipality);
                setProvince(location.province);
                setSearching(false);
              }}>{location.label}</Button>
            </li>
          ))}
        </ul>
      ) : <p role="status">No matching saved location. Enter the city and province below.</p>)}
      <div className="plant-form-grid">
        <label>City / Municipality<input name="municipality" value={municipality} maxLength={255}
          onChange={event => setMunicipality(event.target.value)} /></label>
        <label>Province<input name="province" value={province} maxLength={255}
          onChange={event => setProvince(event.target.value)} /></label>
      </div>
    </>
  );
}

export function NamedChoiceField({ name, label, choices, initial = "", onValueChange }: {
  name: string;
  label: string;
  choices: (string | null)[];
  initial?: string;
  onValueChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(initial);
  const [menu, setMenu] = useState<"all" | "matches" | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const list = id + "-suggestions";
  const term = menu === "matches" ? value.trim().toLowerCase() : "";
  const options = [...new Set(choices)].filter((choice): choice is string =>
    Boolean(choice?.trim() && choice.toLowerCase().includes(term)),
  );
  return (
    <div className="plant-named-choice" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setMenu(null);
    }} onKeyDown={event => {
      if (event.key === "Escape" && menu) {
        event.preventDefault();
        event.stopPropagation();
        setMenu(null);
        input.current?.focus();
      }
    }}>
      <label htmlFor={id}>{label}</label>
      <div className="plant-named-choice-control">
        <input ref={input} id={id} name={name} value={value} maxLength={255} autoComplete="off"
          onChange={event => {
            setValue(event.target.value);
            onValueChange?.(event.target.value);
            setMenu("matches");
          }}
          onKeyDown={event => {
            if (event.key === "ArrowDown" && !menu) {
              event.preventDefault();
              setMenu("all");
            }
          }} />
        <Button aria-label={`Browse ${label.toLowerCase()} options`} aria-expanded={menu !== null} aria-controls={list}
          onClick={() => setMenu(menu === "all" ? null : "all")}>
          <ChevronDown size={16} aria-hidden="true" />
        </Button>
      </div>
      {menu && (
        <ul id={list} className="plant-location-matches plant-named-choice-menu" aria-label={`${label} options`}>
          {options.map(option => (
            <li key={option}><Button onClick={() => {
              setValue(option);
              onValueChange?.(option);
              setMenu(null);
              input.current?.focus();
            }}>{option}</Button></li>
          ))}
          {!options.length && <li className="plant-message">No saved match. You can save your typed value.</li>}
        </ul>
      )}
    </div>
  );
}

export function PlantEntryFields({
  query,
  initial = {},
  locationIds = [],
  calculatedCod,
}: {
  query: ReturnType<typeof usePlantEntryOptions>;
  initial?: Record<string, string>;
  locationIds?: string[];
  calculatedCod?: string | null;
}) {
  if (query.isPending) return <p role="status">Loading plant entry options…</p>;
  if (query.isError)
    return (
      <p role="alert">
        Plant entry options couldn’t be loaded.{" "}
        <Button onClick={() => void query.refetch()}>Try again</Button>
      </p>
    );
  const options = query.data;
  const primary = editablePlantLocation(options.locations, locationIds);
  const otherLocationIds = locationIds.filter(id => id !== primary?.id);
  return (
    <>
      <fieldset className="plant-entry-section">
        <legend>Plant information</legend>
        <label>
          Project name as per DOE file
          <input
            name="name"
            defaultValue={initial.name}
            required
            maxLength={255}
            autoComplete="off"
          />
        </label>
        <label>
          Developer / company name
          <input
            name="company"
            defaultValue={initial.company}
            maxLength={255}
          />
        </label>
        <div className="plant-form-grid">
          <NamedChoiceField name="plantTypeName" label="Plant type"
            initial={options.types.find(row => row.id === initial.typeId)?.plantType ?? ""}
            choices={options.types.map(row => row.plantType)} />
          <label>
            Rated capacity (MWac)
            <input
              name="capacity"
              defaultValue={initial.ratedMwacCapacityAsPerDoeFile}
              type="number"
              min={0}
              max={2147483647}
              step="any"
            />
          </label>
        </div>
        <PlantLocationEntry locations={options.locationDirectory ?? []} primary={primary} />
        {!!otherLocationIds.length && <fieldset className="plant-location-options">
          <legend>Other linked locations</legend>
            <div>
              {otherLocationIds.map(id => {
                const location = options.locations.find(row => row.id === id);
                return <label key={id}>
                  <input
                    type="checkbox"
                    name="locationIds"
                    value={id}
                    defaultChecked
                  />
                  <span>
                    {location?.combined ||
                      [
                        location?.municipality,
                        location?.province,
                        location?.region,
                      ]
                        .filter(Boolean)
                        .join(", ") ||
                      "Unnamed location"}
                  </span>
                </label>;
              })}
            </div>
        </fieldset>}
      </fieldset>
      <fieldset className="plant-entry-section">
        <legend>Schedule and progress</legend>
        <div className="plant-form-grid">
          <label>
            DOE target COD
            <input
              name="doeTargetCod"
              type="month"
              defaultValue={initial.doeTargetCod}
            />
          </label>
          <label>
            Latest COD
            <input
              name={calculatedCod === undefined ? "latestCod" : undefined}
              type="month"
              defaultValue={calculatedCod === undefined ? initial.latestCod : calculatedCod?.slice(0, 7)}
              readOnly={calculatedCod !== undefined}
            />
          </label>
          <SelectField
            name="plantStatus"
            initial={initial.plantStatus}
            label="Plant status"
            choices={options.plantStatuses}
          />
          <label>
            Plant completion (%)
            <input
              name="completionPercent"
              defaultValue={initial.completionPercent}
              type="number"
              min={0}
              max={100}
              step="any"
            />
          </label>
        </div>
      </fieldset>
      <fieldset className="plant-entry-section">
        <legend>DOE and grid classification</legend>
        <div className="plant-form-grid">
          <SelectField
            name="includedInDoeTaskForce200Projects"
            initial={initial.includedInDoeTaskForce200Projects}
            label="Included in DOE Task Force 200"
            choices={options.taskForceOptions}
          />
          <NamedChoiceField name="geaStatusName" label="GEA status"
            initial={options.geaStatuses.find(row => row.id === initial.geaId)?.geaStatus ?? ""}
            choices={options.geaStatuses.map(row => row.geaStatus)} />
          <SelectField
            name="doeStatus"
            initial={initial.doeStatus}
            label="DOE status"
            choices={options.doeStatuses}
          />
          <SelectField
            name="connectionStatusId"
            initial={initial.connectionStatusId}
            label="Plant connection status (EDD)"
            choices={options.connectionStatuses.map((row) => ({
              id: row.id,
              label: row.classification,
            }))}
          />
          <SelectField
            name="groupImplementor"
            initial={initial.groupImplementor}
            label="Group implementor"
            choices={options.groupImplementors}
          />
        </div>
      </fieldset>
    </>
  );
}
