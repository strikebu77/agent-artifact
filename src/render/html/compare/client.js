/* global ui, checkboxControl, imageViewport */
async function pixelDifference(before, after) {
  await Promise.all([before.decode(), after.decode()]);
  const width = Math.min(before.naturalWidth, after.naturalWidth);
  const height = Math.min(before.naturalHeight, after.naturalHeight);
  // Limit readback memory for large screenshots and yield between strips.
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.min(height, Math.max(1, Math.floor((1024 * 1024) / width)));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  function pixels(image, y, rows) {
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, rows);
    context.drawImage(image, 0, -y, width, height);
    return new Uint32Array(context.getImageData(0, 0, width, rows).data.buffer);
  }

  let different = 0;
  for (let y = 0; y < height; y += canvas.height) {
    if (y) await new Promise((resolve) => setTimeout(resolve, 0));
    const rows = Math.min(canvas.height, height - y);
    const a = pixels(before, y, rows);
    const b = pixels(after, y, rows);
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) different++;
    }
  }
  return different / (width * height);
}

const differencePercent = new Intl.NumberFormat([document.documentElement.lang, 'en'], {
  style: 'percent',
  maximumFractionDigits: 2,
}).format;

const differenceObserver = new IntersectionObserver(
  (entries, observer) => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      observer.unobserve(target);
      const label = target.querySelector(':scope > .checkbox');
      pixelDifference(...target.querySelectorAll('.compare-images img'))
        .then((ratio) => {
          let text = differencePercent(ratio);
          if (ratio > 0 && ratio < 0.0001) text = '<' + differencePercent(0.0001);
          if (ratio < 1 && ratio > 0.9999) text = '>' + differencePercent(0.9999);
          label.append(' (' + text + ')');
          label.title = ui.differenceHint;
        })
        .catch(() => {
          // The visual comparison still works when the browser blocks canvas readback.
        });
    }
  },
  { rootMargin: '400px' },
);

class ArtifactCompare extends HTMLElement {
  connectedCallback() {
    if (this.querySelector('.zoom-viewport')) return;
    const slider = this.querySelector('[data-compare-slider]');
    if (!slider) {
      const [first, second] = [...this.querySelectorAll('.image-content')].map((frame) => {
        const view = document.createElement('div');
        view.className = 'compare-viewport';
        frame.before(view);
        view.append(frame);
        return view;
      });
      imageViewport(first, { peer: second });
      return;
    }

    const viewport = this.querySelector('.compare-viewport');
    const frames = this.querySelector('.compare-images');
    imageViewport(viewport);
    this.classList.add('is-slider');
    const controls = slider.closest('label');
    const { label, checkbox } = checkboxControl(ui.difference, false, setDifference);
    viewport.parentElement.after(label);
    differenceObserver.observe(this);
    function setDifference(enabled) {
      frames.classList.toggle('difference', enabled);
      checkbox.checked = enabled;
      controls.hidden = enabled;
    }
    setDifference(false);

    // Keep the divider fixed in the viewport while the two layers scroll together.
    function clip() {
      const left = viewport.scrollLeft + (viewport.clientWidth * slider.valueAsNumber) / 100;
      frames.style.setProperty('--clip', left + 'px');
    }
    function split() {
      controls.style.setProperty('--split', slider.value + '%');
      clip();
    }
    viewport.addEventListener('scroll', clip);
    new ResizeObserver(clip).observe(viewport);
    slider.addEventListener('input', split);
    split();

    for (const [i, caption] of [...this.querySelectorAll('.compare-captions figure')].entries()) {
      caption.addEventListener('artifact-reveal', () => {
        setDifference(false);
        slider.value = i ? '0' : '100';
        split();
      });
    }

    viewport.addEventListener('pointerdown', (event) => {
      if (controls.hidden || event.button !== 0 || event.target.closest('[data-note]')) return;
      if (viewport.classList.contains('enlarged') && !controls.contains(event.target)) return;
      controls.setPointerCapture(event.pointerId);
      slider.focus({ preventScroll: true });
      move(event);
    });
    function move(event) {
      if (!controls.hasPointerCapture(event.pointerId)) return;
      const rect = viewport.getBoundingClientRect();
      slider.value = String((100 * (event.clientX - rect.left)) / viewport.clientWidth);
      split();
    }
    controls.addEventListener('pointermove', move);
  }
}

customElements.define('artifact-compare', ArtifactCompare);
