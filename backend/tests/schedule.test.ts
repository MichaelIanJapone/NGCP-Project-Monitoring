import { describe, expect, it } from 'vitest';
import { schedule, summarize } from '../src/readiness-service.js';

describe('readiness', () => {
  const cod = new Date('2030-02-28');
  const early = new Date('2030-02-01');
  const late = new Date('2030-12-01');

  it('compares months and handles either missing date', () => {
    expect(schedule(cod, early)).toEqual({ monthGap: 0, scheduleStatus: 'ALIGNED' });
    expect(schedule(cod, late)).toEqual({ monthGap: 10, scheduleStatus: 'MISMATCHED' });
    expect(schedule(cod, new Date('2029-12-31')).monthGap).toBe(-2);
    for (const [start, end] of [[null, early], [cod, null]] as const) {
      expect(schedule(start, end)).toEqual({ monthGap: null, scheduleStatus: 'INSUFFICIENT_DATA' });
    }
  });

  it('counts one plant with multiple components and independent interim coverage', () => {
    const counts = summarize([{
      id: 'plant', name: 'Plant', company: null, type: null, ratedMwacCapacityAsPerDoeFile: 28.6, doeTargetCod: new Date("2030-01-01"), effectiveCod: cod, memoByPlants: [{ owner: { id: 'memo', title: 'Interim request', detailsOfApprovedInterimConnection: 'Temporary connection', estimatedTargetCompletionOfInterimConnection: early, memoCopyLink: null } }],
      legacyId: null, planningRiskStatus: null,
      otcaByPlants: [{ owner: { methodOfConnection: 'Embedded Connection' } }],
      studyByPlants: [{ owner: { category: { categories: 'No grid project required' }, connectionRequirementByStudy: [
        { component: { id: 'early', name: 'Early', etc: early }, detailsOfGridConnectionRequirements: null },
        { component: { id: 'late', name: 'Late', etc: late }, detailsOfGridConnectionRequirements: null },
      ] } }],
    }]);
    expect(counts).toEqual({
      monitoredPlants: 1, totalRatedCapacityMw: 28.6, alignedPlants: 0, mismatchedPlants: 0,
      interimCoveredPlants: 1, insufficientScheduleDataPlants: 0, unassessedPlants: 0,
      fullyGridReadyPlants: 1,
    });
  });

  it('qualifies either connection rule independently, even without an ETC', () => {
    const plant = { id: 'plant', name: 'Plant', company: null, type: null, ratedMwacCapacityAsPerDoeFile: null, doeTargetCod: null, effectiveCod: null, memoByPlants: [], legacyId: null, planningRiskStatus: null };
    const category = (categories: string) => ({ owner: { category: { categories }, connectionRequirementByStudy: [] } });
    const otca = (methodOfConnection: string) => ({ owner: { methodOfConnection } });
    expect(summarize([
      { ...plant, otcaByPlants: [otca('Through Non-NGCP Substation')], studyByPlants: [] },
      { ...plant, id: 'category', otcaByPlants: [otca('Direct Connection')], studyByPlants: [category('No Grid Requirement')] },
      { ...plant, id: 'direct', otcaByPlants: [otca('Direct Connection')], studyByPlants: [category('No assessment yet')] },
      { ...plant, id: 'imported', legacyId: 1, planningRiskStatus: 'Fully Grid-Ready', otcaByPlants: [], studyByPlants: [] },
      { ...plant, id: 'manual', planningRiskStatus: 'Fully Grid-Ready', otcaByPlants: [], studyByPlants: [] },
    ])).toMatchObject({ fullyGridReadyPlants: 3, unassessedPlants: 2 });
  });
});

