import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { chromium } from '@playwright/test';

const ROOT_DIR = process.cwd();
const OUT_DIR = path.join(ROOT_DIR, 'docs', 'verification');
const PORT = 3005;
const BASE_URL = `http://localhost:${PORT}`;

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
        sum += (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      }
      out.push(Number((sum / pixels).toFixed(4)));
    }
    return out;
  }, base64Frames);
}

async function run() {
  const server = await startProdServer();
  const browser = await chromium.launch({
    headless: false,
    channel: 'chromium',
    args: [
      '--ignore-gpu-blocklist',
      '--enable-gpu-rasterization',
    ],
  });

  const consoleErrors = [];
  const httpErrors = [];
  const report = [];

  try {
    // =========================================================================
    // PART 1: Enter Transition CDP Screencast & Reduced Motion Check (Prod)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await ctx.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[Part1] ${m.text()}`);
      });
      page.on('pageerror', (e) => consoleErrors.push(`[Part1] ${String(e)}`));
      page.on('response', (r) => {
        if (r.status() >= 400) httpErrors.push(`[Part1] HTTP ${r.status()} ${r.url()}`);
      });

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
          // Session closed cleanly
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
        window.__enterMeasure = { tClick: 0, tScrollEnabled: 0 };
        const btn = document.querySelector('button.leader-enter-btn');
        btn?.addEventListener(
          'click',
          () => {
            window.__enterMeasure.tClick = performance.now();
          },
          { capture: true, once: true },
        );
        return performance.now();
      });

      captureActive = true;
      tStartRef.ms = performance.now();
      await readyBtn.evaluate((el) => el.click());

      // Wait until scroll input enables (Step 6 finishes)
      await page.waitForFunction(
        () => {
          const skipBtn = document.querySelector('button[aria-label="Skip door intro"]');
          const done =
            window.__introDebug?.appState === 'DOORS' &&
            skipBtn &&
            !skipBtn.hasAttribute('disabled');
          if (done && window.__enterMeasure && !window.__enterMeasure.tScrollEnabled) {
            window.__enterMeasure.tScrollEnabled = performance.now();
          }
          return Boolean(done);
        },
        undefined,
        { timeout: 12000 },
      );
      const wallElapsedMs = Math.round(performance.now() - tStartRef.ms);
      const enterMeasure = await page.evaluate(() => window.__enterMeasure);
      const totalElapsedMs =
        enterMeasure?.tClick && enterMeasure?.tScrollEnabled
          ? Math.round(enterMeasure.tScrollEnabled - enterMeasure.tClick)
          : wallElapsedMs;
      await sleep(150);
      captureActive = false;
      await cdp.send('Page.stopScreencast');

      const bufferAfterClick = await page.evaluate((t0) => {
        return window.__flash
          .getBuffer()
          .filter((e) => e.kind === 'event' && e.t >= t0);
      }, clickDebugTime);

      const shaderCompileAfterClick = bufferAfterClick.filter(
        (e) => e.event === 'shader-compile',
      );
      if (shaderCompileAfterClick.length > 0) {
        throw new Error(
          `Shader compile occurred after Enter click: ${JSON.stringify(shaderCompileAfterClick)}`,
        );
      }

      if (captured.length < 6) {
        throw new Error(`Expected >= 6 screencast frames, got ${captured.length}`);
      }

      const lums = await computeLuminancesFromBase64Pngs(
        page,
        captured.map((f) => f.data),
      );
      const framesMeta = captured.map((f, idx) => ({
        index: idx,
        tMs: f.tMs,
        lum: lums[idx],
      }));

      // Assertions from §1.5
      const maxLum = Math.max(...lums);
      if (maxLum > 0.85) {
        throw new Error(`White flash detected during Enter transition: maxLum=${maxLum}`);
      }

      let minIdx = 0;
      for (let i = 1; i < lums.length; i++) {
        if (lums[i] < lums[minIdx]) minIdx = i;
      }
      if (lums[minIdx] > 0.03) {
        throw new Error(
          `Black-hold window never reached <= 3% luminance (minLum=${lums[minIdx]})`,
        );
      }

      // Check monotonic non-increasing up to minIdx (allow 4% tolerance)
      for (let i = 1; i <= minIdx; i++) {
        if (lums[i] - lums[i - 1] > 0.04) {
          throw new Error(
            `Luminance increased by >4% during iris close at frame ${i}: ${lums[i - 1]} -> ${lums[i]}`,
          );
        }
      }

      // Check monotonic non-decreasing from reveal start to end (allow 4% tolerance)
      // Find last frame <= 0.03 in hold before reveal rises
      let revealStartIdx = minIdx;
      while (revealStartIdx + 1 < lums.length && lums[revealStartIdx + 1] <= 0.03) {
        revealStartIdx++;
      }
      for (let i = revealStartIdx + 1; i < lums.length; i++) {
        if (lums[i - 1] - lums[i] > 0.04) {
          throw new Error(
            `Luminance dropped by >4% during reveal at frame ${i}: ${lums[i - 1]} -> ${lums[i]}`,
          );
        }
      }

      // Save curve & sample frames before range assertion so timing diagnostics are always recorded
      fs.writeFileSync(
        path.join(OUT_DIR, 'enter-transition.json'),
        JSON.stringify(
          {
            mode: 'production (next start)',
            totalElapsedMs,
            frameCount: framesMeta.length,
            minLuminance: lums[minIdx],
            maxLuminance: maxLum,
            shaderCompileEventsAfterClick: shaderCompileAfterClick.length,
            eventsAfterClick: bufferAfterClick,
            frames: framesMeta,
          },
          null,
          2,
        ),
      );

      if (totalElapsedMs < 2400 || totalElapsedMs > 3400) {
        console.log('EVENTS AFTER CLICK:', JSON.stringify(bufferAfterClick, null, 2));
        throw new Error(
          `Enter elapsed time ${totalElapsedMs}ms outside 2400..3400ms target`,
        );
      }

      const pickSample = (frac) =>
        captured[Math.min(captured.length - 1, Math.floor(frac * (captured.length - 1)))].data;
      fs.writeFileSync(path.join(OUT_DIR, 'enter-click.png'), Buffer.from(captured[0].data, 'base64'));
      fs.writeFileSync(path.join(OUT_DIR, 'enter-iris.png'), Buffer.from(pickSample(0.22), 'base64'));
      fs.writeFileSync(path.join(OUT_DIR, 'enter-hold.png'), Buffer.from(captured[minIdx].data, 'base64'));
      fs.writeFileSync(
        path.join(OUT_DIR, 'enter-reveal.png'),
        Buffer.from(captured[Math.min(captured.length - 1, revealStartIdx + Math.max(1, Math.floor((captured.length - revealStartIdx) / 2)))].data, 'base64'),
      );
      fs.writeFileSync(path.join(OUT_DIR, 'enter-done.png'), Buffer.from(captured[captured.length - 1].data, 'base64'));

      report.push(
        `PASS [Part 1]: enter transition elapsed=${totalElapsedMs}ms, frames=${framesMeta.length}, minLum=${lums[minIdx]}, maxLum=${maxLum}, shaderCompileAfterClick=0`,
      );
      await ctx.close();
    }

    // Reduced motion check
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
      report.push('PASS [Part 1]: reduced-motion path transitions cleanly to LOBBY');
      await ctx.close();
    }

    // =========================================================================
    // PART 2: Threshold-Triggered Hero Card Reveal (Prod)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await ctx.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[Part2] ${m.text()}`);
      });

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
        { timeout: 12000 },
      );

      // Below threshold (0.85) -> mounts hidden at progress >= 0.50
      await page.evaluate(() => window.__introDebug.setProgress(0.85));
      const heroSection = page.locator('section[aria-label="Movie showcase"]');
      await heroSection.waitFor({ state: 'attached', timeout: 4000 });
      await sleep(120);
      const hiddenAttr = await heroSection.evaluate((el) =>
        el.parentElement?.getAttribute('aria-hidden'),
      );
      if (hiddenAttr !== 'true') {
        throw new Error(`Expected Hero hidden at 0.85, got aria-hidden=${hiddenAttr}`);
      }

      // Cross 0.90 -> triggers reveal -> test hysteresis back below 0.80 -> re-trigger
      await page.evaluate(() => window.__introDebug.setProgress(0.92));
      await sleep(300);
      await page.evaluate(() => window.__introDebug.setProgress(0.75));
      await sleep(600);
      const hiddenAfterBack = await page
        .locator('section[aria-label="Movie showcase"]')
        .evaluate((el) => el.parentElement?.getAttribute('aria-hidden'));
      if (hiddenAfterBack !== 'true') {
        throw new Error(`Expected Hero re-hidden below 0.80, got ${hiddenAfterBack}`);
      }

      // Re-trigger at 0.91, capture mid-reveal, then complete intro to 1.0 mid-reveal
      // and verify timeline continues seamlessly to 'shown' + Vestibule unmounts afterward
      await page.evaluate(() => window.__introDebug.setProgress(0.91));
      await sleep(750);
      await page.screenshot({ path: path.join(OUT_DIR, 'hero-mid-reveal.png') });

      await page.evaluate(() => window.__introDebug.setProgress(1));
      const revealDoneWait = await page.waitForFunction(
        () => {
          const heroWrap = document.querySelector('section[aria-label="Movie showcase"]')?.parentElement;
          return heroWrap?.getAttribute('aria-hidden') === 'false';
        },
        undefined,
        { timeout: 5000 },
      );
      void revealDoneWait;
      await sleep(300);
      await page.screenshot({ path: path.join(OUT_DIR, 'hero-shown.png') });

      const activeBtnText = await page.evaluate(() => document.activeElement?.textContent?.trim());
      if (activeBtnText !== 'Choose Seats') {
        throw new Error(`Expected focus on "Choose Seats" after reveal, got "${activeBtnText}"`);
      }

      const vestVisible = await page.evaluate(
        () => window.__introDebug.sceneChildrenVisible.vestibule,
      );
      if (vestVisible) {
        throw new Error('Expected Vestibule unmounted after hero reveal completion');
      }

      report.push(
        'PASS [Part 2]: threshold 0.90 trigger, <0.80 hysteresis reset, seamless cross-1.0 reveal, focus="Choose Seats", Vestibule disposed',
      );
      await ctx.close();
    }

    // =========================================================================
    // PART 3: Multi-State White-Flash Soak & Stress Check (Prod)
    // =========================================================================
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await ctx.newPage();
      page.on('console', (m) => {
        if (m.type() === 'error') consoleErrors.push(`[Part3] ${m.text()}`);
      });
      page.on('pageerror', (e) => consoleErrors.push(`[Part3] ${String(e)}`));

      await page.goto(`${BASE_URL}/?debug=1&intro=0`, { waitUntil: 'domcontentloaded' });
      await page
        .locator('button:has-text("Choose Seats")')
        .waitFor({ state: 'visible', timeout: 25000 });
      await page.evaluate(() => window.__flash.reset());

      const soakStart = performance.now();

      // 1. LOBBY idle drift + showtime switching
      await sleep(2500);

      // 2. Enter MAP
      await page.locator('button:has-text("Choose Seats")').click();
      await page.waitForFunction(
        () => window.__introDebug?.appState === 'MAP',
        undefined,
        { timeout: 6000 },
      );
      await sleep(1600);

      // 3. Pointer hover sweep across seats + drag orbit + wheel zoom
      for (let x = 340; x <= 940; x += 75) {
        await page.mouse.move(x, 420);
        await sleep(60);
      }
      await page.mouse.move(640, 420);
      await page.mouse.down();
      await page.mouse.move(760, 380, { steps: 10 });
      await page.mouse.up();
      await page.mouse.wheel(0, -180);
      await sleep(400);
      await page.mouse.wheel(0, 180);
      await sleep(400);

      // 4. Enter SEAT_POV via DebugOverlay & test head-look drag + Prev/Next
      await page.locator('[aria-label="Performance debug overlay"] button:has-text("E8")').click();
      await page.waitForFunction(
        () => window.__introDebug?.appState === 'SEAT_POV',
        undefined,
        { timeout: 6000 },
      );
      await sleep(2400);
      await page.mouse.move(640, 360);
      await page.mouse.down();
      await page.mouse.move(540, 330, { steps: 10 });
      await page.mouse.up();
      await page.locator('button[aria-label="Next seat"]').click();
      await sleep(900);

      // 5. Switch 2D Chart <-> 3D Hall twice
      await page.locator('button:has-text("2D Chart")').first().click();
      await sleep(600);
      await page.locator('button:has-text("3D Hall")').first().click();
      await sleep(600);

      // 6. Switch quality tiers high -> medium -> low -> high & resize viewport repeatedly
      for (const tier of ['medium', 'low', 'high']) {
        await page
          .locator(`[aria-label="Performance debug overlay"] button:has-text("${tier}")`)
          .click();
        await sleep(350);
      }
      for (const vp of [
        { width: 960, height: 640 },
        { width: 1440, height: 900 },
        { width: 1280, height: 720 },
      ]) {
        await page.setViewportSize(vp);
        await sleep(350);
      }

      // 7. Return to LOBBY and hold for steady video/canvas playback (~4s)
      await page.locator('[aria-label="Performance debug overlay"] button:has-text("LOBBY")').click();
      await sleep(4000);

      const soakEnd = performance.now();
      const flashStats = await page.evaluate(() => ({
        incidentCount: window.__flash.incidentCount,
        nonFiniteWarnings: window.__flash.nonFiniteWarnings,
        lastIncident: window.__flash.lastIncident,
        renderStats: window.__introDebug?.renderStats,
        bufferLen: window.__flash.getBuffer().length,
      }));

      if (flashStats.incidentCount > 0) {
        throw new Error(
          `White-flash incident recorded in soak: ${JSON.stringify(flashStats.lastIncident)}`,
        );
      }
      if (flashStats.nonFiniteWarnings > 0) {
        throw new Error(`Non-finite warnings detected: ${flashStats.nonFiniteWarnings}`);
      }

      report.push(
        `PASS [Part 3]: soak=${((soakEnd - soakStart) / 1000).toFixed(1)}s, flashIncidents=0, nonFiniteWarnings=0, geometries=${flashStats.renderStats?.geometries}, textures=${flashStats.renderStats?.textures}`,
      );
      await ctx.close();
    }

    if (consoleErrors.length > 0 || httpErrors.length > 0) {
      throw new Error(
        `Console/HTTP errors:\n${[...consoleErrors, ...httpErrors].join('\n')}`,
      );
    }

    console.log('\n=== BATCH 1 VERIFICATION REPORT (PRODUCTION BUILD) ===');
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
  console.error('\n=== VERIFY-BATCH1 FAILED ===');
  console.error(err);
  process.exit(1);
});
