import { stripVTControlCharacters } from 'node:util';

/** Playwright colours its error messages, so this runs before any other text rule (7.2, step 1). */
export function stripAnsi(text: string): string {
  return stripVTControlCharacters(text);
}
