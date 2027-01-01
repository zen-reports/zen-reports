import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  isPathContained,
  normalizeCoverageFilePath,
  type CoverageReportPayload,
} from '@zen-reports/zen-core';

/**
 * Escapes HTML special characters for safe static rendering.
 *
 * @param text - Raw string.
 * @returns HTML-escaped string.
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Loads original source lines for each covered file from `sourceContents` or disk.
 *
 * @param report - Coverage report payload.
 * @param rootDir - Project root directory used to resolve relative paths.
 * @param sourceContents - Optional in-memory source text map.
 * @returns Record mapping `filePath` to array of source lines.
 */
function loadSourceLinesByFile(
  report: CoverageReportPayload,
  rootDir: string,
  sourceContents?: ReadonlyMap<string, string>
): Record<string, string[]> {
  const result: Record<string, string[]> = {};
  let realRoot: string;
  try {
    realRoot = fs.realpathSync(rootDir);
  } catch {
    realRoot = rootDir;
  }

  for (const file of report.files) {
    const safeRelPath = normalizeCoverageFilePath(file.filePath);
    if (!safeRelPath) {
      continue;
    }

    let text = sourceContents?.get(safeRelPath) ?? sourceContents?.get(file.filePath);
    if (text === undefined) {
      const diskPath = path.resolve(rootDir, safeRelPath);
      if (isPathContained(diskPath, rootDir, path.sep) && fs.existsSync(diskPath)) {
        try {
          const realDiskPath = fs.realpathSync(diskPath);
          if (isPathContained(realDiskPath, realRoot, path.sep)) {
            text = fs.readFileSync(realDiskPath, 'utf8');
          }
        } catch {
          text = undefined;
        }
      }
    }
    if (text !== undefined) {
      result[file.filePath] = text.split(/\r?\n/);
    }
  }
  return result;
}

/**
 * Generates a self-contained HTML coverage report with a sortable file table and
 * interactive line-by-line source viewer.
 *
 * @param report - Canonical coverage report payload.
 * @param outputDir - Output directory where `index.html` will be written.
 * @param options - Title, root directory, and optional source contents map.
 * @returns Absolute path to the generated `index.html` file.
 */
export function generateHtmlCoverageReport(
  report: CoverageReportPayload,
  outputDir: string,
  options: {
    name?: string;
    rootDir?: string;
    sourceContents?: ReadonlyMap<string, string>;
  } = {}
): string {
  const title = options.name || 'Zen Coverage Report';
  const rootDir = path.resolve(options.rootDir ?? process.cwd());
  const sourceLines = loadSourceLinesByFile(report, rootDir, options.sourceContents);

  const embeddedData = JSON.stringify({
    report,
    sourceLines,
  }).replace(/</g, '\\u003c');

  const linesPctText =
    report.summary.linesPct !== null ? `${report.summary.linesPct.toFixed(2)}%` : 'N/A';
  const stmtsPctText =
    report.summary.statementsPct !== null ? `${report.summary.statementsPct.toFixed(2)}%` : 'N/A';
  const thresholdBadge =
    report.thresholdPassed === true
      ? '<span class="badge pass">Thresholds Passed</span>'
      : report.thresholdPassed === false
        ? '<span class="badge fail">Thresholds Failed</span>'
        : '';

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg: #f8fafc;
      --card: #ffffff;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #64748b;
      --accent: #16a34a;
      --warn: #ca8a04;
      --danger: #dc2626;
      --hit-bg: rgba(22, 163, 74, 0.14);
      --miss-bg: rgba(220, 38, 38, 0.14);
      --hover: #f1f5f9;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b1120;
        --card: #111827;
        --border: #1f2937;
        --text: #f1f5f9;
        --muted: #94a3b8;
        --hit-bg: rgba(34, 197, 94, 0.18);
        --miss-bg: rgba(239, 68, 68, 0.22);
        --hover: #1e293b;
      }
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
    }
    .container { max-width: 1200px; margin: 0 auto; padding: 24px; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
    h1 { margin: 0; font-size: 1.5rem; }
    .meta { color: var(--muted); font-size: 0.875rem; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin-bottom: 20px; }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px; }
    .card-label { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .card-value { font-size: 1.5rem; font-weight: 700; margin-top: 4px; }
    .card-sub { font-size: 0.8rem; color: var(--muted); }
    .badge { display: inline-block; padding: 2px 10px; border-radius: 999px; font-size: 0.75rem; font-weight: 600; }
    .badge.pass { background: var(--hit-bg); color: var(--accent); }
    .badge.fail { background: var(--miss-bg); color: var(--danger); }
    .toolbar { display: flex; gap: 12px; align-items: center; margin-bottom: 12px; }
    .search { flex: 1; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--card); color: var(--text); font-size: 0.9rem; }
    .panel { background: var(--card); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
    table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    th, td { padding: 10px 14px; border-bottom: 1px solid var(--border); text-align: left; }
    th { background: var(--bg); font-weight: 600; cursor: pointer; user-select: none; white-space: nowrap; }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    tr.file-row { cursor: pointer; }
    tr.file-row:hover { background: var(--hover); }
    .pct-high { color: var(--accent); font-weight: 600; }
    .pct-mid { color: var(--warn); font-weight: 600; }
    .pct-low { color: var(--danger); font-weight: 600; }
    .viewer { margin-top: 20px; display: none; }
    .viewer.open { display: block; }
    .viewer-header { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--border); background: var(--bg); }
    .viewer-title { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9rem; font-weight: 600; }
    .close-btn { border: 1px solid var(--border); background: var(--card); color: var(--text); border-radius: 6px; padding: 4px 10px; cursor: pointer; }
    .code-wrap { overflow-x: auto; max-height: 70vh; overflow-y: auto; }
    .code-table { width: 100%; border-collapse: collapse; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8rem; }
    .code-table td { padding: 1px 8px; border-bottom: none; white-space: pre; }
    .ln { width: 48px; text-align: right; color: var(--muted); user-select: none; border-right: 1px solid var(--border); }
    .hits { width: 52px; text-align: right; color: var(--muted); user-select: none; border-right: 1px solid var(--border); }
    tr.line-hit { background: var(--hit-bg); }
    tr.line-miss { background: var(--miss-bg); }
    tr.line-hit .hits { color: var(--accent); font-weight: 600; }
    tr.line-miss .hits { color: var(--danger); font-weight: 600; }
  </style>
</head>
<body>
  <div class="container">
    <header>
      <div>
        <h1>${escapeHtml(title)} ${thresholdBadge}</h1>
        <div class="meta">Runner: ${escapeHtml(report.runner || 'unknown')} · Generated: ${escapeHtml(report.generatedAt)}</div>
      </div>
    </header>
    <div class="cards">
      <div class="card">
        <div class="card-label">Lines</div>
        <div class="card-value">${escapeHtml(linesPctText)}</div>
        <div class="card-sub">${report.summary.linesCovered} / ${report.summary.linesTotal} covered</div>
      </div>
      <div class="card">
        <div class="card-label">Statements</div>
        <div class="card-value">${escapeHtml(stmtsPctText)}</div>
        <div class="card-sub">${report.summary.statementsCovered} / ${report.summary.statementsTotal} covered</div>
      </div>
      <div class="card">
        <div class="card-label">Files</div>
        <div class="card-value">${report.files.length}</div>
        <div class="card-sub">Measured source files</div>
      </div>
    </div>
    <div class="toolbar">
      <input id="filter-input" class="search" type="search" placeholder="Filter files by path..." aria-label="Filter files by path" />
    </div>
    <div class="panel">
      <table>
        <thead>
          <tr>
            <th data-sort="filePath">File</th>
            <th class="num" data-sort="linesPct">Lines %</th>
            <th class="num" data-sort="linesCovered">Covered</th>
            <th class="num" data-sort="linesTotal">Total</th>
            <th class="num" data-sort="statementsPct">Statements %</th>
          </tr>
        </thead>
        <tbody id="files-body"></tbody>
      </table>
    </div>
    <div id="source-viewer" class="panel viewer" aria-live="polite">
      <div class="viewer-header">
        <span id="viewer-title" class="viewer-title"></span>
        <button id="viewer-close" class="close-btn" type="button">Close</button>
      </div>
      <div class="code-wrap">
        <table class="code-table"><tbody id="code-body"></tbody></table>
      </div>
    </div>
  </div>
  <script id="zen-coverage-data" type="application/json">${embeddedData}</script>
  <script>
    (function () {
      const payload = JSON.parse(document.getElementById('zen-coverage-data').textContent || '{}');
      const files = payload.report?.files || [];
      const sourceLines = payload.sourceLines || {};
      let sortKey = 'filePath';
      let sortAsc = true;
      let query = '';

      function pctClass(pct) {
        if (pct == null) return '';
        if (pct >= 80) return 'pct-high';
        if (pct >= 50) return 'pct-mid';
        return 'pct-low';
      }

      function formatPct(pct) {
        return pct == null ? 'N/A' : pct.toFixed(2) + '%';
      }

      function openViewer(file) {
        const viewer = document.getElementById('source-viewer');
        const titleEl = document.getElementById('viewer-title');
        const codeBody = document.getElementById('code-body');
        titleEl.textContent = file.filePath + ' (' + formatPct(file.summary.linesPct) + ')';
        codeBody.textContent = '';
        const lines = sourceLines[file.filePath];
        const hits = file.lineHits || {};
        const maxLine = lines ? lines.length : Math.max(0, ...Object.keys(hits).map(Number));

        for (let i = 1; i <= maxLine; i++) {
          const tr = document.createElement('tr');
          const count = Object.prototype.hasOwnProperty.call(hits, String(i)) ? hits[String(i)] : null;
          if (count !== null) {
            tr.className = count > 0 ? 'line-hit' : 'line-miss';
          }
          const tdLn = document.createElement('td');
          tdLn.className = 'ln';
          tdLn.textContent = String(i);

          const tdHits = document.createElement('td');
          tdHits.className = 'hits';
          tdHits.textContent = count !== null ? count + 'x' : '';

          const tdCode = document.createElement('td');
          tdCode.textContent = lines ? (lines[i - 1] ?? '') : '';

          tr.append(tdLn, tdHits, tdCode);
          codeBody.appendChild(tr);
        }
        viewer.classList.add('open');
        viewer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }

      function renderTable() {
        const tbody = document.getElementById('files-body');
        tbody.textContent = '';
        const filtered = files.filter((f) => !query || f.filePath.toLowerCase().includes(query));
        filtered.sort((a, b) => {
          let va = sortKey === 'filePath' ? a.filePath : (a.summary[sortKey] ?? -1);
          let vb = sortKey === 'filePath' ? b.filePath : (b.summary[sortKey] ?? -1);
          if (va < vb) return sortAsc ? -1 : 1;
          if (va > vb) return sortAsc ? 1 : -1;
          return 0;
        });

        for (const f of filtered) {
          const tr = document.createElement('tr');
          tr.className = 'file-row';
          tr.addEventListener('click', () => openViewer(f));

          const tdPath = document.createElement('td');
          tdPath.textContent = f.filePath;

          const tdLinesPct = document.createElement('td');
          tdLinesPct.className = 'num ' + pctClass(f.summary.linesPct);
          tdLinesPct.textContent = formatPct(f.summary.linesPct);

          const tdCovered = document.createElement('td');
          tdCovered.className = 'num';
          tdCovered.textContent = String(f.summary.linesCovered);

          const tdTotal = document.createElement('td');
          tdTotal.className = 'num';
          tdTotal.textContent = String(f.summary.linesTotal);

          const tdStmtsPct = document.createElement('td');
          tdStmtsPct.className = 'num ' + pctClass(f.summary.statementsPct);
          tdStmtsPct.textContent = formatPct(f.summary.statementsPct);

          tr.append(tdPath, tdLinesPct, tdCovered, tdTotal, tdStmtsPct);
          tbody.appendChild(tr);
        }
      }

      document.querySelectorAll('th[data-sort]').forEach((th) => {
        th.addEventListener('click', () => {
          const key = th.getAttribute('data-sort');
          if (sortKey === key) {
            sortAsc = !sortAsc;
          } else {
            sortKey = key;
            sortAsc = key === 'filePath';
          }
          renderTable();
        });
      });

      document.getElementById('filter-input').addEventListener('input', (e) => {
        query = (e.target.value || '').trim().toLowerCase();
        renderTable();
      });

      document.getElementById('viewer-close').addEventListener('click', () => {
        document.getElementById('source-viewer').classList.remove('open');
      });

      renderTable();
    })();
  </script>
</body>
</html>
`;

  fs.mkdirSync(outputDir, { recursive: true });
  const htmlPath = path.join(outputDir, 'index.html');
  fs.writeFileSync(htmlPath, html, 'utf8');
  return htmlPath;
}
