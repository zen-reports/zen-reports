import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import libCoverage from 'istanbul-lib-coverage';
import libReport from 'istanbul-lib-report';
import reports from 'istanbul-reports';

const uiRoot = resolve(import.meta.dirname, '..');
const unitJsonPath = resolve(uiRoot, 'coverage/coverage-final.json');
const e2eJsonPath = resolve(uiRoot, 'coverage-e2e/coverage-final.json');
const outDir = resolve(uiRoot, 'coverage-combined');

const map = libCoverage.createCoverageMap({});

for (const filePath of [unitJsonPath, e2eJsonPath]) {
  if (!existsSync(filePath)) {
    console.warn(`Skipping missing coverage file: ${filePath}`);
    continue;
  }
  const raw = JSON.parse(readFileSync(filePath, 'utf8'));
  map.merge(raw);
}

// eslint-disable-next-line @eslint-react/naming-convention-context-name
const istanbulCtx = libReport.createContext({
  dir: outDir,
  defaultSummarizer: 'nested',
  coverageMap: map,
});

for (const reporterName of ['text', 'html', 'json']) {
  reports.create(reporterName).execute(istanbulCtx);
}

console.log(`\nCombined UI coverage report written to: ${outDir}`);
