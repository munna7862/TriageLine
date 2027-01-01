import { writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import type { FullConfig, Reporter, TestCase, TestResult } from '@playwright/test/reporter';

/** Saves every raw error. Only local folders are replaced, because they differ on every machine. */
export default class SampleReporter implements Reporter {
  private version = '';
  private samples: unknown[] = [];

  onBegin(config: FullConfig): void { this.version = config.version; }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.samples.push({
      name: test.title,
      status: result.status,
      errors: result.errors.map((error) => ({
        ...(error.message !== undefined ? { message: error.message } : {}),
        ...(error.value !== undefined ? { value: error.value } : {}),
        location: error.location ? { file: basename(error.location.file), line: error.location.line } : null,
      })),
    });
  }

  onEnd(): void {
    const text = JSON.stringify({ playwright: this.version, samples: this.samples }, null, 1);
    const escaped = (path: string) => JSON.stringify(path).slice(1, -1);
    writeFileSync('samples.json', text
      .replaceAll(escaped(process.cwd()), '/repo')
      .replace(/(Executable doesn't exist at )[^\\]*?(webkit-)/g, '$1/browsers/$2') + '\n');
  }

  printsToStdio(): boolean { return false; }
}
