import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { directory, fixture, ok } from '../tests/helpers.ts';

async function waitFor(page: Bun.WebView, condition: string) {
  const deadline = performance.now() + 15_000;
  do {
    if (await page.evaluate<boolean>(condition)) return;
    await Bun.sleep(25);
  } while (performance.now() < deadline);
  assert.fail(`Timed out waiting for ${condition}`);
}

function stubClipboard() {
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
}

const folder = await directory();
try {
  const root = await fixture(folder, true);
  const browserPath = Bun.env.ARTIFACT_TEST_BROWSER_PATH ?? Bun.env.BUN_CHROME_PATH;
  if (browserPath) Bun.env.BUN_CHROME_PATH = browserPath;
  await ok(
    ['add', root, 'mermaid', '--id', 'diagram', '--input', '-'],
    'flowchart TD\n  A[Start] --> B[Export]',
  );
  await ok(
    ['add', root, 'mermaid', '--id', 'invalid-diagram', '--input', '-'],
    'This is not a Mermaid diagram.',
  );
  await ok(['add', root, 'mermaid', '--id', 'sequence', '--input', '-'], 'sequenceDiagram\n  A->>B: Export');
  const out = join(folder, 'offline.html');
  await ok(['export', root, '--format', 'html', '--out', out, '--max-size', '1048576']);
  const html = await Bun.file(out).text();
  assert.match(html, /<div data-diagram><svg\b[^>]*id="diagram-diagram"/);
  assert.match(html, /<div data-diagram><svg\b[^>]*id="diagram-sequence"/);
  assert.equal(html.includes('globalThis.mermaid'), false);

  const page = new Bun.WebView({
    backend: { type: 'chrome', path: browserPath, url: false },
    width: 390,
    height: 844,
  });
  try {
    const errors: string[] = [];
    const remote: string[] = [];
    await page.navigate('about:blank');
    const events: EventTarget = page;
    events.addEventListener('Network.requestWillBeSent', (event) => {
      const { data } = event as MessageEvent<{ request: { url: string } }>;
      if (/^https?:/.test(data.request.url)) remote.push(data.request.url);
    });
    events.addEventListener('Runtime.exceptionThrown', (event) => {
      const { data } = event as MessageEvent<{
        exceptionDetails: { text: string; exception?: { description?: string } };
      }>;
      errors.push(data.exceptionDetails.exception?.description ?? data.exceptionDetails.text);
    });
    await page.cdp('Network.enable');
    await page.cdp('Runtime.enable');
    await page.cdp('Network.emulateNetworkConditions', {
      offline: true,
      latency: 0,
      downloadThroughput: 0,
      uploadThroughput: 0,
    });
    const reportUrl = Bun.pathToFileURL(out).href;
    await page.cdp('Emulation.setScriptExecutionDisabled', { value: true });
    await page.navigate(reportUrl);
    await page.cdp('Emulation.setScriptExecutionDisabled', { value: false });
    const fallback = await page.evaluate(`(() => {
      const visible = (selector) => document.querySelector(selector)?.getClientRects().length > 0;
      return {
        compareRegistered: Boolean(customElements.get('artifact-compare')),
        title: document.querySelector('h1')?.textContent,
        contents: visible('.report-contents a[href="#node:evidence"]'),
        permalink: visible('[id="node:evidence"] > .section-heading .section-permalink'),
        before: visible('artifact-compare img[alt="Before"]'),
        after: visible('artifact-compare img[alt="After"]'),
        slider: visible('artifact-compare input[type="range"]'),
        video: visible('artifact-video video'),
        cueDisabled: document.querySelector('artifact-video button')?.disabled,
        copyButton: visible('artifact-code button'),
        code: visible('artifact-code pre'),
        mermaidSvg: visible('[id="node:diagram"] [data-diagram] > svg'),
        mermaidSource: visible('[id="node:diagram"] [data-diagram-source]'),
        invalidMermaidSource: visible('[id="node:invalid-diagram"] [data-diagram-source]'),
        invalidMermaidError: document.querySelector('[id="node:invalid-diagram"] [data-error]')
          ?.textContent.startsWith('Unable to render diagram:'),
      };
    })()`);
    assert.deepEqual(fallback, {
      compareRegistered: false,
      title: 'Export review',
      contents: true,
      permalink: true,
      before: true,
      after: true,
      slider: false,
      video: true,
      cueDisabled: true,
      copyButton: false,
      code: true,
      mermaidSvg: true,
      mermaidSource: false,
      invalidMermaidSource: true,
      invalidMermaidError: true,
    });
    await page.click('.report-contents a[href="#node:evidence"]');
    await waitFor(page, `document.querySelector(':target')?.id === 'node:evidence'`);

    // Exercise both copy paths without relying on the host clipboard or file URL permissions.
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${stubClipboard.toString()})()` });
    await page.navigate(reportUrl);

    assert.equal(await page.evaluate('navigator.onLine'), false);
    assert.equal(await page.evaluate(`document.querySelector('h1')?.textContent`), 'Export review');
    await page.click('artifact-video button');
    await waitFor(
      page,
      `Math.abs(document.querySelector('video').currentTime - 0.5) < 0.1 &&
        document.querySelector('artifact-video button').getAttribute('aria-current') === 'true'`,
    );
    await page.evaluate(`document.querySelector('video').currentTime = 1.25`);
    await waitFor(page, `document.querySelector('artifact-video button[aria-current="false"]') !== null`);

    const before = 'artifact-compare img[alt="Before"]';
    const visibleImage = () =>
      page.evaluate(`(() => {
        const box = document.querySelector(${JSON.stringify(before)}).getBoundingClientRect();
        return document.elementFromPoint(box.left + box.width * 0.4, box.top + box.height / 2)?.getAttribute('alt');
      })()`);
    await page.scrollTo(before);
    assert.equal(await visibleImage(), 'Before');
    await page.evaluate(`(() => {
      const slider = document.querySelector('artifact-compare input[type="range"]');
      slider.value = '25';
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await page.scrollTo(before);
    assert.equal(await visibleImage(), 'After');
    assert.equal(await page.evaluate(`document.querySelector('img')?.naturalWidth`), 360);

    const copyButton = 'artifact-code button';
    assert.equal(await page.evaluate(`document.querySelector('${copyButton}')?.textContent`), 'Copy code');
    await page.click(copyButton);
    await waitFor(page, `document.querySelector('${copyButton}').textContent === 'Copied'`);
    const expectedCode = 'const x = "</script><img src=x>";\nexport { x };';
    assert.equal(await page.evaluate('document.documentElement.dataset.clipboardText'), expectedCode);
    await page.click(copyButton);
    await waitFor(page, `document.documentElement.hasAttribute('data-fallback-text')`);
    assert.equal(await page.evaluate('document.documentElement.dataset.fallbackText'), expectedCode);
    assert.equal(await page.evaluate(`document.querySelectorAll('artifact-code textarea').length`), 0);

    const reference = 'a[href^="#diff:patch:after:"]';
    assert.equal(
      await page.evaluate(`document.querySelector('${reference}')?.textContent`),
      'src.ts:1 (after)',
    );
    await page.scrollTo(reference);
    await page.click(reference);
    await waitFor(page, `document.querySelector(':target')?.id.startsWith('diff:patch:after:')`);
    assert.equal(await page.evaluate(`document.querySelector(':target')?.textContent`), '1');
    assert.match(
      await page.evaluate<string>(`document.querySelector(':target').closest('.source-line').textContent`),
      /\+fast$/,
    );

    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    console.log('Chromium offline export passed');
  } finally {
    page.close();
  }
} finally {
  await rm(folder, { recursive: true, force: true });
}
