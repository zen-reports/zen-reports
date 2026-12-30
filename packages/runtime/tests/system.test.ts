import { expect, test, vi } from 'vitest';
import {
  getOsName,
  getPlaywrightVersion,
  getReportOutputDir,
  getVitestVersion,
  getZenReporterVersion,
} from '../src/system';

test.describe('System Diagnostics & Shared Utilities Tests', () => {
  test.afterEach(() => {
    vi.unstubAllEnvs();
  });

  test('getOsName returns a non-empty string', () => {
    const osName = getOsName();
    expect(typeof osName).toBe('string');
    expect(osName.length).toBeGreaterThan(0);
  });

  test('getPlaywrightVersion detects installed @playwright/test package', () => {
    const version = getPlaywrightVersion();
    expect(typeof version).toBe('string');
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });

  test('getPlaywrightVersion returns undefined for non-existent path', () => {
    const version = getPlaywrightVersion('/non/existent/path');
    expect(version).toBeUndefined();
  });

  test('getVitestVersion detects installed vitest package', () => {
    const version = getVitestVersion();
    expect(typeof version).toBe('string');
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });

  test('getVitestVersion returns undefined when vitest is not installed', () => {
    const version = getVitestVersion('/non/existent/path');
    expect(version).toBeUndefined();
  });

  test('getZenReporterVersion returns valid semver version from package.json', () => {
    const version = getZenReporterVersion();
    expect(typeof version).toBe('string');
    expect(version).toMatch(/^\d+\.\d+\.\d+/);
  });

  test('getReportOutputDir defaults to zen-report when ZEN_REPORT_OUTPUT is unset', () => {
    vi.stubEnv('ZEN_REPORT_OUTPUT', '');
    expect(getReportOutputDir()).toBe('zen-report');
  });

  test('getReportOutputDir reads a custom ZEN_REPORT_OUTPUT value', () => {
    vi.stubEnv('ZEN_REPORT_OUTPUT', 'custom-out');
    expect(getReportOutputDir()).toBe('custom-out');
  });
});
