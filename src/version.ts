import { readFileSync } from 'node:fs';

/** The package version, stored in every file that Triageline writes. */
export const VERSION: string = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
