import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { digest, token } from '../src/security.js';
import type { Role } from '@prisma/client';

const mutation = { 'X-NGCP-CSRF': '1' };
const base = '/api/v1';
const secret = randomUUID();

describe.skipIf(process.env.NGCP_INTEGRATION !== '1')('API with a disposable PostgreSQL database', () => {
  const app = createApp({ loginLimit: 100 });
  const prefix = randomUUID();
  const accounts: Record<string, { id: string; email: string }> = {};
  const plantIds: string[] = [];

  beforeAll(async () => {
    const passwordHash = await hashPassword(secret);
    const roles: Record<string, Role> = { manager: 'MANAGER', headA: 'SENIOR_HEAD', headB: 'SENIOR_HEAD', engineerA: 'ENGINEER', engineerB: 'ENGINEER' };
    for (const [name, role] of Object.entries(roles)) {
      accounts[name] = await db.user.create({ data: { email: `${prefix}.${name.toLowerCase()}@example.invalid`, name, role, passwordHash } });
    }
    for (const side of ['A', 'B']) {
      const engineerId = accounts[`engineer${side}`].id;
      await db.teamMembership.create({ data: { engineerId, headId: accounts[`head${side}`].id } });
      const plant = await db.plant.create({ data: { name: `${prefix}-${side}`, doeTargetCod: new Date('2030-02-01'), interimCovered: side === 'A' } });
      plantIds.push(plant.id);
      await db.assignment.create({ data: { plantId: plant.id, engineerId } });
    }
  });

  afterAll(async () => { await db.$disconnect(); });

  async function login(name: string) {
    const agent = request.agent(app);
    await agent.post(base + '/auth/login').set(mutation).send({ email: accounts[name].email, password: secret }).expect(200);
    return agent;
  }

  it('shares plant, dashboard, and activity reads across authenticated roles', async () => {
    await request(app).get(base + '/plants').expect(401);
    const manager = await login('manager');
    const head = await login('headA');
    const engineer = await login('engineerA');
    const all = await manager.get(base + '/plants').query({ search: prefix }).expect(200);
    expect(all.body.map((plant: { id: string }) => plant.id)).toEqual(plantIds);
    const expectedSummary = await manager.get(base + '/dashboard/summary').expect(200);
    const expectedActivities = await manager.get(base + '/activities').expect(200);
    for (const client of [head, engineer]) {
      const visible = await client.get(base + '/plants').query({ search: prefix }).expect(200);
      expect(visible.body).toEqual(all.body);
      await client.get(base + '/plants/' + plantIds[1]).expect(200);
      await client.get(base + '/dashboard/plant/' + plantIds[1]).expect(200);
      const summary = await client.get(base + '/dashboard/summary').expect(200);
      expect(summary.body).toEqual(expectedSummary.body);
      const activities = await client.get(base + '/activities').expect(200);
      expect(activities.body).toEqual(expectedActivities.body);
    }
    await engineer.post(base + '/plants').set(mutation).send({ name: 'Denied', interimCovered: true }).expect(403);
  });

  it('creates and imports engineer plants with scoped assignments and rejects duplicate batches', async () => {
    const engineer = await login('engineerA');
    const other = await login('engineerB');
    const head = await login('headA');
    const type = await db.plantType.create({ data: { plantType: 'Fictional test type' } });
    const location = await db.location.create({ data: { province: 'Fictional test province' } });
    const gea = await db.geaStatus.create({ data: { geaStatus: 'Fictional GEA status' } });
    const connection = await db.connectionStatus.create({ data: { classification: 'Fictional grid status' } });
    const options = await engineer.get(base + '/plants/entry-options').expect(200);
    expect(options.body.types).toContainEqual({ id: type.id, plantType: type.plantType });
    await head.get(base + '/plants/entry-options').expect(403);
    const manual = await engineer.post(base + '/plants').set(mutation)
      .send({
        name: prefix + '-manual', ratedMwacCapacityAsPerDoeFile: 42, typeId: type.id,
        locationIds: [location.id, location.id], completionPercent: 0, latestCod: '2032-01-01',
        includedInDoeTaskForce200Projects: 'No', geaId: gea.id, doeStatus: 'Committed',
        planningRiskStatus: 'At Risk', connectionStatusId: connection.id, groupImplementor: 'By P&E',
      }).expect(201);
    const details = await engineer.get(base + '/plants/' + manual.body.id).expect(200);
    expect(details.body).toMatchObject({
      type: { id: type.id }, gea: { id: gea.id }, connectionStatus: { id: connection.id },
      locations: [{ targetId: location.id }], completionPercent: '0', latestCod: '2032-01-01T00:00:00.000Z',
      includedInDoeTaskForce200Projects: 'No', doeStatus: 'Committed', planningRiskStatus: 'At Risk', groupImplementor: 'By P&E',
    });
    await head.get(base + '/plants/' + manual.body.id).expect(200);
    await other.get(base + '/plants/' + manual.body.id).expect(200);
    await other.get(base + '/plants/' + manual.body.id + '/memos').expect(200);
    await other.patch(base + '/plants/' + manual.body.id).set(mutation).send({ plantStatus: 'On Hold' }).expect(404);
    const imported = { name: prefix + '-import', company: 'Fictional developer', doeTargetCod: '2032-03-04' };
    const batch = { rows: [imported] };
    await engineer.post(base + '/plants/import').set(mutation).send(batch).expect(201, { created: 1 });
    await engineer.post(base + '/plants/import').set(mutation).send({ rows: [imported, { name: prefix + '-uncommitted' }] }).expect(409);
    await head.post(base + '/plants/import').set(mutation).send(batch).expect(403);
    const list = await engineer.get(base + '/plants').query({ search: prefix + '-import' }).expect(200);
    expect(list.body).toHaveLength(1);
    expect(list.body[0].doeTargetCod).toBe('2032-03-01T00:00:00.000Z');
    expect(await db.plant.count({ where: { name: prefix + '-uncommitted' } })).toBe(0);
  });

  it('filters plants by island and counts each plant once within an island', async () => {
    const client = await login('engineerA');
    const path = base + '/plants';
    const locations = await db.location.createManyAndReturn({ data: [
      { mainIsland: 'Luzon', province: 'Quezon' }, { mainIsland: 'Luzon', province: 'Rizal' },
      { mainIsland: 'Visayas', province: 'Cebu' },
    ] });
    const search = prefix + ' regional';
    const classified = await db.plant.create({ data: { name: search + ' classified', ratedMwacCapacityAsPerDoeFile: 150,
      locations: { create: locations.map(location => ({ targetId: location.id })) },
    } });
    const gridOnly = await db.location.create({ data: { mainIsland: 'Luzon' } });
    const unclassified = await db.plant.create({ data: {
      name: search + ' unclassified', locations: { create: { targetId: gridOnly.id } },
    } });
    for (const plant of [classified, classified, unclassified]) {
      const study = await db.study.create({ data: { status: 'Completed', plants: { create: { targetId: plant.id } } } });
      if (plant.id === classified.id) await db.activityEvent.create({ data: {
        studyId: study.id, actorId: accounts.headA.id, kind: 'APPROVE', occurredAt: new Date(),
      } });
    }
    for (const [region, expected] of [['Luzon', [classified.id]], ['Visayas', [classified.id]], ['Mindanao', []], ['unclassified', [unclassified.id]]] as const) {
      const result = await client.get(path).query({ search, region }).expect(200);
      expect(result.body.map((row: { id: string }) => row.id)).toEqual(expected);
    }
    await client.get(path).query({ region: 'Unknown' }).expect(400);
    await client.get(path + '/region-summary').query({ search, region: 'Luzon' }).expect(200, {
      totalPlants: 1, plantsWithRatedCapacity: 1, totalRatedCapacityMwac: 150, sisApprovedPlants: 1,
      plantsByNgcpLocation: [{ region: null, plantCount: 1, capacityMw: 150,
        districts: [{ district: null, plantCount: 1, capacityMw: 150 }] }],
    });
    await client.get(path + '/region-summary').query({ search, region: 'unclassified' }).expect(200, {
      totalPlants: 1, plantsWithRatedCapacity: 0, totalRatedCapacityMwac: null, sisApprovedPlants: 1,
      plantsByNgcpLocation: [{ region: null, plantCount: 1, capacityMw: 0,
        districts: [{ district: null, plantCount: 1, capacityMw: 0 }] }],
    });
    const manager = await login('manager');
    await manager.patch(path + '/' + unclassified.id).set(mutation).send({ locationIds: [locations[0].id] }).expect(200);
    await client.get(path).query({ search, region: 'unclassified' }).expect(200, []);
    const updatedRegion = await client.get(path).query({ search, region: 'Luzon' }).expect(200);
    expect(updatedRegion.body.map((row: { id: string }) => row.id)).toContain(unclassified.id);
  });

  it('requires CSRF and revokes sessions on logout', async () => {
    const result = await request(app).post(base + '/auth/login').set(mutation)
      .send({ email: accounts.engineerA.email, password: secret }).expect(200);
    const cookie = result.get('Set-Cookie')![0].split(';')[0];
    await request(app).post(base + '/auth/logout').set('Cookie', cookie).expect(403);
    await request(app).post(base + '/auth/logout').set(mutation).set('Cookie', cookie).expect(204);
    await request(app).get(base + '/auth/me').set('Cookie', cookie).expect(401);
    expect(await db.audit.count({ where: { actorId: accounts.engineerA.id, event: 'LOGOUT' } })).toBeGreaterThan(0);
  });

  it('scopes workload drill-downs and audits edits to assigned plant fields', async () => {
    const engineer = await login('engineerA');
    const otherEngineer = await login('engineerB');
    const head = await login('headA');
    const otherHead = await login('headB');
    const manager = await login('manager');
    const id = accounts.engineerA.id;
    const endpoint = base + '/workload/engineers/' + id + '/projects';
    const legacy = await db.personnel.create({ data: { name: prefix + ' Access engineer', designation: 'Engineer', group: ['Section 1'] } });
    const activity = await db.otca.create({ data: { engineerId: legacy.id, plants: { create: { targetId: plantIds[1] } } } });
    const roster = await manager.get(base + '/workload/roster').query({ limit: 100 }).expect(200);
    expect(roster.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: legacy.id, source: 'access', activityCount: 1 })]));
    const legacyPath = base + '/workload/personnel/' + legacy.id + '/projects';
    const access = await manager.get(legacyPath).expect(200);
    expect(access.body.projects[0].otcaByPlants[0].owner.id).toBe(activity.id);
    await head.get(legacyPath).expect(404);
    await db.user.update({ where: { id }, data: { personnelId: legacy.id } });
    const tasks = await engineer.get(endpoint).expect(200);
    expect(tasks.body.projects.some((row: { id: string }) => row.id === plantIds[1])).toBe(false);
    expect(tasks.body.otherActivities.otca).toEqual(expect.arrayContaining([expect.objectContaining({ id: activity.id })]));
    const activityPath = base + '/otca/' + activity.id;
    await otherEngineer.patch(activityPath).set(mutation).send({ cotaStartDate: '2032-02-02' }).expect(404);
    await engineer.patch(activityPath).set(mutation).send({ cotaStartDate: '2032-02-03' }).expect(204);
    const attention = base + '/workload/attention';
    for (const client of [engineer, head, manager]) {
      const queue = await client.get(attention).expect(200);
      expect(queue.body.cota).toEqual(expect.arrayContaining([expect.objectContaining({ id: activity.id })]));
      expect(queue.body.pass).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: activity.id })]));
    }
    const outside = await otherHead.get(attention).expect(200);
    expect(outside.body.cota).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: activity.id })]));
    const otherSection = await manager.get(attention).query({ section: 'Section 2' }).expect(200);
    expect(otherSection.body.cota).not.toEqual(expect.arrayContaining([expect.objectContaining({ id: activity.id })]));
    await engineer.get(attention).query({ section: 'Section 1' }).expect(403);
    const activityList = await otherHead.get(base + '/plants/' + plantIds[1] + '/otca').expect(200);
    expect(activityList.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: activity.id, cotaStartDate: '2032-02-03T00:00:00.000Z' })]));
    const history = await otherHead.get(activityPath + '/events').expect(200);
    expect(history.body).toEqual(expect.arrayContaining([expect.objectContaining({
      kind: 'MILESTONE_UPDATED',
      changes: expect.arrayContaining([expect.objectContaining({ field: 'cotaStartDate', previous: null, current: '2032-02-03T00:00:00.000Z' })]),
    })]));
    await otherHead.get(endpoint).expect(404);
    await engineer.patch(activityPath).set(mutation).send({ cotaSubmissionDateForReview: '2032-02-04' }).expect(204);
    expect(await db.otca.findUniqueOrThrow({ where: { id: activity.id } })).toMatchObject({ cotaStatus: 'Under Review' });
    await otherEngineer.get(endpoint).expect(404);
    await otherEngineer.patch(base + '/plants/' + plantIds[0]).set(mutation).send({ name: 'Out of scope' }).expect(404);
    await head.patch(base + '/plants/' + plantIds[0]).set(mutation).send({ name: 'Not authorized' }).expect(403);
    const created = await engineer.post(base + '/plants').set(mutation).send({ name: prefix + ' workload', company: 'Before' }).expect(201);
    const location = await db.location.create({ data: { province: 'Fictional workload province' } });
    const path = base + '/plants/' + created.body.id;
    const updated = { company: null, plantStatus: 'On Hold', completionPercent: 37.5, doeTargetCod: '2032-02-01', interimCovered: true };
    await engineer.patch(path).set(mutation).send({ ...updated, locationIds: [location.id] }).expect(200);
    const detail = await manager.get(path).expect(200);
    expect(detail.body).toMatchObject({ ...updated, completionPercent: '37.5', doeTargetCod: '2032-02-01T00:00:00.000Z', locations: [{ targetId: location.id }] });
    for (const client of [otherEngineer, otherHead]) {
      const shared = await client.get(path).expect(200);
      expect(shared.body).toEqual(detail.body);
      const timeline = await client.get(base + '/dashboard/plant/' + created.body.id).expect(200);
      expect(timeline.body[0]).toMatchObject({ doeTargetCod: '2032-02-01', hasInterimCoverage: false });
    }
    for (const client of [engineer, head, manager]) {
      const workload = await client.get(endpoint).expect(200);
      expect(workload.body.projects).toEqual(expect.arrayContaining([expect.objectContaining({ id: created.body.id, plantStatus: 'On Hold' })]));
    }
    const audit = await db.audit.findFirst({ where: { targetId: created.body.id, event: 'PLANT_UPDATED' } });
    expect(audit?.actorId).toBe(id);
    expect(audit?.details).toMatchObject({ previous: { company: 'Before' }, changes: { company: null } });
  });

  it('allows only managers to add personnel to the workload roster', async () => {
    const manager = await login('manager');
    const head = await login('headA');
    const engineer = await login('engineerA');
    const path = base + '/workload/personnel';
    const name = prefix + ' new engineer';
    const input = { name, group: ['Section 1', 'Section 2'] };
    await head.post(path).set(mutation).send(input).expect(403);
    await engineer.post(path).set(mutation).send(input).expect(403);
    await manager.post(path).set(mutation).send({ ...input, group: [] }).expect(400);
    const created = await manager.post(path).set(mutation).send(input).expect(201);
    await manager.post(path).set(mutation).send({ ...input, name: name.toUpperCase() }).expect(409);
    expect(await db.personnel.findUnique({ where: { id: created.body.id } })).toMatchObject({
      name, designation: 'Engineer', group: input.group,
    });
    const roster = await manager.get(base + '/workload/roster').query({ limit: 100 }).expect(200);
    expect(roster.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: created.body.id, name })]));
    await manager.get(path + '/' + created.body.id + '/projects').expect(200);
    await head.get(path + '/' + created.body.id + '/projects').expect(404);
  });

  it('requires an in-scope approver and an approved letter before opening a Memo', async () => {
    const engineer = await login('engineerA');
    const head = await login('headA');
    const otherHead = await login('headB');
    const type = await db.memoType.create({ data: { memoType: 'Change in COD/SIS Validity' } });
    const letter = await engineer.post(base + '/memo-letters').set(mutation)
      .send({ title: 'Test letter', body: 'Test body' }).expect(201);
    const endpoint = base + '/memo-letters/' + letter.body.id;
    const memoPlant = await db.plant.create({ data: { name: prefix + ' memo COD' } });
    await db.assignment.create({ data: { plantId: memoPlant.id, engineerId: accounts.engineerA.id } });
    const memoRequest = { letterId: letter.body.id, plantIds: [memoPlant.id], typeIds: [type.id] };
    await engineer.post(base + '/memos').set(mutation).send(memoRequest).expect(409);
    await engineer.post(endpoint + '/submit').set(mutation).expect(200);
    await otherHead.post(base + '/work-queue/memos').set(mutation).send(memoRequest).expect(409);
    await engineer.post(endpoint + '/reviews').set(mutation).send({ decision: 'APPROVED' }).expect(403);
    await otherHead.post(endpoint + '/reviews').set(mutation).send({ decision: 'APPROVED' }).expect(404);
    await head.post(endpoint + '/reviews').set(mutation).send({ decision: 'APPROVED' }).expect(201);
    const memo = await otherHead.post(base + '/work-queue/memos').set(mutation).send(memoRequest).expect(201);
    await otherHead.patch(base + '/work-queue/memos/' + memo.body.id).set(mutation)
      .send({ dateStartedByEngineer: '2032-02-01', newTargetCodEtc: '2099-04-15' }).expect(200);
    expect(await db.memo.findUnique({ where: { id: memo.body.id } })).toMatchObject({ status: 'Ongoing Assessment' });
    const plantPath = base + '/plants/' + memoPlant.id;
    const pendingPlant = await head.get(plantPath).expect(200);
    expect(pendingPlant.body.effectiveCod).not.toBe('2099-04-15T00:00:00.000Z');
    await otherHead.patch(base + '/work-queue/memos/' + memo.body.id).set(mutation)
      .send({ dateForwardedToRra: '2032-02-12' }).expect(200);
    await otherHead.patch(base + '/work-queue/memos/' + memo.body.id).set(mutation)
      .send({ memoCopyLink: 'https://example.invalid/memo' }).expect(200);
    expect(await db.memo.findUnique({ where: { id: memo.body.id } })).toMatchObject({ status: 'Completed' });
    const completedPlant = await head.get(plantPath).expect(200);
    expect(completedPlant.body.effectiveCod).toBe('2099-04-15T00:00:00.000Z');
    const directory = await head.get(base + '/plants').query({ search: prefix, limit: 100 }).expect(200);
    expect(directory.body).toEqual(expect.arrayContaining([expect.objectContaining({
      id: memoPlant.id, effectiveCod: completedPlant.body.effectiveCod,
    })]));
    const bucket = await head.get(base + '/workload/engineers/' + accounts.engineerA.id + '/projects').expect(200);
    expect(bucket.body.projects.find((row: { id: string }) => row.id === memoPlant.id).memoByPlants).toEqual(
      expect.arrayContaining([expect.objectContaining({ owner: expect.objectContaining({ id: memo.body.id }) })])
    );
    await engineer.post(base + '/memos').set(mutation).send(memoRequest).expect(409);
    const folder = base + '/memos/' + memo.body.id + '/documents';
    await engineer.get(folder).expect(404);
    await engineer.post(folder).set(mutation).expect(404);
    expect(await db.audit.count({ where: { targetId: letter.body.id, event: 'MEMO_LETTER_REVIEWED' } })).toBe(1);
  });

  it('shares activity editing and preserves the Access relationships between stages', async () => {
    const engineer = await login('engineerA');
    const head = await login('headA');
    const queue = base + '/work-queue';
    await request(app).get(queue + '/pass').expect(401);
    const substation = await db.substation.create({ data: { substationName: prefix + ' test substation', grid: 'Luzon', substationStatus: 'Existing' } });
    const pass = await engineer.post(queue + '/pass').set(mutation).send({
      number: 321, applicationDate: '2032-01-01', activePassDeadline: '2032-01-07',
      plantIds: [plantIds[1]], connectionConfiguration: 'Single Circuit', substationId: substation.id,
    }).expect(201);
    const substations = await head.get(base + '/substations').query({ grid: 'Luzon', search: prefix }).expect(200);
    expect(substations.body).toEqual([expect.objectContaining({ id: substation.id, _count: { otcaBySubstation: 1 } })]);
    const connections = await head.get(base + '/substations/' + substation.id + '/otca').expect(200);
    expect(connections.body).toEqual([expect.objectContaining({ id: pass.body.id, plants: [{ target: expect.objectContaining({ id: plantIds[1] }) }] })]);
    const open = await head.get(queue + '/lookups/pendingCota').query({ limit: 100 }).expect(200);
    expect(open.body).toEqual(expect.arrayContaining([expect.objectContaining({ id: pass.body.id })]));
    const cota = await head.post(queue + '/cota').set(mutation).send({ otcaId: pass.body.id, cotaStartDate: '2032-01-05' }).expect(201);
    expect(cota.body.id).toBe(pass.body.id);
    await engineer.patch(queue + '/cota/' + pass.body.id).set(mutation).send({ cotaCounterStatus: '12' }).expect(400);
    await engineer.post(queue + '/cota').set(mutation).send({ otcaId: pass.body.id }).expect(409);
    await engineer.patch(queue + '/cota/' + pass.body.id).set(mutation)
      .send({ cotaSubmissionDateForReview: '2032-01-06', proceedToSisStage: 'Yes' }).expect(200);
    const handoff = await db.otca.findUniqueOrThrow({ where: { id: pass.body.id }, include: { study: { include: { plants: true } } } });
    expect(handoff.cotaStatus).toBe('Under Review');
    expect(handoff.study).toMatchObject({ status: 'Queued SIS', plants: [expect.objectContaining({ targetId: plantIds[1] })] });
    await engineer.patch(queue + '/cota/' + pass.body.id).set(mutation)
      .send({ proceedToSisStage: 'Yes' }).expect(200);
    expect(await db.otca.findUnique({ where: { id: pass.body.id } })).toMatchObject({ studyId: handoff.studyId });
    const study = await engineer.post(queue + '/sis-fs').set(mutation).send({
      sisCode: prefix, plantIds: [plantIds[1]], actualStartDateOfSisEngineer: '2032-02-01', sisCreatorType: 'NGCP',
    }).expect(201);
    expect(await db.study.findUnique({ where: { id: study.body.id } })).toMatchObject({ status: 'Ongoing SIS' });
    const project = await engineer.post(queue + '/tdp').set(mutation).send({
      name: prefix, gridArea: 'Luzon', ercStatus: 'Awaiting Approval', etc: '2033-01-01',
    }).expect(201);
    const component = await head.post(queue + '/component').set(mutation).send({
      name: 'Fictional component', projectId: project.body.id, etc: '2033-02-01', constructionCompletion: 10,
    }).expect(201);
    await engineer.post(queue + '/connection').set(mutation).send({
      studyId: study.body.id, componentId: component.body.id, detailsOfGridConnectionRequirements: 'Fictional requirements',
    }).expect(201);
    const readiness = await head.get(base + '/dashboard/plant/' + plantIds[1]).expect(200);
    expect(readiness.body).toEqual(expect.arrayContaining([expect.objectContaining({ componentId: component.body.id, tpdcEtc: '2033-02-01' })]));
    await engineer.patch(queue + '/pass/' + pass.body.id).set(mutation).send({ plantIds: [] }).expect(200);
    const updated = await db.otca.findUniqueOrThrow({ where: { id: pass.body.id }, include: { plants: true } });
    expect(updated.plants).toEqual([]);
    expect(updated.cotaStatus).toBe('Under Review');
    const history = await head.get(base + '/otca/' + pass.body.id + '/events').expect(200);
    expect(history.body).toEqual(expect.arrayContaining([expect.objectContaining({
      kind: 'ASSIGNMENT_UPDATED',
      changes: expect.arrayContaining([expect.objectContaining({ field: 'plantIds', previous: [expect.objectContaining({ id: plantIds[1] })], current: [] })]),
    })]));
  });

  it('recalculates COTA and SIS on link edits and derives plant SIS exemptions', async () => {
    const client = await login('engineerA');
    const plant = await db.plant.create({ data: { name: prefix + ' exemption' } });
    const otca = await db.otca.create({ data: {
      cotaStartDate: new Date('2032-01-01'), plants: { create: { targetId: plant.id } },
    } });
    const cota = base + '/work-queue/cota/' + otca.id;
    await client.patch(cota).set(mutation)
      .send({ cotaDashUploadingDate: '2032-01-03' }).expect(400);
    await client.patch(cota).set(mutation)
      .send({ proceedToSisStage: 'No', cotaDashUploadingDate: '2032-01-03', cotaDashLink: 'https://example.invalid/dash' }).expect(200);
    expect(await db.otca.findUniqueOrThrow({ where: { id: otca.id } })).toMatchObject({ cotaStatus: 'Pending Approval' });
    await client.patch(cota).set(mutation).send({ cotaReleasedDateToRra: '2032-01-04' }).expect(400);
    await client.patch(cota).set(mutation)
      .send({ cotaReleasedDateToRra: '2032-01-04', cotaDocumentLink: 'https://example.invalid/cota' }).expect(200);
    expect(await db.otca.findUniqueOrThrow({ where: { id: otca.id } })).toMatchObject({ cotaStatus: 'Completed', studyId: null });
    const profile = await client.get(base + '/plants/' + plant.id).expect(200);
    expect(profile.body.sisExempted).toBe(true);
    const filtered = await client.get(base + '/plants').query({ sisStatus: 'exempted', search: plant.name }).expect(200);
    expect(filtered.body).toEqual([expect.objectContaining({ id: plant.id })]);
    await client.patch(cota).set(mutation).send({ cotaDocumentLink: null }).expect(400);
    await client.patch(cota).set(mutation)
      .send({ cotaReleasedDateToRra: null, cotaDocumentLink: null }).expect(200);
    expect(await db.otca.findUniqueOrThrow({ where: { id: otca.id } }))
      .toMatchObject({ cotaStatus: 'Pending Approval', cotaReleasedDateToRra: null, cotaDocumentLink: null });

    const defaultCategory = await db.connectionCategory.create({ data: { categories: 'No assessment yet' } });
    const noGrid = await db.connectionCategory.create({ data: { categories: 'No grid project required' } });
    const study = await client.post(base + '/work-queue/sis-fs').set(mutation).send({
      sisCode: prefix + '-automation', actualStartDateOfSisEngineer: '2032-02-01',
    }).expect(201);
    expect(await db.study.findUniqueOrThrow({ where: { id: study.body.id } })).toMatchObject({ categoryId: defaultCategory.id });
    await client.patch(base + '/work-queue/sis-fs/' + study.body.id).set(mutation)
      .send({ categoryId: noGrid.id, sisReleasedDateToRra: '2032-02-12' }).expect(200);
    await client.patch(base + '/work-queue/sis-fs/' + study.body.id).set(mutation)
      .send({ sisDocumentLink: 'https://example.invalid/sis' }).expect(200);
    expect(await db.study.findUniqueOrThrow({ where: { id: study.body.id } })).toMatchObject({ status: 'Completed' });
  });

  it('returns component-level rows through the authoritative junction path', async () => {
    const engineer = await login('engineerA');
    const interim = await db.memoType.create({ data: { memoType: 'Request for Interim Connection' } });
    const requestMemo = await db.memo.create({ data: {
      legacyId: 9001,
      status: 'Under Review',
      title: 'Interim memo',
      detailsOfApprovedInterimConnection: 'Temporary connection',
      estimatedTargetCompletionOfInterimConnection: new Date('2030-01-01'),
      memoCopyLink: 'Memo#https://example.invalid/interim.pdf#',
      plants: { create: { targetId: plantIds[0] } },
      types: { create: { targetId: interim.id } },
    } });
    const endpoint = base + '/dashboard/plant/' + plantIds[0];
    const pending = await engineer.get(endpoint).expect(200);
    expect(pending.body[0]).toMatchObject({ hasInterimCoverage: false });
    await db.memo.update({ where: { id: requestMemo.id }, data: { status: 'Completed' } });
    const study = await db.study.create({ data: { plants: { create: { targetId: plantIds[0] } } } });
    for (const [date, status] of [['2030-02-28', 'ALIGNED'], ['2030-12-01', 'MISMATCHED']]) {
      const component = await db.tdpComponent.create({ data: { name: status, etc: new Date(date) } });
      await db.connectionRequirement.create({ data: { studyId: study.id, componentId: component.id } });
    }
    const timeline = await engineer.get(endpoint).expect(200);
    expect(timeline.body).toHaveLength(2);
    expect(timeline.body[0].interimProjects).toEqual([{
      memoId: requestMemo.id, title: 'Interim memo', details: 'Temporary connection',
      etc: '2030-01-01', documentUrl: 'https://example.invalid/interim.pdf',
    }]);
    expect(timeline.body).toEqual(expect.arrayContaining([
      expect.objectContaining({ scheduleStatus: 'ALIGNED', monthGap: 0, hasInterimCoverage: true }),
      expect.objectContaining({ scheduleStatus: 'MISMATCHED', monthGap: 10, hasInterimCoverage: true }),
    ]));
    await engineer.get(base + '/dashboard/team-summary').expect(200).expect(res => {
      expect(res.body).toHaveLength(1);
      expect(res.body[0].activeEngineers).toBe(1);
    });
  });

  it('saves typed location, plant type, and GEA status and reuses existing values', async () => {
    const client = await login('engineerA');
    const province = prefix + ' province';
    await db.location.create({ data: { province, mainIsland: 'Luzon' } });
    const create = async (name: string, municipality: string, plantTypeName: string, geaStatusName: string) => {
      const response = await client.post(base + '/plants').set(mutation)
        .send({ name, location: { municipality, province }, plantTypeName, geaStatusName }).expect(201);
      return (await client.get(base + '/plants/' + response.body.id).expect(200)).body;
    };
    const first = await create(prefix + ' location A', 'Example City', 'Example Plant Type', 'Example GEA Status');
    const second = await create(prefix + ' location B', 'example city', 'example plant type', 'example gea status');
    expect(first.locations[0].target).toMatchObject({ municipality: 'Example City', province, mainIsland: 'Luzon' });
    expect(second.locations[0].targetId).toBe(first.locations[0].targetId);
    expect(first.type.plantType).toBe('Example Plant Type');
    expect(first.gea.geaStatus).toBe('Example GEA Status');
    expect(second.type.id).toBe(first.type.id);
    expect(second.gea.id).toBe(first.gea.id);
  });

  it('redeems password resets once and revokes existing sessions', async () => {
    const agent = await login('engineerB');
    const raw = token();
    await db.passwordReset.create({ data: {
      digest: digest(raw), userId: accounts.engineerB.id, expiresAt: new Date(Date.now() + 60_000),
    } });
    const body = { token: raw, password: randomUUID() };
    await request(app).post(base + '/auth/reset-password').set(mutation).send(body).expect(204);
    await request(app).post(base + '/auth/reset-password').set(mutation).send(body).expect(400);
    await agent.get(base + '/auth/me').expect(401);
  });

  it('rejects invalid credentials and throttles login', async () => {
    const client = request(createApp({ loginLimit: 2 }));
    const body = { email: accounts.engineerA.email, password: 'wrong-password' };
    for (let attempt = 0; attempt < 2; attempt++) await client.post(base + '/auth/login').set(mutation).send(body).expect(401);
    await client.post(base + '/auth/login').set(mutation).send(body).expect(429);
  });
});

