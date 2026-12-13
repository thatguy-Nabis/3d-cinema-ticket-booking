import { execSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import zlib from 'node:zlib';
import { chromium } from '@playwright/test';

const ROOT_DIR = process.cwd();
const OUT_DIR = path.join(ROOT_DIR, 'docs', 'verification');
const BASELINE_PATH = path.join(OUT_DIR, 'loading-baseline.json');
const AFTER_PATH = path.join(OUT_DIR, 'loading-after.json');
const PORT = 3005;
const DEFAULT_LOCAL_URL = `http://127.0.0.1:${PORT}`;

fs.mkdirSync(OUT_DIR, { recursive: true });

const PROFILES = [
  {
    id: 'unthrottled',
    label: 'Unthrottled',
    cpuRate: 1,
    network: null,
  },
  {
    id: 'slow-4g-cpu4x',
    label: 'Slow 4G + 4x CPU',
    cpuRate: 4,
    network: {
      offline: false,
      latency: 150,
      downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
      uploadThroughput: Math.round((750 * 1024) / 8),
      connectionType: 'cellular4g',
    },
  },
  {
    id: 'fast-3g-cpu4x',
    label: 'Fast 3G + 4x CPU',
    cpuRate: 4,
    network: {
      offline: false,
      latency: 562.5,
      downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8),
      uploadThroughput: Math.round((750 * 1024) / 8),
      connectionType: 'cellular3g',
    },
  },
];

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function isServerAlive(url) {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
}

async function startProdServer() {
  const child = spawn(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['next', 'start', '-p', String(PORT)],
    {
      cwd: ROOT_DIR,
      stdio: 'pipe',
      shell: process.platform === 'win32',
    },
  );

  for (let i = 0; i < 60; i++) {
    if (await isServerAlive(DEFAULT_LOCAL_URL)) {
      return child;
    }
    await sleep(300);
  }
  stopChildTree(child);
  throw new Error(`Timed out waiting for production server at ${DEFAULT_LOCAL_URL}`);
}

function stopChildTree(child) {
  if (!child || !child.pid) return;
  try {
    if (process.platform === 'win32') {
      execSync(`taskkill /pid ${child.pid} /T /F`, { stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    // ignore cleanup failures
  }
}

function analyzeBuildBundle() {
  const indexHtmlPath = path.join(ROOT_DIR, '.next', 'server', 'app', 'index.html');
  const chunksDir = path.join(ROOT_DIR, '.next', 'static', 'chunks');
  let isRootStatic = false;
  let firstLoadScripts = [];
  let noModuleScripts = [];
  let firstLoadTotalRaw = 0;
  let firstLoadTotalGzip = 0;

  if (fs.existsSync(indexHtmlPath)) {
    isRootStatic = true;
    const html = fs.readFileSync(indexHtmlPath, 'utf8');
    const tagMatches = [...html.matchAll(/<script\b[^>]*src="([^"]+)"[^>]*>/gi)];
    for (const m of tagMatches) {
      const fullTag = m[0];
      const src = m[1];
      const isNoModule = /\bnoModule\b/i.test(fullTag);
      const rel = src.replace(/^\/_next\//, '');
      const abs = path.join(ROOT_DIR, '.next', rel);
      if (fs.existsSync(abs)) {
        const buf = fs.readFileSync(abs);
        const gzipBytes = zlib.gzipSync(buf).length;
        const entry = {
          file: src,
          rawKb: Number((buf.length / 1024).toFixed(2)),
          gzipKb: Number((gzipBytes / 1024).toFixed(2)),
        };
        if (isNoModule) {
          noModuleScripts.push(entry);
        } else {
          firstLoadTotalRaw += buf.length;
          firstLoadTotalGzip += gzipBytes;
          firstLoadScripts.push(entry);
        }
      }
    }
  }

  const allChunks = [];
  if (fs.existsSync(chunksDir)) {
    for (const entry of fs.readdirSync(chunksDir)) {
      if (!entry.endsWith('.js')) continue;
      const abs = path.join(chunksDir, entry);
      const buf = fs.readFileSync(abs);
      const gzipBytes = zlib.gzipSync(buf).length;
      allChunks.push({
        file: entry,
        rawKb: Number((buf.length / 1024).toFixed(2)),
        gzipKb: Number((gzipBytes / 1024).toFixed(2)),
      });
    }
    allChunks.sort((a, b) => b.gzipKb - a.gzipKb);
  }

  return {
    isRootStatic,
    firstLoadTotalRawKb: Number((firstLoadTotalRaw / 1024).toFixed(2)),
    firstLoadTotalGzipKb: Number((firstLoadTotalGzip / 1024).toFixed(2)),
    firstLoadScripts,
    noModuleScripts,
    top10Chunks: allChunks.slice(0, 10),
    totalChunkCount: allChunks.length,
  };
}

function summarizeTrace(traceEvents) {
  // Identify CrRendererMain thread
  const rendererThreads = new Map();
  for (const ev of traceEvents) {
    if (ev.name === 'thread_name' && ev.args?.name === 'CrRendererMain') {
      rendererThreads.set(`${ev.pid}:${ev.tid}`, ev.ts);
    }
  }
  const mainKey = [...rendererThreads.keys()].pop();
  if (!mainKey) {
    return { topCosts: [], totalMainThreadMs: 0 };
  }
  const [mainPid, mainTid] = mainKey.split(':').map(Number);

  // Measure exclusive cost per relevant category/function or top-level timeline slices
  const relevant = traceEvents.filter(
    (ev) =>
      ev.pid === mainPid &&
      ev.tid === mainTid &&
      ev.ph === 'X' &&
      typeof ev.dur === 'number' &&
      ev.dur >= 1000,
  );

  // Aggregate by bucket label using non-RunTask / specific event names so we see real bottlenecks
  const buckets = new Map();
  let runTaskTotalMs = 0;

  for (const ev of relevant) {
    const ms = ev.dur / 1000;
    if (ev.name === 'RunTask' || ev.name === 'ThreadControllerImpl::RunTask') {
      runTaskTotalMs += ms;
      continue;
    }

    let label = ev.name;
    if (ev.name === 'EvaluateScript' || ev.name === 'v8.compile') {
      const url = ev.args?.data?.url || ev.args?.fileName || '';
      const short = url ? path.basename(url.split('?')[0]) : 'inline/eval';
      label = `${ev.name} (${short})`;
    } else if (ev.name === 'FunctionCall') {
      const fn = ev.args?.data?.functionName || 'anonymous';
      const url = ev.args?.data?.url ? path.basename(ev.args.data.url.split('?')[0]) : '';
      label = url ? `FunctionCall:${fn || 'anon'} (${url})` : `FunctionCall:${fn || 'anon'}`;
    } else if (ev.name === 'V8.Execute') {
      continue; // noisy wrapper around FunctionCall/EvaluateScript
    }

    buckets.set(label, (buckets.get(label) || 0) + ms);
  }

  const sorted = [...buckets.entries()]
    .map(([name, totalMs]) => ({ name, totalMs: Number(totalMs.toFixed(1)) }))
    .sort((a, b) => b.totalMs - a.totalMs);

  return {
    totalRunTaskMs: Number(runTaskTotalMs.toFixed(1)),
    topCosts: sorted.slice(0, 10),
  };
}

async function checkHeaders(baseUrl) {
  const candidates = [
    '/media/placeholder.v1.mp4',
    '/media/placeholder.mp4',
    '/media/README.md',
    '/media/CREDITS.md',
  ];
  const results = [];
  for (const rel of candidates) {
    const url = `${baseUrl}${rel}`;
    try {
      const res = await fetch(url, { method: 'HEAD' });
      if (!res.ok) continue;
      const rangeRes = await fetch(url, {
        headers: { Range: 'bytes=0-31' },
      });
      results.push({
        path: rel,
        status: res.status,
        cacheControl: res.headers.get('cache-control'),
        acceptRanges: res.headers.get('accept-ranges'),
        contentLength: res.headers.get('content-length'),
        rangeStatus: rangeRes.status,
        contentRange: rangeRes.headers.get('content-range'),
      });
    } catch {
      // ignore unreachable
    }
  }
  return results;
}

async function measureProfile(browser, targetUrl, profile, captureTrace) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);

  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  if (profile.cpuRate > 1) {
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpuRate });
  }
  if (profile.network) {
    await cdp.send('Network.emulateNetworkConditions', profile.network);
  }

  const requests = new Map();
  const consoleErrors = [];
  let navStartMono = null;

  cdp.on('Network.requestWillBeSent', (params) => {
    if (navStartMono === null) navStartMono = params.timestamp;
    requests.set(params.requestId, {
      id: params.requestId,
      url: params.request.url,
      type: params.type,
      startMs: (params.timestamp - navStartMono) * 1000,
      endMs: null,
      encodedDataLength: 0,
      status: null,
      cacheControl: null,
      mimeType: null,
    });
  });

  cdp.on('Network.responseReceived', (params) => {
    const rec = requests.get(params.requestId);
    if (!rec) return;
    rec.status = params.response.status;
    rec.mimeType = params.response.mimeType;
    rec.cacheControl =
      params.response.headers['cache-control'] ||
      params.response.headers['Cache-Control'] ||
      null;
  });

  cdp.on('Network.loadingFinished', (params) => {
    const rec = requests.get(params.requestId);
    if (!rec) return;
    rec.endMs = (params.timestamp - (navStartMono ?? params.timestamp)) * 1000;
    rec.encodedDataLength = params.encodedDataLength || 0;
  });

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    consoleErrors.push(err.message);
  });

  // Inject early perf telemetry before navigation
  await page.addInitScript(() => {
    const state = {
      fcpMs: null,
      lcpMs: null,
      longTasks: [],
      countdownStartMs: null,
      countdownEndMs: null,
      sceneReadyMs: null,
      frameDeltasDuringCountdown: [],
      lastRafMs: null,
      countdownTrackingActive: false,
      offscreenCanvasSupported: typeof OffscreenCanvas !== 'undefined',
      workerSupported: typeof Worker !== 'undefined',
    };
    window.__loadingMetrics = state;

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.name === 'first-contentful-paint' && state.fcpMs === null) {
            state.fcpMs = entry.startTime;
          }
        }
      }).observe({ type: 'paint', buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        const entries = list.getEntries();
        if (entries.length > 0) {
          state.lcpMs = entries[entries.length - 1].startTime;
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
    } catch {}

    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          state.longTasks.push({
            startTime: Number(entry.startTime.toFixed(1)),
            duration: Number(entry.duration.toFixed(1)),
          });
        }
      }).observe({ type: 'longtask', buffered: true });
    } catch {}

    const pollDomAndRaf = (now) => {
      const leaderRegion = document.querySelector('[aria-label="Film countdown leader"]');
      const enterBtn = document.querySelector('.leader-enter-btn');

      if (leaderRegion && state.countdownStartMs === null) {
        // Countdown actually starts when the film strip / subtitles appear or interactive countdown mounts
        const visibleFrame = leaderRegion.querySelector('svg text');
        if (visibleFrame && visibleFrame.textContent?.trim() === '3') {
          state.countdownStartMs = now;
          state.countdownTrackingActive = true;
          state.lastRafMs = now;
        }
      }

      if (enterBtn && state.countdownEndMs === null) {
        state.countdownEndMs = now;
        state.countdownTrackingActive = false;
      }

      if (state.sceneReadyMs === null) {
        const lmReady = window.__loadManager?.getStageStatus?.()?.S4 === 'done';
        const btnEnabled = enterBtn && !enterBtn.hasAttribute('disabled');
        const dataReady = leaderRegion?.getAttribute('data-scene-ready') === 'true';
        if (lmReady || btnEnabled || dataReady) {
          state.sceneReadyMs = now;
        }
      }

      if (state.countdownTrackingActive && state.lastRafMs !== null) {
        const dt = now - state.lastRafMs;
        if (dt > 0 && dt < 2000) {
          state.frameDeltasDuringCountdown.push(Number(dt.toFixed(2)));
        }
      }
      state.lastRafMs = now;

      if (now < 20000 && (state.sceneReadyMs === null || state.countdownEndMs === null)) {
        window.requestAnimationFrame(pollDomAndRaf);
      }
    };
    window.requestAnimationFrame(pollDomAndRaf);
  });

  const traceEvents = [];
  if (captureTrace) {
    cdp.on('Tracing.dataCollected', (chunk) => {
      traceEvents.push(...chunk.value);
    });
    await cdp.send('Tracing.start', {
      traceConfig: {
        includedCategories: [
          'devtools.timeline',
          'v8.execute',
          'blink.user_timing',
        ],
      },
    });
  }

  const navUrl = `${targetUrl}${targetUrl.includes('?') ? '&' : '?'}debug=1`;
  await page.goto(navUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });

  // Snapshot initial document <script src> paths BEFORE dynamic chunks inject new script tags
  const htmlFirstLoadPaths = await page.evaluate(() =>
    [...document.querySelectorAll('head script[src], body script[src]')]
      .filter((s) => !s.hasAttribute('noModule') && !s.noModule)
      .map((s) => s.getAttribute('src'))
      .filter(Boolean),
  );

  const waitUntilMs = profile.id === 'unthrottled' ? 8500 : 16500;
  const startedWait = Date.now();
  while (Date.now() - startedWait < waitUntilMs) {
    const done = await page.evaluate(() => {
      const m = window.__loadingMetrics;
      const elapsedOk = performance.now() >= 8000;
      return Boolean(m?.countdownEndMs && m?.sceneReadyMs && elapsedOk);
    });
    if (done) break;
    await sleep(250);
  }

  let traceSummary = null;
  if (captureTrace) {
    const traceDone = new Promise((resolve) => {
      cdp.once('Tracing.tracingComplete', resolve);
    });
    await cdp.send('Tracing.end');
    await Promise.race([traceDone, sleep(5000)]);
    traceSummary = summarizeTrace(traceEvents);
  }

  const metrics = await page.evaluate(() => {
    const m = window.__loadingMetrics || {};
    const lm = window.__loadManager;
    const assetsBuildMode = lm?.getAssetsBuildMode?.() ?? 'unknown (no loadManager)';
    const glCanvas = document.querySelector('canvas[data-engine]') || document.querySelector('canvas');
    let rendererStr = 'unknown';
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') || probe.getContext('webgl');
      const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
      if (gl && dbg) {
        rendererStr = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || 'unknown';
      }
    } catch {}

    const deltas = m.frameDeltasDuringCountdown || [];
    const droppedCount = deltas.filter((dt) => dt > 24).length;
    const droppedPct = deltas.length > 0 ? (droppedCount / deltas.length) * 100 : 0;

    const first5sTasks = (m.longTasks || []).filter((t) => t.startTime <= 5000);
    const tbt5s = first5sTasks.reduce((acc, t) => acc + Math.max(0, t.duration - 50), 0);
    const maxLongTask5s = first5sTasks.reduce((max, t) => Math.max(max, t.duration), 0);

    const cdStart = m.countdownStartMs ?? 0;
    const cdEnd = m.countdownEndMs ?? (cdStart + 3500);
    const countdownTasks = (m.longTasks || []).filter(
      (t) => t.startTime >= cdStart && t.startTime <= cdEnd,
    );
    const maxCountdownTask = countdownTasks.reduce((max, t) => Math.max(max, t.duration), 0);

    return {
      fcpMs: m.fcpMs !== null ? Number(m.fcpMs.toFixed(1)) : null,
      lcpMs: m.lcpMs !== null ? Number(m.lcpMs.toFixed(1)) : null,
      tbt5sMs: Number(tbt5s.toFixed(1)),
      longTasks5sCount: first5sTasks.length,
      maxLongTask5sMs: Number(maxLongTask5s.toFixed(1)),
      countdownStartMs: m.countdownStartMs ? Number(m.countdownStartMs.toFixed(1)) : null,
      countdownEndMs: m.countdownEndMs ? Number(m.countdownEndMs.toFixed(1)) : null,
      sceneReadyMs: m.sceneReadyMs ? Number(m.sceneReadyMs.toFixed(1)) : null,
      countdownLongTasksCount: countdownTasks.length,
      countdownOver50Count: countdownTasks.filter((t) => t.duration > 50).length,
      countdownMaxLongTaskMs: Number(maxCountdownTask.toFixed(1)),
      leaderFrameSamples: deltas.length,
      leaderDroppedFrames: droppedCount,
      leaderDroppedPct: Number(droppedPct.toFixed(2)),
      offscreenCanvasSupported: m.offscreenCanvasSupported,
      workerSupported: m.workerSupported,
      assetsBuildMode,
      webglRenderer: rendererStr,
      hasCanvasInDom: Boolean(glCanvas),
    };
  });

  const allReqs = [...requests.values()].sort((a, b) => a.startMs - b.startMs);
  const jsReqs = allReqs.filter((r) => r.type === 'Script' || r.url.endsWith('.js'));
  const videoReqs = allReqs.filter(
    (r) => r.type === 'Media' || r.url.endsWith('.mp4') || r.url.includes('placeholder'),
  );
  const totalJsBytes = jsReqs.reduce((acc, r) => acc + r.encodedDataLength, 0);
  const totalVideoBytes = videoReqs.reduce((acc, r) => acc + r.encodedDataLength, 0);

  const firstLoadJsBytes = jsReqs
    .filter((r) => htmlFirstLoadPaths.some((p) => r.url.includes(p)))
    .reduce((acc, r) => acc + r.encodedDataLength, 0);

  const cdStart = metrics.countdownStartMs ?? 0;
  const cdEnd = metrics.countdownEndMs ?? 4500;
  const competingRequestsDuringCountdown = allReqs
    .filter((r) => r.startMs >= cdStart && r.startMs <= cdEnd)
    .map((r) => ({
      file: path.basename(r.url.split('?')[0]) || r.url,
      type: r.type,
      startMs: Number(r.startMs.toFixed(0)),
      endMs: r.endMs !== null ? Number(r.endMs.toFixed(0)) : null,
      kb: Number((r.encodedDataLength / 1024).toFixed(1)),
    }));

  const chunkWaterfall = jsReqs.map((r) => ({
    file: path.basename(r.url.split('?')[0]),
    startMs: Number(r.startMs.toFixed(0)),
    endMs: r.endMs !== null ? Number(r.endMs.toFixed(0)) : null,
    kb: Number((r.encodedDataLength / 1024).toFixed(1)),
  }));

  await context.close();

  return {
    profile: profile.id,
    label: profile.label,
    targetUrl,
    metrics,
    network: {
      totalRequests: allReqs.length,
      firstLoadJsKbTransferred: Number((firstLoadJsBytes / 1024).toFixed(1)),
      totalJsKbTransferred: Number((totalJsBytes / 1024).toFixed(1)),
      videoKbTransferred: Number((totalVideoBytes / 1024).toFixed(1)),
      chunkWaterfall,
      competingRequestsDuringCountdown,
      videoStartMs: videoReqs.length > 0 ? Number(videoReqs[0].startMs.toFixed(0)) : null,
    },
    traceSummary,
    consoleErrors,
  };
}

function formatTableRow(cells, widths) {
  return cells.map((c, i) => String(c).padEnd(widths[i])).join(' | ');
}

function printReport(report, baselineReport = null) {
  console.log('\n=== BUNDLE & STATIC ROUTE AUDIT ===');
  console.log(`Root route static HTML present: ${report.bundle.isRootStatic}`);
  console.log(
    `First-load JS (HTML <script> tags): ${report.bundle.firstLoadTotalGzipKb} KB gzip (${report.bundle.firstLoadTotalRawKb} KB raw) across ${report.bundle.firstLoadScripts.length} files`,
  );
  if (baselineReport) {
    console.log(
      `  Baseline was: ${baselineReport.bundle.firstLoadTotalGzipKb} KB gzip -> Delta: ${(report.bundle.firstLoadTotalGzipKb - baselineReport.bundle.firstLoadTotalGzipKb).toFixed(1)} KB gzip`,
    );
  }

  console.log('\nTop 10 JS chunks (by gzip size):');
  for (const ch of report.bundle.top10Chunks) {
    console.log(`  ${String(ch.gzipKb).padStart(6)} KB gz | ${String(ch.rawKb).padStart(7)} KB raw | ${ch.file}`);
  }

  console.log('\n=== LOADING METRICS BY PROFILE ===');
  const widths = [20, 20, 7, 7, 8, 8, 8, 9, 10, 9];
  console.log(
    formatTableRow(
      ['Target', 'Profile', 'FCP(ms)', 'LCP(ms)', 'TBT5s', 'LT(5s)', 'Drop(%)', 'CDMaxLT', 'Ready(ms)', '1stJS(KB)'],
      widths,
    ),
  );
  console.log('-'.repeat(118));
  for (const run of report.runs) {
    const m = run.metrics;
    console.log(
      formatTableRow(
        [
          run.targetName,
          run.profile,
          m.fcpMs ?? '-',
          m.lcpMs ?? '-',
          m.tbt5sMs,
          `${m.longTasks5sCount}/${m.maxLongTask5sMs}`,
          m.leaderDroppedPct,
          m.countdownMaxLongTaskMs,
          m.sceneReadyMs ?? 'timeout',
          run.network.firstLoadJsKbTransferred,
        ],
        widths,
      ),
    );
  }

  for (const run of report.runs) {
    if (run.traceSummary?.topCosts?.length) {
      console.log(`\nTop main-thread trace events (${run.targetName} / ${run.profile}):`);
      for (const cost of run.traceSummary.topCosts.slice(0, 6)) {
        console.log(`  ${String(cost.totalMs).padStart(7)} ms | ${cost.name}`);
      }
    }
  }

  console.log('\n=== MEDIA / STATIC HEADERS ===');
  for (const target of report.headers) {
    console.log(`Target: ${target.targetName}`);
    for (const h of target.headers) {
      console.log(
        `  ${h.path} -> status=${h.status}, cache-control="${h.cacheControl}", accept-ranges="${h.acceptRanges}", rangeStatus=${h.rangeStatus}, contentRange="${h.contentRange}"`,
      );
    }
  }
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args.includes('--baseline') ? 'baseline' : 'after';
  const localArg = args.find((a) => a.startsWith('--local-url='));
  const deployedArg = args.find((a) => a.startsWith('--deployed-url='));
  const localUrl = localArg ? localArg.split('=')[1] : DEFAULT_LOCAL_URL;
  const deployedUrl = deployedArg ? deployedArg.split('=')[1] : null;

  let serverChild = null;
  let browser = null;

  try {
    if (!(await isServerAlive(localUrl))) {
      console.log(`Starting local Next.js production server at ${localUrl}...`);
      serverChild = await startProdServer();
    }

    let isHeadedGpu = true;
    try {
      browser = await chromium.launch({
        headless: false,
        channel: 'chromium',
        args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'],
      });
    } catch {
      isHeadedGpu = false;
      browser = await chromium.launch({
        headless: true,
        args: ['--use-gl=angle', '--use-angle=swiftshader'],
      });
    }

    const targets = [{ name: 'local-prod', url: localUrl }];
    if (deployedUrl) {
      targets.push({ name: 'vercel-deployed', url: deployedUrl });
    }

    const bundle = analyzeBuildBundle();
    const runs = [];
    const headers = [];

    for (const target of targets) {
      headers.push({
        targetName: target.name,
        headers: await checkHeaders(target.url),
      });
      for (const profile of PROFILES) {
        const captureTrace =
          target.name === 'local-prod' &&
          (profile.id === 'unthrottled' || profile.id === 'slow-4g-cpu4x');
        console.log(`Running [${mode}] ${target.name} :: ${profile.label}...`);
        const res = await measureProfile(browser, target.url, profile, captureTrace);
        runs.push({ targetName: target.name, ...res });
      }
    }

    const report = {
      timestamp: new Date().toISOString(),
      mode,
      isHeadedGpu,
      bundle,
      runs,
      headers,
    };

    const outPath = mode === 'baseline' ? BASELINE_PATH : AFTER_PATH;
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));

    const baselineReport =
      mode === 'after' && fs.existsSync(BASELINE_PATH)
        ? JSON.parse(fs.readFileSync(BASELINE_PATH, 'utf8'))
        : null;
    printReport(report, baselineReport);

    if (mode === 'after') {
      const failures = [];
      if (!bundle.isRootStatic) failures.push('Root / is not statically generated');
      if (bundle.firstLoadTotalGzipKb > 170) {
        failures.push(
          `First-load JS ${bundle.firstLoadTotalGzipKb} KB gzip exceeds 170 KB budget`,
        );
      }
      const slow4gLocal = runs.find(
        (r) => r.targetName === 'local-prod' && r.profile === 'slow-4g-cpu4x',
      );
      const unthrottledLocal = runs.find(
        (r) => r.targetName === 'local-prod' && r.profile === 'unthrottled',
      );
      if (unthrottledLocal) {
        const m = unthrottledLocal.metrics;
        if (m.sceneReadyMs === null || m.sceneReadyMs > (m.countdownEndMs ?? 3800) + 1000) {
          failures.push(
            `Unthrottled sceneReady (${m.sceneReadyMs}ms) exceeded countdownEnd+1s`,
          );
        }
      }
      if (slow4gLocal) {
        const m = slow4gLocal.metrics;
        if (m.leaderDroppedPct > 5) {
          failures.push(`Slow 4G leader dropped frames ${m.leaderDroppedPct}% > 5%`);
        }
        if (m.countdownMaxLongTaskMs > 120) {
          failures.push(
            `Slow 4G countdown max long task ${m.countdownMaxLongTaskMs}ms > 120ms`,
          );
        }
        if (m.countdownOver50Count > 2) {
          failures.push(
            `Slow 4G countdown had ${m.countdownOver50Count} tasks > 50ms (max 2 allowed)`,
          );
        }
        if (m.sceneReadyMs === null || m.sceneReadyMs > 12000) {
          failures.push(`Slow 4G sceneReady ${m.sceneReadyMs}ms > 12000ms`);
        }
      }
      for (const r of runs) {
        if (r.consoleErrors.length > 0) {
          failures.push(`${r.targetName}/${r.profile} console errors: ${r.consoleErrors.join('; ')}`);
        }
      }

      if (failures.length > 0) {
        console.error('\n=== BATCH 1 VERIFICATION FAILURES ===');
        for (const f of failures) console.error(`  - ${f}`);
        process.exitCode = 1;
      } else {
        console.log('\n=== BATCH 1 VERIFICATION PASSED ALL CHECKS ===');
      }
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
    if (serverChild) {
      stopChildTree(serverChild);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
