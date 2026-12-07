/**
 * Test-side failure diagnostics (no effect on passing tests).
 *
 * Why: a few CI failures after a (mock) login showed no signed-in UI, and CI kept
 * no trace or screenshot, so the page state at the failure was unknown (full-page
 * loading, in-shell error, signed-out shell, …). This records, for the test's own
 * page only and without extra requests:
 *   - each /api/* and /auth/* response the page already made: method, PATH ONLY
 *     (no query string), status, ms since the test started;
 *   - request failures on those paths (failure text from the browser);
 * and, only if the test failed, a snapshot of fixed app-state markers (booleans
 * and the current question title / pathname). No bodies, cookies, tokens,
 * headers, query strings or free page text. Output is bounded and printed once.
 */
import type { Page, Request, Response } from "@playwright/test";

export type NetEntry = { t: number; m: string; p: string; s: number | string };

const MAX_ENTRIES = 40;
const TRACKED = /^\/(api|auth)\//;

export function trackedPath(url: string): string | null {
  try {
    const p = new URL(url).pathname;
    return TRACKED.test(p) ? p : null;
  } catch {
    return null;
  }
}

/** Start recording the page's own API/auth responses and failures. */
export function recordPageNetwork(page: Page, startedAt: number) {
  const entries: NetEntry[] = [];
  const push = (e: NetEntry) => {
    entries.push(e);
    if (entries.length > MAX_ENTRIES) entries.shift();
  };
  page.on("response", (r: Response) => {
    const p = trackedPath(r.url());
    if (p) push({ t: Date.now() - startedAt, m: r.request().method(), p, s: r.status() });
  });
  page.on("requestfailed", (r: Request) => {
    const p = trackedPath(r.url());
    if (p) push({ t: Date.now() - startedAt, m: r.method(), p, s: `failed:${String(r.failure()?.errorText || "unknown").slice(0, 60)}` });
  });
  return entries;
}

export type ObservedState = {
  path: string;
  fullPageLoading: boolean;
  fullPageError: boolean;
  shell: boolean;
  questionTitle: string | null;
  inShellLoading: boolean;
  inShellError: boolean;
  loginButton: boolean;
  accountButton: boolean;
  stanceChooser: boolean;
  infoPage: boolean;
};

/** Fixed app-state markers only (runs in the page). */
export async function observeAppState(page: Page): Promise<ObservedState | { unavailable: string }> {
  try {
    return await page.evaluate(() => {
      const has = (sel: string) => Boolean(document.querySelector(sel));
      // Fixed marker strings only (full-page screens have no other hook);
      // the text itself is never reported.
      const bodyText = document.body?.innerText || "";
      const shell = has(".appHeader");
      const title = document.querySelector(".galaxyHeaderNav__current")?.textContent?.trim() || null;
      return {
        path: location.pathname,
        fullPageLoading: !shell && bodyText.includes("Loading data…"),
        fullPageError: !shell && bodyText.includes("Temporarily unavailable"),
        shell,
        questionTitle: title ? title.slice(0, 40) : null,
        inShellLoading: has("[data-testid='galaxy-loading']"),
        inShellError: has(".galaxyLoadState--error"),
        loginButton: Array.from(document.querySelectorAll("button")).some((b) => /^\s*Login with/.test(b.textContent || "")),
        accountButton: has('[aria-label^="Account menu for"]'),
        stanceChooser: has(".stanceChoiceOverlay"),
        infoPage: has(".infoPagesPanel"),
      };
    });
  } catch (err) {
    return { unavailable: String((err as Error)?.message || err).split("\n")[0]!.slice(0, 120) };
  }
}

export function formatFailureDiagnostics(title: string, state: unknown, net: NetEntry[]): string {
  const lines = [
    `[e2e failure diagnostics] ${title}`,
    `  observed: ${JSON.stringify(state)}`,
    `  last ${net.length} api/auth responses (ms, method, path, status):`,
    ...net.map((e) => `    ${e.t} ${e.m} ${e.p} ${e.s}`),
  ];
  return lines.join("\n");
}
