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
    it('returns empty string for empty inputs', () => {
      expect(highlightJsTokens('')).toBe('');
      expect(highlightJsonLine('')).toBe('');
      expect(highlightMarkdownLine('')).toBe('');
      expect(highlightSyntaxLine('')).toBe('');
      expect(highlightCodeLine('')).toBe('');
      expect(highlightCodeSnippet('')).toBe('');
      expect(parseAnsiToHtml('')).toBe('');
      expect(highlightExpectedReceived('')).toBe('');
    });

    it('highlights JS/TS keywords, strings, numbers, comments, defineConfig, env vars, and methods', () => {
      const html = highlightJsTokens(
        'export default defineConfig({ retries: 2, token: process.env.API_TOKEN }); // comment'
      );
      expect(html).toContain('defineConfig');
      expect(html).toContain('retries');
      expect(html).toContain('process.env.API_TOKEN');
      expect(html).toContain('// comment');
    });

    it('highlights JSON keys, strings, booleans, numbers, and punctuation', () => {
      const html = highlightJsonLine('  "passed": true, "count": 5, "arr": []');
      expect(html).toContain('&quot;passed&quot;');
      expect(html).toContain('true');
      expect(html).toContain('5');
      expect(html).toContain('[');
      expect(html).toContain(']');
    });

    it('highlights Markdown fences, headings, lists, quotes, bold/italic, links, and inline code', () => {
      expect(highlightMarkdownLine('```ts')).toContain('```ts');
      expect(highlightMarkdownLine('# Heading')).toContain('Heading');
      expect(
        highlightMarkdownLine('- list item `code` **bold** [link](https://example.com)')
      ).toContain('link');
      expect(highlightMarkdownLine('> quote')).toContain('quote');
    });
  });

  describe('detectLanguage and highlightSyntaxLine', () => {
    it('detects language from fileName or contentType', () => {
      expect(detectLanguage('app.ts')).toBe('typescript');
      expect(detectLanguage('app.js')).toBe('javascript');
      expect(detectLanguage('page.html')).toBe('html');
      expect(detectLanguage('styles.css')).toBe('css');
      expect(detectLanguage('data.json')).toBe('json');
      expect(detectLanguage('README.md')).toBe('markdown');
      expect(detectLanguage(undefined, 'application/json')).toBe('json');
      expect(detectLanguage(undefined, 'text/markdown')).toBe('markdown');
      expect(detectLanguage('unknown.xyz')).toBe('plain');
    });

    it('dispatches highlightSyntaxLine by language', () => {
      expect(highlightSyntaxLine('const a = 1;', 'typescript')).toContain('const');
      expect(highlightSyntaxLine('const b = 2;', 'javascript')).toContain('const');
      expect(highlightSyntaxLine('{"a": 1}', 'json')).toContain('&quot;a&quot;');
      expect(highlightSyntaxLine('# Title', 'markdown')).toContain('Title');
      expect(highlightSyntaxLine('plain <text>', 'text')).toContain('&lt;text&gt;');
    });
  });

  describe('highlightCodeLine and highlightCodeSnippet', () => {
    it('highlights code lines with status, line numbers, caret lines, and plain lines', () => {
      const line = highlightCodeLine('  > 10 | expect(a).toBe(b);', 'failed');
      expect(line).toContain('10');
      expect(line).toContain('expect');

      const caretLine = highlightCodeLine('     |        ^', 'passed');
      expect(caretLine).toContain('^');

      const plainLine = highlightCodeLine('const z = 3;', 'passed');
      expect(plainLine).toContain('const');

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
