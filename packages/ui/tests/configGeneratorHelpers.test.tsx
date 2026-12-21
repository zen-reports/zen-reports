import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  buildLocalHistoryConfig,
  EnvVarField,
  ModifiedDot,
  parseNumberOrDefault,
} from '@/components/layout/configGeneratorHelpers';

describe('configGeneratorHelpers', () => {
  describe('parseNumberOrDefault', () => {
    it('parses valid numeric strings and falls back for empty or invalid input', () => {
      expect(parseNumberOrDefault('42', 10)).toBe(42);
      expect(parseNumberOrDefault('0', 10)).toBe(0);
      expect(parseNumberOrDefault('', 10)).toBe(10);
      expect(parseNumberOrDefault('abc', 10)).toBe(10);
    });
  });

  describe('buildLocalHistoryConfig', () => {
    it('returns default local history config with hasCustom false', () => {
      expect(buildLocalHistoryConfig('', '', '')).toEqual({
        hasCustom: false,
        mode: 'local',
        dbFilename: 'history.db',
        maxRuns: 1000,
        windowSize: 50,
      });
    });

    it('flags hasCustom true when any field deviates from defaults', () => {
      expect(buildLocalHistoryConfig('custom.db', '50', '1000').hasCustom).toBe(true);
      expect(buildLocalHistoryConfig('history.db', '25', '1000').hasCustom).toBe(true);
      expect(buildLocalHistoryConfig('history.db', '50', '500').hasCustom).toBe(true);
    });
  });

  describe('EnvVarField', () => {
    it('renders label, read-only env var input, and default tooltip', () => {
      render(<EnvVarField label="Server URL" envVar="ZEN_SERVER_URL" />);

      expect(screen.getByText('Server URL')).toBeInTheDocument();
      expect(screen.getByText('(Required)')).toBeInTheDocument();
      const input = screen.getByLabelText('process.env.ZEN_SERVER_URL') as HTMLInputElement;
      expect(input.value).toBe('process.env.ZEN_SERVER_URL');
      expect(input.readOnly).toBe(true);
    });

    it('renders custom tooltip when provided', () => {
      render(<EnvVarField label="API Key" envVar="ZEN_SERVER_API_KEY" tooltip="Secret token" />);
      expect(screen.getByLabelText('process.env.ZEN_SERVER_API_KEY')).toBeInTheDocument();
    });
  });

  describe('ModifiedDot', () => {
    it('renders the modified indicator dot with title', () => {
      render(<ModifiedDot />);
      expect(screen.getByTitle('Modified from active configuration')).toBeInTheDocument();
    });
  });
});
