/**
 * Stands in for a script that a later task builds, and says so.
 * Exits 1, so nobody mistakes it for a result.
 */
const PENDING: Record<string, string> = { 'bench:heldout': 'T3.1', 'bench:blind': 'T3.2', smoke: 'T3.4' };

const name = process.argv[2] ?? '';
const task = PENDING[name];
if (!task) {
  console.error(`Unknown placeholder "${name}".`);
  process.exit(2);
}
console.log(`PLACEHOLDER ${name}: nothing was checked. Task ${task} in docs/PLAN.md builds this.`);
process.exit(1);
