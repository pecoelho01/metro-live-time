import type { Page, TestInfo } from "@playwright/test";

export interface LoadMetrics {
  largestContentfulPaintMs: number;
  cumulativeLayoutShift: number;
  longestTaskMs: number;
}

export interface FrameRateMetrics {
  averageFps: number;
  /** Frames que demoraram mais do que dois frames a 60 fps, percetíveis como engasgo. */
  droppedFrames: number;
}

const MOBILE_CPU_SLOWDOWN = 4;
// Valores do perfil "Fast 4G" das DevTools do Chrome.
const FAST_4G_NETWORK = { latency: 165, downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8 };
const DROPPED_FRAME_THRESHOLD_MS = 1000 / 30;

/**
 * Abre a página e espera pela rede parada antes de o teste medir: medir durante o carregamento falsearia o LCP,
 * o CLS e os frames por segundo.
 */
export async function openPageWhenIdle(page: Page, path: string) {
  await page.goto(path, { waitUntil: "networkidle" });
}

/** Regista LCP, CLS e long tasks desde o início do carregamento. Tem de ser chamado antes de page.goto. */
export async function observeLoadMetrics(page: Page) {
  await page.addInitScript(() => {
    const collected = { largestContentfulPaintMs: 0, cumulativeLayoutShift: 0, longestTaskMs: 0 };
    Object.assign(window, { e2ePerformance: collected });

    new PerformanceObserver((entries) => {
      entries.getEntries().forEach((entry) => { collected.largestContentfulPaintMs = entry.startTime; });
    }).observe({ type: "largest-contentful-paint", buffered: true });

    new PerformanceObserver((entries) => {
      entries.getEntries().forEach((entry) => {
        const layoutShift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean };
        if (!layoutShift.hadRecentInput) collected.cumulativeLayoutShift += layoutShift.value;
      });
    }).observe({ type: "layout-shift", buffered: true });

    new PerformanceObserver((entries) => {
      entries.getEntries().forEach((entry) => {
        collected.longestTaskMs = Math.max(collected.longestTaskMs, entry.duration);
      });
    }).observe({ type: "longtask", buffered: true });
  });
}

export async function readLoadMetrics(page: Page): Promise<LoadMetrics> {
  return page.evaluate(() => {
    const { e2ePerformance } = window as unknown as { e2ePerformance: LoadMetrics };
    return { ...e2ePerformance };
  });
}

/** Simula um telemóvel médio no projeto perf-mobile: CPU 4× mais lenta e rede 4G. */
export async function throttleLikeMobileDevice(page: Page, testInfo: TestInfo) {
  if (testInfo.project.name !== "perf-mobile") return;

  const devtoolsSession = await page.context().newCDPSession(page);
  await devtoolsSession.send("Emulation.setCPUThrottlingRate", { rate: MOBILE_CPU_SLOWDOWN });
  await devtoolsSession.send("Network.enable");
  await devtoolsSession.send("Network.emulateNetworkConditions", { offline: false, ...FAST_4G_NETWORK });
}

/** Conta os frames desenhados enquanto a ação corre, através de requestAnimationFrame. */
export async function measureFrameRate(page: Page, action: () => Promise<void>): Promise<FrameRateMetrics> {
  await page.evaluate(() => {
    const frameDurations: number[] = [];
    let previousFrameTime = performance.now();
    let isRecording = true;

    function recordFrame(frameTime: number) {
      frameDurations.push(frameTime - previousFrameTime);
      previousFrameTime = frameTime;
      if (isRecording) requestAnimationFrame(recordFrame);
    }

    requestAnimationFrame(recordFrame);
    Object.assign(window, {
      e2eFrames: frameDurations,
      e2eStopFrames: () => { isRecording = false; },
    });
  });

  await action();

  const frameDurations = await page.evaluate(() => {
    const recorder = window as unknown as { e2eFrames: number[]; e2eStopFrames: () => void };
    recorder.e2eStopFrames();
    return recorder.e2eFrames;
  });
  const totalDurationMs = frameDurations.reduce((total, duration) => total + duration, 0);

  return {
    averageFps: totalDurationMs > 0 ? (frameDurations.length * 1000) / totalDurationMs : 0,
    droppedFrames: frameDurations.filter((duration) => duration > DROPPED_FRAME_THRESHOLD_MS).length,
  };
}
