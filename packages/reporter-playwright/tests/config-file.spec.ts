import { expect, test } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { resolveConfig } from '../src/lib/reporter';

/**
 * Restores an environment variable to its previous value after a test.
 *
 * @param name - Environment variable name.
 * @param previous - Previous value, or `undefined` if it was unset.
 * @returns {void}
 */
function restoreEnvVar(name: string, previous: string | undefined): void {
  if (previous === undefined) {
    delete process.env[name];
  } else {
    process.env[name] = previous;
  }
}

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

  test('loads an explicit config file via ZEN_CONFIG_FILE and skips discovery', ({}, testInfo) => {
    const configDir = testInfo.outputPath('zen-config-explicit-dir');
    const customDir = path.join(configDir, 'custom');
    fs.mkdirSync(customDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `export default { projectName: 'Discovered Project' };\n`
    );
    const explicitPath = path.join(customDir, 'zen.prod.ts');
    fs.writeFileSync(
      explicitPath,
      `export default { projectName: 'Explicit Project', theme: 'Oasis' };\n`
    );

    const prev = process.env.ZEN_CONFIG_FILE;
    process.env.ZEN_CONFIG_FILE = explicitPath;
    try {
      const resolved = resolveConfig(undefined, configDir, configDir);
      expect(resolved.projectName).toBe('Explicit Project');
      expect(resolved.theme).toBe('Oasis');
    } finally {
      restoreEnvVar('ZEN_CONFIG_FILE', prev);
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });

  test('supports multiple presets in a single zen.config.ts selected via env var', ({}, testInfo) => {
    const configDir = testInfo.outputPath('zen-config-presets-dir');
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(
      path.join(configDir, 'zen.config.ts'),
      `const base = { projectName: 'Base Project', theme: 'Bamboo' };
const presets = {
  default: base,
  minimal: { ...base, minimalReport: true, theme: 'Oasis' },
};
const mode = process.env.ZEN_MODE ?? 'default';
export default presets[mode];\n`
    );

    const prev = process.env.ZEN_MODE;
    process.env.ZEN_MODE = 'minimal';
    try {
      const resolved = resolveConfig(undefined, process.cwd(), configDir);
      expect(resolved.projectName).toBe('Base Project');
      expect(resolved.theme).toBe('Oasis');
      expect(resolved.minimalReport).toBe(true);
    } finally {
      restoreEnvVar('ZEN_MODE', prev);
      fs.rmSync(configDir, { recursive: true, force: true });
    }
  });
});
