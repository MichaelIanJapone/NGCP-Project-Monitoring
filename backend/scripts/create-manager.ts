import { db, transaction, audit } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import { email, password, title } from '../src/http.js';

const address = email.parse(process.env.BOOTSTRAP_MANAGER_EMAIL);
const name = title.parse(process.env.BOOTSTRAP_MANAGER_NAME);
const passwordHash = await hashPassword(password.parse(process.env.BOOTSTRAP_MANAGER_PASSWORD));
try {
  await transaction(async tx => {
    if (await tx.user.count({ where: { role: 'MANAGER' } })) throw new Error('A Manager already exists');
    const manager = await tx.user.create({ data: { email: address, name, passwordHash, role: 'MANAGER' } });
    await audit(tx, 'MANAGER_BOOTSTRAPPED', manager.id);
  });
  console.info('Manager account created');
} finally {
  await db.$disconnect();
}

