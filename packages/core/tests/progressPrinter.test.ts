import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  charDisplayWidth,
  displayWidth,
  ProgressPrinter,
  truncateToDisplayWidth,
} from '../src/progressPrinter';

vi.mock('readline', () => ({
  clearLine: vi.fn(),
  cursorTo: vi.fn(),
}));

describe('progressPrinter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('display width helpers', () => {
    it('computes charDisplayWidth for ASCII, wide emoji, and zero-width combining marks', () => {
      expect(charDisplayWidth('a'.codePointAt(0)!)).toBe(1);
      expect(charDisplayWidth('✅'.codePointAt(0)!)).toBe(2);
      expect(charDisplayWidth(0xfe0f)).toBe(0);
      expect(charDisplayWidth(0x0301)).toBe(0);
    });

    it('computes displayWidth and truncates to display width', () => {
      expect(displayWidth('abc')).toBe(3);
      expect(displayWidth('✅ a')).toBe(4);
      expect(truncateToDisplayWidth('short', 20)).toBe('short');
      expect(truncateToDisplayWidth('abcdefghijklmnop', 13)).toBe('abcdefghij...');
    });
  });

  describe('ProgressPrinter', () => {
    it('renders dot progress symbols and wraps/completes lines', () => {
      const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const printer = new ProgressPrinter();
      printer.init(6, 'dot');

      printer.onWorkerStart('t1');
      printer.onTestComplete('t1', 'passed');
      printer.onTestComplete('t2', 'failed');
      printer.onTestComplete('t3', 'timedOut');
      printer.onTestComplete('t4', 'interrupted');
      printer.onTestComplete('t5', 'skipped');
      printer.onTestComplete('t6', 'flaky');

      const output = writeSpy.mock.calls.map((c) => String(c[0])).join('');
      expect(output).toContain('.FTIs±');
      expect(output).toContain('[ 6/6 ]');
    });

    it('wraps dot progress at 80 characters when totalTests is 0', () => {
      const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const printer = new ProgressPrinter();
      printer.init(0, 'dot');

      for (let i = 0; i < 80; i++) {
        printer.onTestComplete(`t-${i}`, 'passed');
      }

      const output = writeSpy.mock.calls.map((c) => String(c[0])).join('');
      expect(output).toContain('[ 80 ]\n');
    });

    it('updates counters on retried test status change', () => {
      const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const printer = new ProgressPrinter();
      printer.init(1, 'dot');

      printer.onTestComplete('t1', 'failed');
      printer.onTestComplete('t1', 'flaky');

      const output = writeSpy.mock.calls.map((c) => String(c[0])).join('');
      expect(output).toContain('F');
      expect(output).toContain('±');
      expect(output).toContain('[ 1/1 ]');
    });

    it('renders and clears line progress when stdout is a TTY', () => {
      const origIsTTY = process.stdout.isTTY;
      const origCols = process.stdout.columns;
      Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
      Object.defineProperty(process.stdout, 'columns', { value: 120, configurable: true });

      const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);

      try {
        const printer = new ProgressPrinter();
        printer.init(2, 'line');
        printer.onWorkerStart('t1');
        printer.onTestComplete('t1', 'passed', 'auth.spec.ts');
        printer.clearLineProgress();

        const line = String(writeSpy.mock.calls[writeSpy.mock.calls.length - 1][0]);
        expect(line).toContain('[ 1/2 ] 50%');
        expect(line).toContain('Last: auth.spec.ts');
      } finally {
        Object.defineProperty(process.stdout, 'isTTY', { value: origIsTTY, configurable: true });
        Object.defineProperty(process.stdout, 'columns', { value: origCols, configurable: true });
      }
    });

    it('does nothing in none mode', () => {
      const writeSpy = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
      const printer = new ProgressPrinter();
      printer.init(1, 'none');
      printer.onWorkerStart('t1');
      printer.onTestComplete('t1', 'passed');
      printer.clearLineProgress();
      expect(writeSpy).not.toHaveBeenCalled();
    });
  });
});
