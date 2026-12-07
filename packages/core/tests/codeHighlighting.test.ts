import { afterEach, describe, expect, it } from 'vitest';
import {
  convertPlaywrightSteps,
  detectLanguage,
  getStepCodeSnippet,
  highlightCodeLine,
  highlightCodeSnippet,
  highlightExpectedReceived,
  highlightJsTokens,
  highlightJsonLine,
  highlightMarkdownLine,
  highlightSyntaxLine,
  parseAnsiToHtml,
  sanitizeAnsi,
  setFsModule,
  type FsModule,
} from '../src/codeHighlighting';

describe('codeHighlighting', () => {
  afterEach(() => {
    setFsModule(null);
  });

  describe('getStepCodeSnippet and setFsModule', () => {
    it('returns undefined when fsModule is not set or location is missing', () => {
      setFsModule(null);
      expect(getStepCodeSnippet({ file: 'a.ts', line: 1, column: 1 })).toBeUndefined();
      expect(getStepCodeSnippet(undefined)).toBeUndefined();
    });

    it('reads file via injected FsModule and formats snippet around target line', () => {
      const mockFs: FsModule = {
        existsSync: () => true,
        readFileSync: (() =>
          'line 1\nline 2\nawait page.click("#btn");\nline 4\nline 5') as unknown as FsModule['readFileSync'],
      };
      setFsModule(mockFs);

      const snippet = getStepCodeSnippet({ file: 'test.spec.ts', line: 3, column: 1 });
      expect(snippet).toContain('await page.click("#btn");');
      expect(snippet).toContain('3 |');
      expect(snippet).toContain('>    3 |');
    });
  });

  describe('highlightJsTokens, highlightJsonLine, highlightMarkdownLine', () => {
    it('highlights JS/TS keywords, strings, numbers, and comments', () => {
      const html = highlightJsTokens('const x = "hello"; // comment 42');
      expect(html).toContain('const');
      expect(html).toContain('&quot;hello&quot;');
      expect(html).toContain('// comment 42');
    });

    it('highlights JSON keys, strings, booleans, and numbers', () => {
      const html = highlightJsonLine('  "passed": true, "count": 5');
      expect(html).toContain('&quot;passed&quot;');
      expect(html).toContain('true');
      expect(html).toContain('5');
    });

    it('highlights Markdown headings, lists, and inline code', () => {
      expect(highlightMarkdownLine('# Heading')).toContain('Heading');
      expect(highlightMarkdownLine('- list item `code`')).toContain('code');
      expect(highlightMarkdownLine('> quote')).toContain('quote');
    });
  });

  describe('detectLanguage and highlightSyntaxLine', () => {
    it('detects language from fileName or contentType', () => {
      expect(detectLanguage('app.ts')).toBe('typescript');
      expect(detectLanguage('data.json')).toBe('json');
      expect(detectLanguage('README.md')).toBe('markdown');
      expect(detectLanguage(undefined, 'application/json')).toBe('json');
      expect(detectLanguage('unknown.xyz')).toBe('plain');
    });

    it('dispatches highlightSyntaxLine by language', () => {
      expect(highlightSyntaxLine('const a = 1;', 'typescript')).toContain('const');
      expect(highlightSyntaxLine('{"a": 1}', 'json')).toContain('&quot;a&quot;');
      expect(highlightSyntaxLine('# Title', 'markdown')).toContain('Title');
      expect(highlightSyntaxLine('plain <text>', 'text')).toContain('&lt;text&gt;');
    });
  });

  describe('highlightCodeLine and highlightCodeSnippet', () => {
    it('highlights code lines with status and line numbers', () => {
      const line = highlightCodeLine('  > 10 | expect(a).toBe(b);', 'failed');
      expect(line).toContain('10');
      expect(line).toContain('expect');

      const snippet = highlightCodeSnippet('1 | const x = 1;\n2 | const y = 2;', 'passed');
      expect(snippet).toContain('const');
    });
  });

  describe('convertPlaywrightSteps', () => {
    it('converts raw Playwright steps recursively with categories and errors', () => {
      const steps = convertPlaywrightSteps([
        {
          title: 'page.goto(https://example.com)',
          titlePath: () => ['page.goto(https://example.com)'],
          category: 'pw:api',
          duration: 120,
          annotations: [],
          attachments: [],
          startTime: new Date('2026-01-01T00:00:00.000Z'),
          error: { message: 'Timeout' },
          steps: [
            {
              title: 'inner step',
              titlePath: () => ['inner step'],
              category: 'expect',
              duration: 10,
              annotations: [],
              attachments: [],
              startTime: new Date('2026-01-01T00:00:00.000Z'),
              steps: [],
            },
          ],
        },
      ]);

      expect(steps).toHaveLength(1);
      expect(steps[0].status).toBe('failed');
      expect(steps[0].title).toContain('page.goto');
    });
  });

  describe('ANSI and Expected/Received helpers', () => {
    it('sanitizes ANSI escape codes', () => {
      expect(sanitizeAnsi('\u001b[31mError\u001b[39m')).toBe('Error');
    });

    it('parses ANSI codes to HTML spans', () => {
      const html = parseAnsiToHtml('\u001b[31mRed\u001b[0m normal');
      expect(html).toContain('<span');
      expect(html).toContain('Red');
      expect(html).toContain('normal');
    });

    it('highlights Expected and Received lines', () => {
      const html = highlightExpectedReceived('Expected: 1\nReceived: 2\nOther');
      expect(html).toContain('Expected:');
      expect(html).toContain('Received:');
      expect(html).toContain('Other');
    });
  });
});
