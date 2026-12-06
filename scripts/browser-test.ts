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
  await ok(
    ['add', root, 'mermaid', '--id', 'invalid-diagram', '--input', '-'],
    'This is not a Mermaid diagram.',
  );
  const out = join(folder, 'offline.html');
  await ok(['export', root, '--format', 'html', '--out', out]);
  for (const name of (Bun.env.ARTIFACT_TEST_BROWSERS ?? 'chromium,firefox,webkit').split(',')) {
    const launcher = browsers[name as keyof typeof browsers];
    if (!launcher) throw new Error(`Unknown browser: ${name}`);
    const browser = await launcher.launch({ executablePath: Bun.env.ARTIFACT_TEST_BROWSER_PATH });
    try {
      const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } });
      page.setDefaultTimeout(15000);
      const errors: string[] = [];
      const remote: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('request', (request) => {
        if (/^https?:/.test(request.url())) remote.push(request.url());
      });
      // Exercise both copy paths without relying on the host clipboard or file URL permissions.
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          value: {
            async writeText(text: string) {
              const copied = document.documentElement.dataset;
              if (copied.clipboardText !== undefined) throw new DOMException('Denied', 'NotAllowedError');
              copied.clipboardText = text;
            },
          },
        });
        document.execCommand = (command) => {
          const field = document.activeElement;
          if (command !== 'copy' || !(field instanceof HTMLTextAreaElement)) return false;
          document.documentElement.dataset.fallbackText = field.value.slice(
            field.selectionStart,
            field.selectionEnd,
          );
          return true;
        };
      });
      await page.goto(pathToFileURL(out).href);
      assert.equal(await page.locator('h1').textContent(), 'Export review');
      const diagram = page.locator('[id="node:diagram"]');
      await diagram.locator('[data-diagram] svg').waitFor();
      assert.equal(await diagram.locator('pre').isHidden(), true);
      const invalid = page.locator('[id="node:invalid-diagram"]');
      await invalid.getByText(/^Unable to render diagram:/).waitFor();
      assert.equal(await invalid.locator('pre').isVisible(), true);
      await page.locator('artifact-video button').click();
      await page.waitForFunction(
        () =>
          Math.abs(document.querySelector('video')!.currentTime - 0.5) < 0.1 &&
          document.querySelector('artifact-video button')?.getAttribute('aria-current') === 'true',
        undefined,
        { timeout: 15000 },
      );
      await page.locator('video').evaluate((video) => {
        (video as HTMLVideoElement).currentTime = 1.25;
      });
      await page.locator('artifact-video button[aria-current="false"]').waitFor();
      const comparison = page.locator('artifact-compare');
      const before = comparison.getByRole('img', { name: 'Before' });
      const visibleImage = () =>
        before.evaluate((image) => {
          const box = image.getBoundingClientRect();
          return document
            .elementFromPoint(box.left + box.width * 0.4, box.top + box.height / 2)
            ?.getAttribute('alt');
        });
      await before.scrollIntoViewIfNeeded();
      assert.equal(await visibleImage(), 'Before');
      await comparison.getByRole('slider').fill('25');
      await before.scrollIntoViewIfNeeded();
      assert.equal(await visibleImage(), 'After');
      assert.equal(
        await page
          .locator('img')
          .first()
          .evaluate((node) => (node as HTMLImageElement).naturalWidth),
        360,
      );
      const copyButton = page.getByRole('button', { name: 'Copy code' });
      await copyButton.click();
      const copied = page.getByRole('button', { name: 'Copied' });
      await copied.waitFor();
      const expectedCode = 'const x = "</script><img src=x>";\nexport { x };';
      assert.equal(await page.locator('html').getAttribute('data-clipboard-text'), expectedCode);
      await copied.click();
      await page.locator('html[data-fallback-text]').waitFor();
      assert.equal(await page.locator('html').getAttribute('data-fallback-text'), expectedCode);
      assert.equal(await page.locator('artifact-code textarea').count(), 0);

      await page.getByRole('link', { name: 'src.ts:1 (after)', exact: true }).click();
      const target = page.locator(':target');
      await target.waitFor();
      assert.equal(await target.textContent(), '1');
      assert.match(
        await target.evaluate((node) => node.closest('.source-line')?.textContent ?? ''),
        /\+fast$/,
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
