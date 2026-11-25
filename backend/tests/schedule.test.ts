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
      id: 'plant', name: 'Plant', doeTargetCod: cod, interimCovered: true,
      studyByPlants: [{ owner: { connectionRequirementByStudy: [
        { component: { id: 'early', name: 'Early', etc: early } },
        { component: { id: 'late', name: 'Late', etc: late } },
      ] } }],
    }]);
    expect(counts).toEqual({
      monitoredPlants: 1, alignedPlants: 0, mismatchedPlants: 1,
      interimCoveredPlants: 1, insufficientScheduleDataPlants: 0, unassessedPlants: 0,
    });
  });
});

