import { describe, expect, it } from "vitest";
import {
  groupFilter,
  groupPlants,
  monthIndex,
  plantSchedule,
  positions,
} from "./readiness";
import type { Readiness } from "./api";
const plant: Readiness = {
  plantId: "plant",
  plantName: "Plant",
  company: null,
  ratedCapacityMw: null,
  componentId: "a",
  componentName: "A",
  doeTargetCod: "2030-01-20",
  effectiveCod: "2030-02-20",
  tpdcEtc: "2030-12-01",
  monthGap: 10,
  scheduleStatus: "MISMATCHED",
  hasInterimCoverage: true,
  isFullyGridReady: false,
  primaryGridRequirements: [],
  interimProjects: [],
};
const range = { start: monthIndex("2030-01")!, end: monthIndex("2030-12")! };
describe("readiness timeline", () => {
  it("places markers by month inside the selected range", () => {
    const markers = positions(plant, range);
    expect(markers.cod).toBeCloseTo(12.5);
    expect(markers.etc).toBeCloseTo(95.8333);
    expect(markers.interval?.width).toBeCloseTo(83.3333);
  });
  it("leaves missing COD and its interval unplotted", () => {
    const markers = positions({ ...plant, effectiveCod: null }, range);
    expect(markers.cod).toBeNull();
    expect(markers.etc).not.toBeNull();
    expect(markers.interval).toBeNull();
  });
  it("filters by plant using all its components", () => {
    const second = {
      ...plant,
      componentId: "b",
      scheduleStatus: "ALIGNED",
    } as const;
    const rows = [plant, second];
    expect(groupFilter(rows, "aligned")).toEqual([]);
    expect(groupFilter(rows, "mismatched")).toEqual([]);
    const uncovered = rows.map(row => ({ ...row, hasInterimCoverage: false }));
    expect(groupFilter(uncovered, "mismatched")).toEqual(uncovered);
    expect(groupFilter(rows, "interim")).toEqual(rows);
  });
  it("only classifies plants with no recorded component ETC as unassessed", () => {
    const undated = { ...plant, tpdcEtc: null, scheduleStatus: "INSUFFICIENT_DATA" } as const;
    const noEtc = { ...undated, plantId: "no-etc" };
    const noCod = { ...plant, effectiveCod: null, plantId: "no-cod" };
    const ready = { ...undated, plantId: "ready", isFullyGridReady: true };
    expect(groupFilter([plant, undated, noEtc, noCod, ready], "unassessed")).toEqual([noEtc]);
  });
  it("groups component markers by month and uses the latest known ETC for the gap", () => {
    const rows = [
      plant,
      { ...plant, componentId: "b", componentName: "B", tpdcEtc: "2032-07-01" },
      { ...plant, componentId: null, componentName: "Interim connection memo", tpdcEtc: "2032-07-23", fromInterimMemo: true },
      { ...plant, plantId: "unit-2" },
    ];
    const groups = groupPlants(rows);
    expect(groups).toHaveLength(2);
    expect(plantSchedule(groups[0])).toMatchObject({
      gap: 29,
      latest: "2032-07-23",
      latestFromInterim: true,
      completions: [
        { date: "2030-12-01", components: ["A"] },
        { date: "2032-07-23", components: ["B", "Interim connection memo"] },
      ],
    });
  });
});
