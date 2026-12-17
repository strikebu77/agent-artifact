import { strict as assert } from 'node:assert';
import { join } from 'node:path';
import { rm } from 'node:fs/promises';
import { artifactCli, directory, fixture } from '../tests/helpers.ts';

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
      writeText(text: string) {
        const copied = document.documentElement.dataset;
        if (copied.clipboardText !== undefined)
          return Promise.reject(new DOMException('Denied', 'NotAllowedError'));
        copied.clipboardText = text;
        return Promise.resolve();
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

async function checkZoom(page: Bun.WebView, selector: string) {
  assert.deepEqual(
    await page.evaluate(`(() => {
      const viewport = document.querySelector(${JSON.stringify(selector)});
      const frame = viewport.firstElementChild;
      const start = frame.getBoundingClientRect();
      const clientX = Math.round(start.left + start.width * 0.3);
      const clientY = Math.round(start.top + start.height / 2);
      const wheel = (deltaY, ctrlKey = false) => viewport.dispatchEvent(
        new WheelEvent('wheel', { clientX, clientY, deltaY, ctrlKey, cancelable: true })
      );
      wheel(-120);
      const zoom = frame.getBoundingClientRect();
      wheel(-60, true);
      const pinch = frame.getBoundingClientRect();
      const scroll = wheel(5) && frame.clientWidth === Math.round(pinch.width);
      return {
        larger: zoom.width > start.width && pinch.width > zoom.width,
        anchored: Math.abs(pinch.left + pinch.width * 0.3 - clientX) < 2,
        scroll,
      };
    })()`),
    { larger: true, anchored: true, scroll: true },
  );
}

async function checkImageViewer(page: Bun.WebView) {
  assert.deepEqual(
    await page.evaluate(`(() => {
      const figure = document.getElementById('node:screen');
      const toggle = figure.querySelector('input[type=checkbox]');
      toggle.click();
      figure.querySelector('img').click();
      const dialog = document.querySelector('dialog[open]');
      const checkbox = dialog.querySelector('input[type=checkbox]');
      const overlay = dialog.querySelector('.annotation-overlay');
      const hidden = !checkbox.checked && overlay.hasAttribute('hidden');
      checkbox.click();
      const mark = overlay.querySelector('[data-note]');
      mark.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      const row = dialog.querySelector('.annotation-list li');
      const image = dialog.querySelector('.image-viewport').getBoundingClientRect();
      const list = dialog.querySelector('.annotation-list').getBoundingClientRect();
      const toggleBox = checkbox.getBoundingClientRect();
      const close = dialog.querySelector('button').getBoundingClientRect();
      return {
        hidden,
        synced: toggle.checked && !document.querySelector('.annotation-overlay[hidden]'),
        focus: document.activeElement === row && mark.classList.contains('highlight'),
        unique: document.querySelectorAll('[id="node:arrow"]').length,
        sidebar: image.right <= list.left && image.width > list.width * 2,
        aligned: toggleBox.left === list.left && close.right === list.right &&
          toggleBox.top + toggleBox.bottom === close.top + close.bottom,
        buttons: [...dialog.querySelectorAll('button')].map(button => {
          const icon = button.querySelector('svg[aria-hidden="true"]').getBoundingClientRect();
          const box = button.getBoundingClientRect();
          return {
            label: button.getAttribute('aria-label'),
            text: button.textContent,
            square: box.width === box.height && box.width === 44,
            centered: icon.left + icon.right === box.left + box.right && icon.top + icon.bottom === box.top + box.bottom,
          };
        }),
      };
    })()`),
    {
      hidden: true,
      synced: true,
      focus: true,
      unique: 1,
      sidebar: true,
      aligned: true,
      buttons: [{ label: 'Close', text: '', square: true, centered: true }],
    },
  );
  await checkZoom(page, 'dialog .image-viewport');
  const left = "document.querySelector('dialog .image-viewport').scrollLeft";
  const before = await page.evaluate<number>(left);
  const mouse = (type: string, x: number, y: number) =>
    page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  await mouse('mousePressed', 450, 320);
  await mouse('mouseMoved', 390, 320);
  await mouse('mouseReleased', 390, 320);
  assert.ok((await page.evaluate<number>(left)) > before);
  await mouse('mousePressed', 2, 2);
  await mouse('mouseReleased', 2, 2);
  await waitFor(page, "!document.querySelector('dialog')");
}

async function checkComparison(page: Bun.WebView) {
  const selector = 'artifact-compare .compare-viewport';
  const position = "document.querySelector('[data-compare-slider]').valueAsNumber";
  const scroll = "document.querySelector('.compare-viewport').scrollLeft";
  const { left, width, y } = await page.evaluate<{ left: number; width: number; y: number }>(`(() => {
    const viewport = document.querySelector('.compare-viewport');
    viewport.scrollIntoView({block: 'center'});
    const { left, width, top, height } = viewport.getBoundingClientRect();
    return { left, width, y: top + height / 2 };
  })()`);
  const drag = async (from: number, to: number) => {
    const mouse = (type: string, fraction: number) =>
      page.cdp('Input.dispatchMouseEvent', {
        type,
        x: left + width * fraction,
        y,
        button: 'left',
        clickCount: 1,
      });
    await mouse('mousePressed', from);
    await mouse('mouseMoved', to);
    await mouse('mouseReleased', to);
  };
  await drag(0.25, 0.5);
  assert.equal(await page.evaluate(position), 50);
  await checkZoom(page, selector);
  const initial = await page.evaluate<number>(scroll);
  await drag(0.8, 0.7);
  const panned = await page.evaluate<number>(scroll);
  assert.ok(panned > initial);
  assert.equal(await page.evaluate(position), 50);
  await drag(0.5, 0.35);
  assert.equal(await page.evaluate(position), 35);
  assert.equal(await page.evaluate(scroll), panned);
  await page.press('ArrowRight');
  assert.equal(await page.evaluate(position), 36);
  assert.deepEqual(
    await page.evaluate(`(() => {
      const compare = document.querySelector('artifact-compare');
      const toggle = compare.querySelector(':scope > .checkbox input[type=checkbox]');
      const slider = compare.querySelector('[data-compare-slider]');
      const images = compare.querySelectorAll('img');
      toggle.click();
      const hidden = !slider.getClientRects().length;
      const blend = getComputedStyle(images[1].parentElement).mixBlendMode;
      const width = images[0].clientWidth;
      const viewport = compare.querySelector('.compare-viewport');
      viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }));
      const synced = images[0].clientWidth > width && images[0].clientWidth === images[1].clientWidth;
      toggle.click();
      const restored = slider.value === '36' && !!slider.getClientRects().length && images[0].clientWidth > width;
      toggle.click();
      compare.querySelector('.compare-captions figure').dispatchEvent(new CustomEvent('artifact-reveal'));
      viewport.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }));
      return {
        label: toggle.labels[0].textContent,
        buttons: compare.querySelectorAll('button').length,
        hidden, blend, synced, restored,
        revealed: !toggle.checked && slider.value === '100' && !!slider.getClientRects().length,
        reset: images[0].clientWidth === viewport.clientWidth && !viewport.scrollLeft,
      };
    })()`),
    {
      label: 'Difference (0%)',
      buttons: 0,
      hidden: true,
      blend: 'difference',
      synced: true,
      restored: true,
      revealed: true,
      reset: true,
    },
  );
}

async function checkRussianDemo(page: Bun.WebView) {
  await page.cdp('Emulation.clearDeviceMetricsOverride');
  await page.navigate(new URL('../demo/artifact.html', import.meta.url).href);
  assert.deepEqual(
    await page.evaluate(`(() => {
      const get = selector => document.querySelector(selector);
      const status = get('select[aria-label="Фильтр по статусу"]');
      status.value = 'fixed';
      status.dispatchEvent(new Event('change', { bubbles: true }));
      get('[data-table] th:nth-child(3) button').click();
      return {
        lang: document.documentElement.lang,
        contents: get('.report-contents button').textContent,
        progress: get('.reading-progress').getAttribute('aria-label'),
        comparison: get('artifact-compare > .checkbox input[type=checkbox]').labels[0].textContent,
        annotations: get('figcaption input[type=checkbox]').labels[0].textContent,
        diff: !!get('.diff-file[open] summary') && !get('.diff-file button'),
        search: !!get('[data-table] input'),
        repeated: [...document.querySelectorAll('img[data-media-ref]')].filter(image =>
          image.src === document.getElementById(image.dataset.mediaRef).src && image.src.startsWith('data:image/webp;')
        ).length,
        status: status.selectedOptions[0].textContent,
        findings: get('.finding-filters output').textContent,
        first: get('[data-table] tbody td:nth-child(3)').textContent,
        stages: ['frames', 'compare-states', 'sequence'].every(id =>
          document.getElementById('node:' + id).getClientRects().length > 0
        ),
        fits: document.documentElement.scrollWidth <= innerWidth,
      };
    })()`),
    {
      lang: 'ru',
      contents: 'Содержание',
      progress: 'Прогресс чтения',
      comparison: 'Разница (15,82\u00a0%)',
      annotations: 'Аннотации',
      diff: true,
      search: false,
      repeated: 3,
      status: 'Исправлено',
      findings: '1 / 5',
      first: '2,0 с',
      stages: true,
      fits: true,
    },
  );
  await checkZoom(page, '[id="node:compare-states"] .compare-viewport');
  assert.equal(
    await page.evaluate(`(() => {
      const pair = document.getElementById('node:compare-states');
      const [first, second] = pair.querySelectorAll('.compare-viewport');
      const synced = first.scrollWidth === second.scrollWidth && first.scrollWidth > first.clientWidth &&
        first.scrollLeft > 0 && first.scrollLeft === second.scrollLeft;
      second.scrollTo(0, 0);
      return synced && !pair.querySelector('[data-compare-slider], :scope > .checkbox, .compare-viewport figcaption');
    })()`),
    true,
  );
  await waitFor(
    page,
    `[...document.querySelectorAll('[id="node:compare-states"] .compare-viewport')]
    .every(view => !view.scrollLeft && !view.scrollTop)`,
  );
  await page.evaluate("document.querySelector('[data-copy-code]').click()");
  await waitFor(page, "document.querySelector('[data-copy-code]').textContent === 'Скопировано'");
}

const folder = await directory();
const { ok, add } = artifactCli(folder);
try {
  const artifactId = await fixture(folder, true);
  await add(artifactId, 'table', 'evidence', 'sample-table', {
    title: 'Numbers',
    columns: [{ label: 'Value', kind: 'number' }],
    rows: [[10], [2], [null], [3], [4], [5], [6], [7], [8], [9]],
  });
  await add(artifactId, 'section', undefined, 'notes', { title: 'Notes' });
  await add(artifactId, 'table', 'notes', 'short-table', {
    title: 'Small table',
    columns: [{ label: 'Value', kind: 'number' }],
    rows: Array.from({ length: 9 }, (_, i) => [9 - i]),
  });
  await add(artifactId, 'findings', 'notes', 'long-review');
  for (const status of ['fixed', 'accepted', 'open']) {
    await add(artifactId, 'finding', 'long-review', 'task-' + status, {
      status,
      title: status,
      description: 'Review the revised export.',
    });
  }
  await add(artifactId, 'text', 'notes', 'note', {
    text: 'Follow up on the remaining issues.',
  });
  await add(artifactId, 'details', 'evidence', 'closed', { title: 'More' });
  await add(artifactId, 'details', 'closed', 'nested', { title: 'Evidence' });
  await add(artifactId, 'text', 'nested', 'inside', { text: 'Target' });
  await add(artifactId, 'gallery', 'evidence', 'gallery', { title: 'Gallery' });
  for (const id of ['first', 'last'])
    await add(artifactId, 'image', 'gallery', id, { asset: 'screen-file', alt: id });
  await add(artifactId, 'cue', 'movie', 'opening-cue', {
    startMs: 0,
    endMs: 250,
    description: 'Opening frame',
  });
  await add(artifactId, 'finding', 'review', 'follow-up', {
    severity: 'low',
    status: 'fixed',
    title: 'Follow-up',
    description: 'Review the revised export.',
  });
  await add(artifactId, 'list', 'evidence', 'checks', { title: 'Checks' });
  await add(artifactId, 'item', 'checks', 'check-export', { text: 'Open the **HTML** export.' });
  const mixedSource = '/* Фрагмент\r\n с комментарием */\n\nconst x = "A&B";  \r\n';
  await add(artifactId, 'code', 'evidence', 'mixed-source', {
    source: mixedSource,
    language: 'ts',
    firstLine: 20,
    highlights: [{ line: 21 }],
    comments: [
      { line: 20, text: 'Review note' },
      { line: 23, text: 'Another note' },
    ],
  });
  await add(artifactId, 'video', 'evidence', 'duplicate-video', { asset: 'video-file' });
  const browserPath = Bun.env.ARTIFACT_TEST_BROWSER_PATH ?? Bun.env.BUN_CHROME_PATH;
  if (browserPath) Bun.env.BUN_CHROME_PATH = browserPath;
  await ok(
    ['add', artifactId, 'mermaid', '--parent', 'evidence', '--id', 'diagram', '--input', '-'],
    'flowchart TD\n  A[Start] --> B[Export]',
  );
  await ok(
    ['add', artifactId, 'mermaid', '--parent', 'evidence', '--id', 'invalid-diagram', '--input', '-'],
    'This is not a Mermaid diagram.',
  );
  await ok(
    ['add', artifactId, 'mermaid', '--parent', 'evidence', '--id', 'sequence', '--input', '-'],
    'sequenceDiagram\n  A->>B: Export',
  );
  const out = join(folder, 'offline.html');
  await ok(['export', artifactId, '--format', 'html', '--out', out, '--max-size', '1048576']);
  const html = await Bun.file(out).text();
  assert.match(html, /<div data-diagram><svg\b[^>]*id="diagram-diagram"/);
  assert.match(html, /<div data-diagram><svg\b[^>]*id="diagram-sequence"/);
  assert.equal(html.includes('globalThis.mermaid'), false);
  assert.ok(html.includes('data-difference>Difference (0%)</label>'));
  assert.ok(!html.includes('getImageData('));
  assert.equal(html.match(/data:video\/webm;base64,/g)?.length, 1);
  assert.equal(html.match(/data:image\/webp;base64,/g)?.length, 1);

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
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(${stubClipboard.toString()})()` });
    await page.navigate(reportUrl);
    assert.deepEqual(
      await page.evaluate(`(() => ({
      diagram: !!document.querySelector('[id="node:diagram"] [data-diagram] > svg'),
      source: !!document.querySelector('[id="node:diagram"] [data-diagram-source]'),
      invalidSource: document.querySelector('[id="node:invalid-diagram"] [data-diagram-source]')?.textContent,
      error: document.querySelector('[id="node:invalid-diagram"] [data-error]')?.textContent.startsWith('Unable to render diagram:'),
    }))()`),
      { diagram: true, source: false, invalidSource: 'This is not a Mermaid diagram.', error: true },
    );
    await page.evaluate(`document.getElementById('node:evidence').addEventListener('artifact-reveal',
      () => document.body.dataset.revealed = 'yes', {once:true})`);
    await page.click('.report-contents a[href="#node:evidence"]');
    await waitFor(
      page,
      `document.querySelector(':target')?.id === 'node:evidence' && document.body.dataset.revealed === 'yes'`,
    );
    await page.scrollTo('h1 .section-permalink');
    const titlePoint = await page.evaluate<{ x: number; y: number }>(`(() => {
      const {left,top,width,height} = document.querySelector('h1 .section-permalink').getBoundingClientRect();
      return {x:left+width/2,y:top+height/2};
    })()`);
    for (const type of ['mousePressed', 'mouseReleased']) {
      await page.cdp('Input.dispatchMouseEvent', { type, ...titlePoint, button: 'left', clickCount: 1 });
    }
    await waitFor(page, `document.querySelector(':target')?.id === 'node:root'`);

    assert.equal(await page.evaluate('navigator.onLine'), false);
    assert.equal(await page.evaluate(`document.querySelector('h1')?.textContent`), 'Export review');
    const reportIconLayout = `(() => {
      const row = document.querySelector('.report-header > .section-heading');
      const icon = row.querySelector('.report-icon');
      const heading = row.querySelector('h1');
      const { width, height, left, right, top } = icon.getBoundingClientRect();
      const title = heading.getBoundingClientRect();
      const lineHeight = parseFloat(getComputedStyle(heading).lineHeight);
      const { justifyContent, columnGap } = getComputedStyle(row);
      return {
        width,
        height,
        lineHeight,
        justifyContent,
        columnGap,
        hasMinimumGap: left - title.right >= parseFloat(columnGap),
        atRowEnd: right === row.getBoundingClientRect().right,
        alignedToTop: top === title.top,
        titleWraps: title.height > lineHeight,
      };
    })()`;
    const mobileIconLayout = {
      width: 44,
      height: 44,
      lineHeight: 44,
      justifyContent: 'space-between',
      columnGap: '16px',
      hasMinimumGap: true,
      atRowEnd: true,
      alignedToTop: true,
      titleWraps: false,
    };
    assert.deepEqual(await page.evaluate(reportIconLayout), mobileIconLayout);
    await page.cdp('Emulation.setEmulatedMedia', {
      features: [
        { name: 'prefers-color-scheme', value: 'dark' },
        { name: 'prefers-reduced-motion', value: 'reduce' },
      ],
    });
    assert.deepEqual(
      await page.evaluate(`document.fonts.ready.then(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      const plot = document.querySelector('.chart-plot');
      return {
        fonts: [style('body').fontFamily, style('pre').fontFamily],
        canvas: style('html').backgroundColor,
        heading: style('h1').fontSize,
        sectionHeading: style('main > section h2').fontSize,
        body: style('main p').fontSize,
        code: style('artifact-code pre code').fontSize,
        diff: style('[id="node:patch"] pre code').fontSize,
        caption: style('figcaption').fontSize,
        annotation: style('.annotation-list li').fontSize,
        annotationLabel: style('.annotation-list .report-list-label').fontSize,
        firstAnnotationLabel: document.querySelector('.annotation-list .report-list-label').textContent,
        cueLabel: style('.video-cues .report-list-label').fontSize,
        findingsLabels: Array.from(document.querySelectorAll('[id="node:review"] .findings-list .report-list-label'), (item) =>
          [item.textContent, getComputedStyle(item).fontSize]),
        findingsGap: style('.findings-list').columnGap,
        findingPadding: style('.findings-list > li').paddingBlock,
        unorderedList: {
          marker: document.querySelector('[id="node:checks"] ul .report-list-label').textContent,
          bodySize: style('[id="node:checks"] .report-list-content').fontSize,
          gap: style('[id="node:checks"] ul').columnGap,
          padding: style('[id="node:checks"] li').paddingBlock,
        },
        contentsBorders: [style('.report-contents').borderBlockStartWidth, style('.report-contents').borderBlockEndWidth],
        headerGaps: [style('.report-contents').marginBlockStart, style('.report-contents + *').marginBlockStart],
        sectionDivider: style('main > section').borderTopStyle,
        findingDividers: Array.from(document.querySelectorAll('[id="node:review"] .findings-list > li'), (item) =>
          getComputedStyle(item).borderBlockStartWidth),
        control: style('artifact-video button').minHeight,
        motion: style('a').transitionDuration,
        chartSurface: style('.chart-plot svg > rect').fill,
        chartScrolls: plot.scrollWidth > plot.clientWidth,
        pageScrollsHorizontally: document.documentElement.scrollWidth > window.innerWidth,
      };
    })`),
      {
        fonts: ['system-ui, sans-serif', 'ui-monospace, monospace'],
        canvas: 'rgb(16, 16, 16)',
        heading: '44px',
        sectionHeading: '32px',
        body: '20px',
        code: '16px',
        diff: '16px',
        caption: '16px',
        annotation: '20px',
        annotationLabel: '16px',
        firstAnnotationLabel: '1',
        cueLabel: '16px',
        findingsLabels: [
          ['1', '16px'],
          ['2', '16px'],
        ],
        findingsGap: '12px',
        findingPadding: '8px',
        unorderedList: { marker: '•', bodySize: '20px', gap: '12px', padding: '8px' },
        contentsBorders: ['0px', '0px'],
        headerGaps: ['24px', '48px'],
        sectionDivider: 'none',
        findingDividers: ['0px', '1px'],
        control: '44px',
        motion: '0s',
        chartSurface: 'rgb(23, 23, 23)',
        chartScrolls: false,
        pageScrollsHorizontally: false,
      },
    );
    await waitFor(page, "document.querySelector('[data-badge]').getBoundingClientRect().width >= 27.9");
    assert.equal(
      await page.evaluate(`(() => {
        document.querySelector('[data-frame="screen"] img').click();
        const dialog = document.querySelector('dialog');
        const image = dialog.querySelector('.image-viewport').getBoundingClientRect();
        const notes = dialog.querySelector('.annotation-list').getBoundingClientRect();
        const toggle = dialog.querySelector('input[type=checkbox]').getBoundingClientRect();
        const close = dialog.querySelector('button').getBoundingClientRect();
        dialog.querySelector('button').click();
        return toggle.left === image.left && close.right === image.right && close.bottom <= image.top &&
          toggle.top + toggle.bottom === close.top + close.bottom &&
          image.bottom <= notes.top && notes.width > 0 && !dialog.open;
      })()`),
      true,
    );
    await waitFor(page, "!document.querySelector('dialog')");
    await page.cdp('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 1024,
      deviceScaleFactor: 1,
      mobile: false,
    });
    assert.equal(await page.evaluate("document.querySelector('.row > figure').clientWidth > 600"), true);
    assert.equal(
      await page.evaluate(
        "[...document.querySelectorAll('.chart-plot')].every(e=>e.scrollWidth<=e.clientWidth)",
      ),
      true,
    );
    await page.cdp('Emulation.clearDeviceMetricsOverride');
    const openingCue = '[id="node:opening-cue"] button';
    const cue = '[id="node:cue"] button';
    const cueDescription = `${cue} span:last-child`;
    assert.equal(
      await page.evaluate(
        `document.querySelector(${JSON.stringify(openingCue)}).getAttribute('aria-current')`,
      ),
      'true',
    );
    await page.scrollTo(cue);
    await page.click(cueDescription);
    await waitFor(
      page,
      `Math.abs(document.querySelector('video').currentTime - 0.5) < 0.1 &&
        document.querySelector(${JSON.stringify(cue)}).getAttribute('aria-current') === 'true'`,
    );
    await page.evaluate(`document.querySelector('video').currentTime = 1.25`);
    await waitFor(
      page,
      `document.querySelector(${JSON.stringify(cue)}).getAttribute('aria-current') === 'false'`,
    );
    await page.evaluate(`document.querySelector(${JSON.stringify(openingCue)}).focus()`);
    await page.press('Tab');
    assert.equal(
      await page.evaluate(`document.activeElement.matches(${JSON.stringify(cue)} + ':focus-visible')`),
      true,
    );
    await page.press('Enter');
    await waitFor(page, `Math.abs(document.querySelector('video').currentTime - 0.5) < 0.1`);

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
    assert.equal(
      await page.evaluate(
        `getComputedStyle(document.querySelector('.compare-captions figure:last-child')).clipPath`,
      ),
      'none',
    );
    assert.equal(await page.evaluate(`document.querySelector(${JSON.stringify(before)})?.naturalWidth`), 360);

    assert.equal(
      await page.evaluate(`[...document.querySelectorAll('img[data-media-ref],video[data-media-ref]')]
      .every(el=>el.src && el.src===document.getElementById(el.dataset.mediaRef).src)`),
      true,
    );
    const copyButton = 'artifact-code button';
    assert.equal(await page.evaluate(`document.querySelector('${copyButton}')?.textContent`), 'Copy code');
    await page.scrollTo(copyButton);
    await page.click(copyButton);
    await waitFor(page, `document.querySelector('${copyButton}').textContent === 'Copied'`);
    const expectedCode = 'const x = "</script><img src=x>";\nexport { x };';
    assert.equal(await page.evaluate('document.documentElement.dataset.clipboardText'), expectedCode);
    await page.click(copyButton);
    await waitFor(page, `document.documentElement.hasAttribute('data-fallback-text')`);
    assert.equal(await page.evaluate('document.documentElement.dataset.fallbackText'), expectedCode);
    assert.equal(await page.evaluate(`document.querySelectorAll('artifact-code textarea').length`), 0);

    await page.evaluate(`(() => { delete document.documentElement.dataset.clipboardText;
      document.getElementById('node:mixed-source').querySelector('[data-copy-code]').click(); })()`);
    await waitFor(page, `document.documentElement.hasAttribute('data-clipboard-text')`);
    assert.equal(await page.evaluate('document.documentElement.dataset.clipboardText'), mixedSource);

    const reference = 'a[href^="#diff:patch:after:"]';
    assert.equal(
      await page.evaluate(`document.querySelector('${reference}')?.textContent`),
      'src.ts:1 (after)',
    );
    await page.evaluate("document.querySelector('.diff-file').open = false");
    await page.scrollTo(reference);
    await page.click(reference);
    await waitFor(page, `document.querySelector(':target')?.id.startsWith('diff:patch:after:')`);
    assert.equal(await page.evaluate(`document.querySelector(':target')?.textContent`), '1');
    assert.match(
      await page.evaluate<string>(`document.querySelector(':target').closest('ins').textContent`),
      /\+fast$/,
    );

    await page.cdp('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.evaluate(
      `document.querySelector('h1 .section-permalink').textContent = 'Export review '.repeat(8).trim()`,
    );
    assert.deepEqual(await page.evaluate(reportIconLayout), {
      ...mobileIconLayout,
      width: 90,
      height: 90,
      lineHeight: 90,
      titleWraps: true,
    });

    assert.equal(
      await page.evaluate('!!document.querySelector(\'[id="node:screen"] h3 a[href="#node:screen"]\')'),
      true,
    );
    assert.equal(await page.evaluate("!!document.querySelector('.report-contents a[aria-current]')"), true);
    assert.equal(await page.evaluate("document.querySelector('.reading-progress').value>0"), true);
    assert.equal(await page.evaluate("document.querySelector('.back-to-top').hash==='#node:root'"), true);
    assert.equal(
      await page.evaluate(
        "(()=>{document.querySelector('[data-table] button').click();return document.querySelector('[data-table] tbody td').textContent==='2'})()",
      ),
      true,
    );
    assert.equal(
      await page.evaluate(
        "(()=>{const input=document.querySelector('[data-table] input');input.value='10';input.dispatchEvent(new Event('input'));return input.closest('[data-table]').querySelectorAll('tbody tr:not([hidden])').length===1})()",
      ),
      true,
    );
    assert.deepEqual(
      await page.evaluate(`(() => {
      const small = document.getElementById('node:short-table');
      small.querySelector('button').click();
      const long = document.getElementById('node:long-review');
      const status = long.querySelector('select');
      status.value = 'fixed';
      status.dispatchEvent(new Event('change', { bubbles: true }));
      return {
        search: !!small.querySelector('input'),
        sorted: small.querySelector('tbody td').textContent,
        shortReview: !!document.querySelector('[id="node:review"] :is(.finding-summary,.finding-filters)'),
        filters: long.querySelectorAll('select').length,
        filtered: long.querySelector('output').textContent,
      };
    })()`),
      { search: false, sorted: '1', shortReview: false, filters: 1, filtered: '1 / 3' },
    );
    assert.equal(
      await page.evaluate(
        "(()=>{document.querySelector('.chart-plot circle').dispatchEvent(new Event('pointerenter'));return document.querySelector('.chart-plot output').textContent.includes('Measured')})()",
      ),
      true,
    );
    assert.equal(
      await page.evaluate(
        "(()=>{const entry=document.querySelector('[data-legend]');entry.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter'}));return entry.getAttribute('aria-pressed')==='false'&&!!document.querySelector('[data-series][hidden]')})()",
      ),
      true,
    );
    await checkImageViewer(page);
    assert.equal(
      await page.evaluate(
        "(()=>{document.querySelectorAll('[data-gallery] button')[1].click();return !document.getElementById('node:last').hidden})()",
      ),
      true,
    );
    assert.equal(
      await page.evaluate(`(() => {
        document.querySelector('[data-frame="last"] img').click();
        const dialog = document.querySelector('dialog[open]');
        const plain = !dialog.querySelector('aside, input[type=checkbox]');
        dialog.close();
        return plain;
      })()`),
      true,
    );
    assert.equal(
      await page.evaluate(
        "(()=>{document.querySelector('[data-note]').dispatchEvent(new MouseEvent('click'));return document.activeElement.id==='node:arrow'})()",
      ),
      true,
    );
    assert.equal(
      await page.evaluate(
        "(()=>{const cue=document.getElementById('node:cue');cue.dispatchEvent(new CustomEvent('artifact-reveal',{bubbles:true}));return document.querySelector('video').currentTime===0.5})()",
      ),
      true,
    );
    // Revealing the video cue schedules a scroll. Finish it before measuring the slider.
    await page.evaluate('new Promise(resolve => requestAnimationFrame(() => resolve(true)))');
    await checkComparison(page);
    assert.equal(await page.evaluate("!!document.querySelector('.diff-file[open] summary')"), true);
    assert.deepEqual(
      await page.evaluate(`(() => {
      const added=document.querySelector('.diff-file ins');
      const deleted=document.querySelector('.diff-file del');
      return {
        toggle:!!document.querySelector('.diff-file button'),
        colors:getComputedStyle(added).color!==getComputedStyle(deleted).color,
        number:getComputedStyle(deleted,'::before').content.trim(),
        anchors:document.querySelectorAll('[id^="diff:patch:"]').length,
      };
    })()`),
      { toggle: false, colors: true, number: '"1   "', anchors: 1 },
    );
    assert.equal(
      await page.evaluate(`(() => {
      const status = document.querySelector('[aria-label="Filter by status"]');
      status.value = 'open';
      status.dispatchEvent(new Event('change', {bubbles:true}));
      return document.getElementById('node:task-fixed').hidden && !document.getElementById('node:follow-up').hidden;
    })()`),
      true,
    );
    await page.evaluate("location.hash='#node:task-fixed'");
    await waitFor(page, "!document.getElementById('node:task-fixed').hidden");
    assert.equal(
      await page.evaluate('!!document.querySelector(\'artifact-video a[href="#node:finding"]\')'),
      true,
    );
    await page.evaluate("location.hash='#node:inside'");
    await waitFor(
      page,
      "document.getElementById('node:closed').open && document.getElementById('node:nested').open",
    );
    await checkRussianDemo(page);
    assert.deepEqual(remote, []);
    assert.deepEqual(errors, []);
    console.log('Chromium offline export passed');
  } finally {
    page.close();
  }
} finally {
  await rm(folder, { recursive: true, force: true });
}
