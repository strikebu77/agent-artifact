import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from 'playwright-core';
import { directory, fixture, ok } from '../tests/helpers.ts';

const browsers = { chromium, firefox, webkit };
const folder = await directory();
try {
  const root = await fixture(folder, true);
  const out = join(folder, 'offline.html');
  await ok(['export', root, '--format', 'html', '--out', out]);
  for (const name of (Bun.env.ARTIFACT_TEST_BROWSERS ?? 'chromium,firefox,webkit').split(',')) {
    const launcher = browsers[name as keyof typeof browsers];
    if (!launcher) throw new Error(`Unknown browser: ${name}`);
    const browser = await launcher.launch({ executablePath: Bun.env.ARTIFACT_TEST_BROWSER_PATH });
    try {
      const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
      const errors: string[] = [];
      const remote: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (/^https?:/.test(request.url())) remote.push(request.url());
      });
      await page.goto(pathToFileURL(out).href);
      assert.equal(await page.locator('h1').textContent(), 'Export review');
      await page.locator('artifact-mermaid [data-diagram] svg').waitFor({ timeout: 15000 });
      assert.equal(await page.locator('artifact-mermaid pre').isHidden(), true);
      await page.locator('artifact-video button').click();
      await page.waitForFunction(() => Math.abs(document.querySelector('video')!.currentTime - 0.5) < 0.1);
      assert.equal(await page.locator('artifact-compare input').isVisible(), true);
      await page.locator('artifact-compare input').fill('25');
      assert.equal(
        await page
          .locator('artifact-compare')
          .evaluate((node) => (node as HTMLElement).style.getPropertyValue('--split')),
        '25%',
      );
      assert.equal(
        await page
          .locator('img')
          .first()
          .evaluate((node) => (node as HTMLImageElement).naturalWidth),
        360,
      );
      assert.deepEqual(remote, []);
      assert.deepEqual(errors, []);
      console.log(`${name}: offline export passed`);
    } finally {
      await browser.close();
    }
  }
} finally {
  await rm(folder, { recursive: true, force: true });
}
