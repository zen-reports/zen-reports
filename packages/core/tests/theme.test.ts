import { describe, expect, it } from 'vitest';
import {
  buildProjectColorMap,
  DISTINCT_PROJECT_COLORS,
  HEALTH_CATEGORY_CONFIG,
  normalizeTheme,
  parseDarkMode,
  toThemeMode,
} from '../src/theme';

describe('theme', () => {
  describe('HEALTH_CATEGORY_CONFIG', () => {
    it('evaluates active thresholds correctly for excellent, warning, and critical', () => {
      expect(HEALTH_CATEGORY_CONFIG.excellent.active(90)).toBe(true);
      expect(HEALTH_CATEGORY_CONFIG.excellent.active(89.9)).toBe(false);

      expect(HEALTH_CATEGORY_CONFIG.warning.active(89.9)).toBe(true);
      expect(HEALTH_CATEGORY_CONFIG.warning.active(60)).toBe(true);
      expect(HEALTH_CATEGORY_CONFIG.warning.active(59.9)).toBe(false);

      expect(HEALTH_CATEGORY_CONFIG.critical.active(59.9)).toBe(true);
      expect(HEALTH_CATEGORY_CONFIG.critical.active(60)).toBe(false);
    });
  });

  describe('buildProjectColorMap', () => {
    it('assigns distinct colors in first-appearance order and deduplicates', () => {
      const map = buildProjectColorMap(['chromium', 'firefox', 'chromium', 'webkit']);
      expect(map).toEqual({
        chromium: DISTINCT_PROJECT_COLORS[0],
        firefox: DISTINCT_PROJECT_COLORS[1],
        webkit: DISTINCT_PROJECT_COLORS[2],
      });
    });

    it('wraps around palette when more projects than palette size exist', () => {
      const projects = Array.from({ length: 12 }, (_, i) => `proj-${i}`);
      const map = buildProjectColorMap(projects);
      expect(map['proj-10']).toBe(DISTINCT_PROJECT_COLORS[0]);
      expect(map['proj-11']).toBe(DISTINCT_PROJECT_COLORS[1]);
    });
  });

  describe('parseDarkMode', () => {
    it('normalizes booleans, canonical strings, and unknown values', () => {
      expect(parseDarkMode(true)).toBe('dark');
      expect(parseDarkMode('dark')).toBe('dark');
      expect(parseDarkMode(false)).toBe('light');
      expect(parseDarkMode('light')).toBe('light');
      expect(parseDarkMode('system')).toBe('system');
      expect(parseDarkMode(undefined)).toBe('system');
      expect(parseDarkMode('invalid')).toBe('system');
    });
  });

  describe('normalizeTheme and toThemeMode', () => {
    it('normalizes canonical theme names case-insensitively', () => {
      expect(normalizeTheme('bamboo')).toBe('Bamboo');
      expect(normalizeTheme('LOTUS')).toBe('Lotus');
      expect(normalizeTheme('Oasis')).toBe('Oasis');
      expect(normalizeTheme('')).toBeNull();
      expect(normalizeTheme(null)).toBeNull();
      expect(normalizeTheme('unknown')).toBeNull();
    });

    it('converts to lowercase ThemeMode or null', () => {
      expect(toThemeMode('Bamboo')).toBe('bamboo');
      expect(toThemeMode('LOTUS')).toBe('lotus');
      expect(toThemeMode('oasis')).toBe('oasis');
      expect(toThemeMode('invalid')).toBeNull();
    });
  });
});
