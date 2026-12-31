import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export interface Sample {
  name: string;
  status: string;
  errors: { message?: string; value?: string; location: { file: string; line: number } | null }[];
}

const DIR = fileURLToPath(new URL('.', import.meta.url));

/** The captured samples of every version. */
export const VERSIONS: { version: string; samples: Sample[] }[] = readdirSync(DIR)
  .filter((name) => /^\d+\.\d+\.\d+/.test(name))
  .map((version) => ({ version, samples: JSON.parse(readFileSync(join(DIR, version, 'samples.json'), 'utf8')).samples }));

export const SAMPLE_MASK = { root: '/repo', home: '/browsers', patterns: [] };
