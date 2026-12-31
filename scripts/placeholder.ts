/**
 * Stands in for a script that a later task builds, and says so.
 * The ones inside `npm run verify` exit 0. The others exit 1, so nobody mistakes them for a result.
 */
const PENDING: Record<string, { task: string; inVerify: boolean }> = {
  demo: { task: 'T1.5', inVerify: true },
  'bench:tune': { task: 'T1.5', inVerify: true },
  'bench:heldout': { task: 'T3.1', inVerify: false },
  'bench:blind': { task: 'T3.2', inVerify: false },
  smoke: { task: 'T3.4', inVerify: false },
};

const name = process.argv[2] ?? '';
const pending = PENDING[name];
if (!pending) {
  console.error(`Unknown placeholder "${name}".`);
  process.exit(2);
}
console.log(`PLACEHOLDER ${name}: nothing was checked. Task ${pending.task} in docs/PLAN.md builds this.`);
process.exit(pending.inVerify ? 0 : 1);
