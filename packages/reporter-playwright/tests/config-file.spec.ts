import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { resolveConfig } from '../src/lib/reporter';

test.describe('zen.config.ts Discovery & Loading', () => {
  test('auto-discovers zen.config.ts next to the Playwright config', ({}, testInfo) => {
    const configDir = testInfo.outputPath('zen-config-dir');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `export default {
  projectName: 'File Configured Project',
  theme: 'Lotus',
  singleSummaryFile: true,
};\n`
    );

    try {
      const config = resolveConfig(undefined, process.cwd(), configDir);
      expect(config.projectName).toBe('File Configured Project');
      expect(config.theme).toBe('Lotus');
      expect(config.singleSummaryFile).toBe(true);
      // Options absent from the file keep built-in defaults
      expect(config.outputDir).toBe('zen-report');
      expect(config.darkMode).toBe('system');
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });

  test('inline options override zen.config.ts values field by field', ({}, testInfo) => {
    const configDir = testInfo.outputPath('zen-config-override-dir');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `export default { projectName: 'From File', theme: 'Lotus' };\n`
    );

    try {
      const config = resolveConfig({ theme: 'Oasis' }, process.cwd(), configDir);
      expect(config.projectName).toBe('From File'); // from the file
      expect(config.theme).toBe('Oasis'); // inline wins
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });

  test('throws a clear error when zen.config.ts is malformed', ({}, testInfo) => {
    const configDir = testInfo.outputPath('zen-config-malformed-dir');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'zen.config.ts'), 'export default {');

    try {
      expect(() => resolveConfig(undefined, process.cwd(), configDir)).toThrow(/zen\.config\.ts/);
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });

  test('throws when zen.config.ts is not a plain object', ({}, testInfo) => {
    const configDir = testInfo.outputPath('zen-config-array-dir');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, 'zen.config.ts'), 'export default [1, 2, 3];\n');

    try {
      expect(() => resolveConfig(undefined, process.cwd(), configDir)).toThrow(/plain object/);
    } finally {
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });
});
