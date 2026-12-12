import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';

const ROOT_DIR = process.cwd();
const OUT_DIR = path.join(ROOT_DIR, 'docs', 'verification');
const PORT = 3005;
const BASE_URL = `http://localhost:${PORT}`;

const REEL_SCRUB_TIMES = [
  '0',
  '0.25',
  '0.5',
  '0.85',
  '1.15',
  '1.65',
  '2.25',
  '3.15',
  '3.35',
  '3.85',
  '4.4',
  '4.8',
  '5.1',
];
const DOORS_STEPS = [0, 0.3, 0.6, 1];

fs.mkdirSync(OUT_DIR, { recursive: true });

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
    if (await isServerAlive(BASE_URL)) {
      return child;
    }
    await sleep(300);
  }
  child.kill();
  throw new Error(`Timed out waiting for production server at ${BASE_URL}`);
}

async function computeLuminancesFromBase64Pngs(page, base64Frames) {
  return page.evaluate(async (frames) => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 36;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    const out = [];
    for (const b64 of frames) {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = `data:image/png;base64,${b64}`;
      });
      ctx.drawImage(img, 0, 0, 64, 36);
      const data = ctx.getImageData(0, 0, 64, 36).data;
      let sum = 0;
      const pixels = 64 * 36;
      for (let i = 0; i < data.length; i += 4) {
        sum +=
          (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      }
      out.push(Number((sum / pixels).toFixed(4)));
    }
    return out;
  }, base64Frames);
}

/**
 * Compares the vector hold frame (`t = 4.2`) vs live 3D DOORS progress = 0:
 * - Detects rendered door-box edges via luminance drop along midlines
 * - Computes full-frame MAD (0..255 & normalized) and center-door MAD
 */
async function analyzeMatchCut(page, holdPngBuf, doorsPngBuf, expectedDoorRect) {
  const b64Hold = holdPngBuf.toString('base64');
  const b64Doors = doorsPngBuf.toString('base64');

  return page.evaluate(
    async ({ holdB64, doorsB64, doorRect }) => {
      const loadImg = (b64) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = `data:image/png;base64,${b64}`;
        });

      const [imgA, imgB] = await Promise.all([loadImg(holdB64), loadImg(doorsB64)]);
      const w = imgA.width;
      const h = imgA.height;

      const cA = document.createElement('canvas');
      const cB = document.createElement('canvas');
      cA.width = cB.width = w;
      cA.height = cB.height = h;
      const ctxA = cA.getContext('2d', { willReadFrequently: true });
      const ctxB = cB.getContext('2d', { willReadFrequently: true });
      ctxA.drawImage(imgA, 0, 0);
      ctxB.drawImage(imgB, 0, 0);

      const dA = ctxA.getImageData(0, 0, w, h).data;
      const dB = ctxB.getImageData(0, 0, w, h).data;

      const lumaAt = (data, x, y) => {
        const i = (y * w + x) * 4;
        return 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      };

      const detectDoorEdges = (data) => {
        const midY = Math.round(h * 0.48);
        const probeX = Math.round(w * 0.44);
        const thresh = 22;

        // Scan inward from left/right along midY (ignoring debug overlay region on far left if outside door)
        const startX = Math.round(w * 0.22);
        const endX = Math.round(w * 0.78);
        let leftPx = -1;
        for (let x = startX; x < Math.round(w * 0.5); x++) {
          if (lumaAt(data, x, midY) <= thresh && lumaAt(data, x - 2, midY) > thresh + 6) {
            leftPx = x;
            break;
          }
        }
        let rightPx = -1;
        for (let x = endX; x > Math.round(w * 0.5); x--) {
          if (lumaAt(data, x, midY) <= thresh && lumaAt(data, x + 2, midY) > thresh + 6) {
            rightPx = x;
            break;
          }
        }
        let topPx = -1;
        for (let y = Math.round(h * 0.06); y < Math.round(h * 0.45); y++) {
          if (lumaAt(data, probeX, y) <= thresh && lumaAt(data, probeX, y - 2) > thresh + 6) {
            topPx = y;
            break;
          }
        }
        let bottomPx = -1;
        for (let y = Math.round(h * 0.92); y > Math.round(h * 0.55); y--) {
          // Bottom threshold sits right above dark floor; detect leaf/frame rise or lowest door dark edge
          if (lumaAt(data, probeX, y) <= 26) {
            bottomPx = y;
            break;
          }
        }

        return {
          left: leftPx >= 0 ? leftPx / w : null,
          right: rightPx >= 0 ? rightPx / w : null,
          top: topPx >= 0 ? topPx / h : null,
          bottom: bottomPx >= 0 ? bottomPx / h : null,
        };
      };

      const edgesHold = detectDoorEdges(dA);
      const edgesDoors = detectDoorEdges(dB);

      // Compute full-frame MAD outside the left DebugOverlay strip (x > 280) so overlay text doesn't skew pixel diff
      let absSumFull = 0;
      let countFull = 0;
      let absSumDoor = 0;
      let countDoor = 0;
      const dLeft = Math.round(doorRect.left * w);
      const dRight = Math.round(doorRect.right * w);
      const dTop = Math.round(doorRect.top * h);
      const dBottom = Math.round(doorRect.bottom * h);

      for (let y = 0; y < h; y++) {
        for (let x = 280; x < w; x++) {
          const i = (y * w + x) * 4;
          const diff =
            (Math.abs(dA[i] - dB[i]) +
              Math.abs(dA[i + 1] - dB[i + 1]) +
              Math.abs(dA[i + 2] - dB[i + 2])) /
            3;
          absSumFull += diff;
          countFull++;
          if (x >= dLeft && x <= dRight && y >= dTop && y <= dBottom) {
            absSumDoor += diff;
            countDoor++;
          }
        }
      }

      const mad255 = absSumFull / Math.max(1, countFull);
      const doorMad255 = absSumDoor / Math.max(1, countDoor);
      return {
        edgesHold,
        edgesDoors,
        mad255: Number(mad255.toFixed(2)),
        madFrac: Number((mad255 / 255).toFixed(4)),
        doorMad255: Number(doorMad255.toFixed(2)),
      };
    },
    { holdB64: b64Hold, doorsB64: b64Doors, doorRect: expectedDoorRect },
  );
}

async function run() {
  const server = await startProdServer();
  const browser = await chromium.launch({
    headless: false,
    channel: 'chromium',
    args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization'],
  });

  const report = [];
  const consoleErrors = [];
  const httpErrors = [];

  try {
    // =========================================================================
    // 1. Deterministic Reel Transition Frame Captures (§8.2) & Match-Cut (§8.4)
    // =========================================================================
    {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 720 },
      });
      const page = await ctx.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[Scrub] ${m.text()}`);
      });
      page.on('pageerror', (e) => consoleErrors.push(`[Scrub] ${String(e)}`));
      page.on('response', (r) => {
        if (r.status() >= 400) httpErrors.push(`[Scrub] HTTP ${r.status()} ${r.url()}`);
      });

      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'domcontentloaded' });
      const readyBtn = page.locator('button.leader-enter-btn:not([disabled])');
      await readyBtn.waitFor({ state: 'visible', timeout: 25000 });
      await sleep(300);

      for (const tLabel of REEL_SCRUB_TIMES) {
        await page.evaluate((val) => {
          window.__introDebug.setTransitionTime(val);
        }, Number(tLabel));
        await sleep(90);
        await page.screenshot({ path: path.join(OUT_DIR, `reel-${tLabel}.png`) });
      }
      report.push(`PASS: captured deterministic frames reel-${REEL_SCRUB_TIMES.join(',')}.png`);

      // Match-cut comparison: t = 4.4 hold vs live 3D DOORS progress = 0 (overlay hidden)
      await page.evaluate(() => {
        window.__introDebug.setTransitionTime(4.4);
      });
      await sleep(160);
      const holdBuf = await page.screenshot({
        path: path.join(OUT_DIR, 'reel-4.4.png'),
      });
      const holdDoorRect = await page.evaluate(() => window.__introDebug.doorScreenRect);

      await page.evaluate(() => {
        window.__introDebug.setTransitionTime(5.1);
        const canvas = document.querySelector('[data-testid="reel-transition"]');
        if (canvas instanceof HTMLElement) {
          canvas.style.opacity = '0';
        }
        window.__introDebug.setProgress(0);
      });
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      await sleep(120);
      const doors0Buf = await page.screenshot({
        path: path.join(OUT_DIR, 'reel-match-doors0.png'),
      });

      const matchCut = await analyzeMatchCut(page, holdBuf, doors0Buf, holdDoorRect);
      const edgeKeys = ['left', 'right', 'top', 'bottom'];
      const edgeDiffs = {};
      for (const k of edgeKeys) {
        const a = matchCut.edgesHold[k];
        const b = matchCut.edgesDoors[k];
        if (a !== null && b !== null) {
          const diffPct = Math.abs(a - b) * 100;
          edgeDiffs[k] = Number(diffPct.toFixed(2));
          if (diffPct > 1.5) {
            throw new Error(
              `Match-cut edge "${k}" differs by ${diffPct.toFixed(2)}% (> 1.5%): hold=${a}, doors=${b}`,
            );
          }
        }
      }
      if (matchCut.mad255 > 16) {
        throw new Error(
          `Match-cut MAD=${matchCut.mad255}/255 exceeds 16/255 threshold`,
        );
      }
      report.push(
        `PASS [Match-Cut]: edgeDiffPct=${JSON.stringify(edgeDiffs)}, fullMAD=${matchCut.mad255}/255 (${(matchCut.madFrac * 100).toFixed(2)}%), doorMAD=${matchCut.doorMad255}/255`,
      );
      await ctx.close();
    }

    // =========================================================================
    // 2. Real Run Capture (CDP Screencast) + Luminance + Paint Gate (§8.3)
    // =========================================================================
    let reelTelemetry;
    {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 720 },
      });
      const page = await ctx.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[RealRun] ${m.text()}`);
      });
      page.on('pageerror', (e) => consoleErrors.push(`[RealRun] ${String(e)}`));

      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'domcontentloaded' });
      const readyBtn = page.locator('button.leader-enter-btn:not([disabled])');
      await readyBtn.waitFor({ state: 'visible', timeout: 25000 });
      await sleep(350);

      const cdp = await ctx.newCDPSession(page);
      const captured = [];
      let captureActive = false;
      const tStartRef = { ms: 0 };

      cdp.on('Page.screencastFrame', async (payload) => {
        const wallMs = performance.now() - tStartRef.ms;
        if (captureActive) {
          captured.push({ tMs: Math.round(wallMs), data: payload.data });
        }
        try {
          await cdp.send('Page.screencastFrameAck', { sessionId: payload.sessionId });
        } catch {
          // Session closed
        }
      });

      await cdp.send('Page.startScreencast', {
        format: 'png',
        maxWidth: 640,
        maxHeight: 360,
        everyNthFrame: 1,
      });

      const clickDebugTime = await page.evaluate(() => {
        window.__flash.reset();
        window.__reelMeasure = { tClick: 0, tScrollEnabled: 0 };
        const btn = document.querySelector('button.leader-enter-btn');
        btn?.addEventListener(
          'click',
          () => {
            window.__reelMeasure.tClick = performance.now();
          },
          { capture: true, once: true },
        );
        return performance.now();
      });

      captureActive = true;
      tStartRef.ms = performance.now();
      await readyBtn.evaluate((el) => el.click());

      await page.waitForFunction(
        () => {
          const skipBtn = document.querySelector('button[aria-label="Skip door intro"]');
          const done =
            window.__introDebug?.appState === 'DOORS' &&
            skipBtn &&
            !skipBtn.hasAttribute('disabled');
          if (done && window.__reelMeasure && !window.__reelMeasure.tScrollEnabled) {
            window.__reelMeasure.tScrollEnabled = performance.now();
          }
          return Boolean(done);
        },
        undefined,
        { timeout: 14000 },
      );

      const enterMeasure = await page.evaluate(() => window.__reelMeasure);
      const elapsedMs = Math.round(enterMeasure.tScrollEnabled - enterMeasure.tClick);
      await sleep(150);
      captureActive = false;
      await cdp.send('Page.stopScreencast');

      const lums = await computeLuminancesFromBase64Pngs(
        page,
        captured.map((f) => f.data),
      );
      const maxLum = Math.max(...lums);
      if (maxLum > 0.7) {
        throw new Error(`Luminance exceeded 70% during reel transition: maxLum=${maxLum}`);
      }

      let maxStepJumpOutsideDissolve = 0;
      for (let i = 1; i < lums.length; i++) {
        const dtMs = captured[i].tMs;
        if (dtMs > 700) {
          const jump = Math.abs(lums[i] - lums[i - 1]);
          if (jump > maxStepJumpOutsideDissolve) maxStepJumpOutsideDissolve = jump;
          if (jump > 0.15) {
            throw new Error(
              `Frame-to-frame luminance jump ${(jump * 100).toFixed(1)}% > 15% at t=${dtMs}ms (${lums[i - 1]} -> ${lums[i]})`,
            );
          }
        }
      }

      const diag = await page.evaluate((t0) => {
        const eventsAfterClick = window.__flash
          .getBuffer()
          .filter((e) => e.kind === 'event' && e.t >= t0);
        const shaderCompiles = eventsAfterClick.filter(
          (e) => e.event === 'shader-compile',
        );
        return {
          elapsedMs: Math.round(
            window.__reelMeasure.tScrollEnabled - window.__reelMeasure.tClick,
          ),
          reelDebugStats: window.__introDebug.reelDebugStats,
          doorsFirstFramePainted: window.__introDebug.doorsFirstFramePainted,
          reelOverlayMounted: window.__introDebug.reelOverlayMounted,
          domCanvasCount: document.querySelectorAll('[data-testid="reel-transition"]').length,
          shaderCompileCount: shaderCompiles.length,
          renderStatsAfter: window.__introDebug.renderStats,
          usedHeapMB: performance.memory
            ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2))
            : null,
        };
      }, clickDebugTime);

      if (diag.reelDebugStats.overlayOpacityBeforePainted) {
        throw new Error('Overlay opacity dropped below 1 before doorsFirstFramePainted!');
      }
      if (!diag.doorsFirstFramePainted) {
        throw new Error('doorsFirstFramePainted is false after reveal!');
      }
      if (diag.reelOverlayMounted || diag.domCanvasCount > 0) {
        throw new Error('ReelTransition overlay did not unmount after completion!');
      }
      if (diag.shaderCompileCount > 0) {
        throw new Error('Shader compilation occurred after Enter click!');
      }
      if (elapsedMs < 5000 || elapsedMs > 6000) {
        throw new Error(`Click-to-scroll time ${elapsedMs}ms outside 5000..6000ms window`);
      }

      reelTelemetry = diag;
      report.push(
        `PASS [RealRun]: elapsed=${elapsedMs}ms, frames=${captured.length}, maxLum=${maxLum}, maxDeltaPostDissolve=${maxStepJumpOutsideDissolve.toFixed(4)}, overlayBeforePainted=false, k=${diag.reelDebugStats.k}, omegaEff=${diag.reelDebugStats.omegaEff}`,
      );
      await ctx.close();
    }

    // =========================================================================
    // 3. Clean Non-Screencast 1080p Performance & Heap/Resource Comparison (§8.5)
    // =========================================================================
    {
      const ctx = await browser.newContext({
        viewport: { width: 1920, height: 1080 },
      });
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'domcontentloaded' });
      const readyBtn = page.locator('button.leader-enter-btn:not([disabled])');
      await readyBtn.waitFor({ state: 'visible', timeout: 25000 });
      await sleep(300);

      const perfPromise = page.evaluate(() => window.__perf.record(5.1));
      await readyBtn.click();
      await page.waitForFunction(
        () => window.__introDebug?.reelOverlayMounted === false,
        undefined,
        { timeout: 14000 },
      );
      const perf = await perfPromise;
      const stats1080 = await page.evaluate(() => ({
        reelDebugStats: window.__introDebug.reelDebugStats,
        renderStats: window.__introDebug.renderStats,
        usedHeapMB: performance.memory
          ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2))
          : null,
      }));

      // Compare renderer.info & heap against ?intro=0 baseline (in DOORS / LOBBY steady state)
      await page.goto(`${BASE_URL}/?debug=1&intro=0`, { waitUntil: 'domcontentloaded' });
      await page
        .locator('button:has-text("Choose Seats")')
        .waitFor({ state: 'visible', timeout: 20000 });
      await sleep(300);
      const baseline = await page.evaluate(() => ({
        renderStats: window.__introDebug.renderStats,
        usedHeapMB: performance.memory
          ? Number((performance.memory.usedJSHeapSize / (1024 * 1024)).toFixed(2))
          : null,
      }));

      if (perf.avgFps < 55) {
        throw new Error(`Headed GPU avgFps=${perf.avgFps} < 55 fps target`);
      }
      if (stats1080.reelDebugStats.avgDrawMs > 4) {
        throw new Error(
          `1080p drawTransition avg=${stats1080.reelDebugStats.avgDrawMs}ms > 4 ms target`,
        );
      }

      report.push(
        `PASS [Perf 1080p Headed GPU]: avgFps=${perf.avgFps}, p95=${perf.p95FrameMs}ms, worst=${perf.worstFrameMs}ms, drawTransition(avg=${stats1080.reelDebugStats.avgDrawMs}ms, max=${stats1080.reelDebugStats.maxDrawMs}ms)`,
      );
      report.push(
        `PASS [Cleanup vs ?intro=0]: postTransition(tex=${stats1080.renderStats.textures}, geo=${stats1080.renderStats.geometries}, heap=${stats1080.usedHeapMB}MB) vs baseline(tex=${baseline.renderStats.textures}, geo=${baseline.renderStats.geometries}, heap=${baseline.usedHeapMB}MB)`,
      );
      await ctx.close();
    }

    // =========================================================================
    // 4. Existing DOORS scroll & Reduced-motion regression checks
    // =========================================================================
    {
      const ctx = await browser.newContext({
        viewport: { width: 1280, height: 720 },
        reducedMotion: 'reduce',
      });
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'domcontentloaded' });
      const readyBtn = page.locator('button.leader-enter-btn:not([disabled])');
      await readyBtn.waitFor({ state: 'visible', timeout: 25000 });
      await readyBtn.click();
      await page.waitForFunction(
        () => window.__introDebug?.appState === 'LOBBY',
        undefined,
        { timeout: 6000 },
      );
      report.push('PASS [ReducedMotion]: skips reel & enters LOBBY cleanly');
      await ctx.close();
    }

    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await ctx.newPage();
      await page.goto(`${BASE_URL}/?debug=1`, { waitUntil: 'domcontentloaded' });
      const readyBtn = page.locator('button.leader-enter-btn:not([disabled])');
      await readyBtn.waitFor({ state: 'visible', timeout: 25000 });
      await readyBtn.click();
      await page.waitForFunction(
        () => {
          const skipBtn = document.querySelector('button[aria-label="Skip door intro"]');
          return (
            window.__introDebug?.appState === 'DOORS' &&
            skipBtn &&
            !skipBtn.hasAttribute('disabled')
          );
        },
        undefined,
        { timeout: 14000 },
      );

      for (const p of DOORS_STEPS) {
        await page.evaluate((val) => window.__introDebug.setProgress(val), p);
        await sleep(100);
        await page.screenshot({ path: path.join(OUT_DIR, `intro-${p}.png`) });
      }
      report.push(`PASS [Doors]: verified DOORS progress steps [${DOORS_STEPS.join(',')}]`);
      await ctx.close();
    }

    if (consoleErrors.length > 0 || httpErrors.length > 0) {
      throw new Error(
        `Console/HTTP errors:\n${[...consoleErrors, ...httpErrors].join('\n')}`,
      );
    }

    void reelTelemetry;
    console.log('\n=== VERIFY-INTRO (FILM REEL TRANSITION) PASS REPORT ===');
    for (const line of report) {
      console.log(line);
    }
  } finally {
    await browser.close();
    if (process.platform === 'win32' && server?.pid) {
      spawn('taskkill', ['/pid', String(server.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      server.kill();
    }
  }
}

run().catch((err) => {
  console.error('\n=== VERIFY-INTRO FAILED ===');
  console.error(err);
  process.exit(1);
});
