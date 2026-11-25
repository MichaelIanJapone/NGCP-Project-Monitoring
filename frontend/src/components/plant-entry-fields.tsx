import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { PlantInput } from "../lib/plant-import";
import { Button } from "./ui/button";

type Choice = { id: string; label: string | null };
type Options = {
  types: { id: string; plantType: string | null }[];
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
  planningRiskStatuses: string[];
  groupImplementors: string[];
};

export type ManualPlantInput = PlantInput & {
  typeId?: string;
  locationIds?: string[];
  completionPercent?: number;
  latestCod?: string;
  includedInDoeTaskForce200Projects?: string;
  geaId?: string;
  doeStatus?: string;
  planningRiskStatus?: string;
  connectionStatusId?: string;
  groupImplementor?: string;
};

export function readPlantEntry(fields: FormData): ManualPlantInput {
  const value = (name: string) =>
    String(fields.get(name) ?? "").trim() || undefined;
  const number = (name: string) =>
    value(name) === undefined ? undefined : Number(value(name));
  return {
    name: value("name") ?? "",
    company: value("company"),
    typeId: value("typeId"),
    locationIds: fields.getAll("locationIds").map(String),
    ratedMwacCapacityAsPerDoeFile: number("capacity"),
    doeTargetCod: value("doeTargetCod"),
    plantStatus: value("plantStatus"),
    completionPercent: number("completionPercent"),
    latestCod: value("latestCod"),
    includedInDoeTaskForce200Projects: value(
      "includedInDoeTaskForce200Projects",
    ),
    geaId: value("geaId"),
    doeStatus: value("doeStatus"),
    planningRiskStatus: value("planningRiskStatus"),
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

export function PlantEntryFields({
  query,
  initial = {},
  locationIds = [],
}: {
  query: ReturnType<typeof usePlantEntryOptions>;
  initial?: Record<string, string>;
  locationIds?: string[];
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
          <SelectField
            name="typeId"
            initial={initial.typeId}
            label="Plant type"
            choices={options.types.map((row) => ({
              id: row.id,
              label: row.plantType,
            }))}
          />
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
        <fieldset className="plant-location-options">
          <legend>Plant locations</legend>
          {options.locations.length ? (
            <div>
              {options.locations.map((location) => (
                <label key={location.id}>
                  <input
                    type="checkbox"
                    name="locationIds"
                    value={location.id}
                    defaultChecked={locationIds.includes(location.id)}
                  />
                  <span>
                    {location.combined ||
                      [
                        location.municipality,
                        location.province,
                        location.region,
                      ]
                        .filter(Boolean)
                        .join(", ") ||
                      "Unnamed location"}
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p>No locations are configured.</p>
          )}
        </fieldset>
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
              name="latestCod"
              type="month"
              defaultValue={initial.latestCod}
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
          <SelectField
            name="geaId"
            initial={initial.geaId}
            label="GEA status"
            choices={options.geaStatuses.map((row) => ({
              id: row.id,
              label: row.geaStatus,
            }))}
          />
          <SelectField
            name="doeStatus"
            initial={initial.doeStatus}
            label="DOE status"
            choices={options.doeStatuses}
          />
          <SelectField
            name="planningRiskStatus"
            initial={initial.planningRiskStatus}
            label="Planning risk status"
            choices={options.planningRiskStatuses}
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
