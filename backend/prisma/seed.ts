import { db, transaction } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { password } from '../src/http.js';

if (process.env.NODE_ENV !== 'development') throw new Error('Set NODE_ENV=development to use the demo seed');
const passwordHash = await hashPassword(password.parse(process.env.DEMO_PASSWORD));
try {
  await transaction(async tx => {
    const managerEmail = 'demo.manager@example.invalid';
    if (await tx.user.findUnique({ where: { email: managerEmail } })) throw new Error('Demo accounts already exist');
    const accounts = [
      ['manager', 'MANAGER'], ['head-a', 'SENIOR_HEAD'], ['head-b', 'SENIOR_HEAD'],
      ['engineer-a', 'ENGINEER'], ['engineer-b', 'ENGINEER'], ['engineer-c', 'ENGINEER'],
    ] as const;
    const [manager, headA, headB, engineerA, engineerB, engineerC] = await Promise.all(accounts.map(([name, role]) =>
      tx.user.create({ data: { email: `demo.${name}@example.invalid`, name: `Fictional demo ${name}`, role, passwordHash } }),
    ));
    await tx.teamMembership.createMany({ data: [
      { headId: headA.id, engineerId: engineerA.id }, { headId: headA.id, engineerId: engineerB.id },
      { headId: headB.id, engineerId: engineerC.id },
    ] });
    await tx.memoType.create({ data: { memoType: 'Fictional demo Memo type' } });
    const project = await tx.tdpProject.create({ data: { name: 'Fictional demo transmission project' } });
    const [early, late] = await Promise.all([
      tx.tdpComponent.create({ data: { name: 'Fictional demo early component', projectId: project.id, etc: new Date('2030-02-01') } }),
      tx.tdpComponent.create({ data: { name: 'Fictional demo late component', projectId: project.id, etc: new Date('2030-12-01') } }),
    ]);
    for (const [index, engineer] of [engineerA, engineerB, engineerC].entries()) {
      const plant = await tx.plant.create({ data: {
        name: `Fictional demo plant ${index + 1}`,
        doeTargetCod: index === 2 ? null : new Date('2030-02-01'),
        interimCovered: index === 0,
      } });
      await tx.assignment.create({ data: { plantId: plant.id, engineerId: engineer.id } });
      const study = await tx.study.create({ data: { plants: { create: { targetId: plant.id } } } });
      await tx.connectionRequirement.createMany({ data: (index === 0 ? [early, late] : [early]).map(component =>
        ({ studyId: study.id, componentId: component.id })) });
    }
    await tx.audit.create({ data: { actorId: manager.id, event: 'DEMO_SEEDED' } });
  });
  console.info('Fictional demo records created');
} finally {
  await db.$disconnect();
}

