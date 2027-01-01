import { chromium } from 'playwright-core';
import type { DocumentInput } from './builder';
import { Failure } from './profile';
import { compile } from './assets';

// Cache application code only. Every job receives an isolated, offline browser.
let assets: ReturnType<typeof compile> | undefined;
export async function renderPdf(input: DocumentInput): Promise<Buffer> {
  const { js, css } = await (assets ??= compile().catch(error => { assets = undefined; throw error; }));
  const browser = await chromium.launch({
    headless: true, timeout: 15000,
    channel: process.env.CV_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined),
  });
  const timeout = setTimeout(() => void browser.close().catch(() => {}), 30000);
  try {
    const page = await browser.newPage({
      viewport: { width: 816, height: 1056 }, offline: true, serviceWorkers: 'block',
    });
    await page.route('**/*', route => route.abort());
    await page.emulateMedia({ media: 'print' });
    await page.setContent('<!doctype html><meta charset="utf-8"><title>Application</title><div id="root"></div>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    // Playwright serializes the data separately from executable source.
    const fits = await page.evaluate(data => {
      const app = window as unknown as { CvPrint: { mount(input: DocumentInput): Promise<boolean> } };
      return app.CvPrint.mount(data);
    }, input);
    if (!fits) throw new Failure(422, 'cover_too_long');
    await page.waitForFunction(() => document.querySelectorAll('[data-page]').length >= 2, null, { timeout: 5000 });
    return await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true });
  } finally {
    clearTimeout(timeout);
    await browser.close();
  }
}
