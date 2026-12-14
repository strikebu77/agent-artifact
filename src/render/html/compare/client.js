/* global ui */
class ArtifactCompare extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('is-slider')) return;
    const slider = this.querySelector('[data-compare-slider]');
    const controls = this.querySelector('[data-compare-controls]');
    if (!slider || !controls) return;
    this.classList.add('is-slider');
    const frames = this.querySelector('.compare-images');
    frames.append(controls);
    const toolbar = document.createElement('div');
    toolbar.className = 'compare-tools';
    frames.after(toolbar);
    for (const [text, position] of [
      [ui.before, 100],
      [ui.split, 50],
      [ui.after, 0],
    ]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.onclick = () => {
        slider.value = String(position);
        slider.dispatchEvent(new Event('input'));
      };
      toolbar.append(button);
    }
    for (const [i, caption] of [...this.querySelectorAll('.compare-captions figure')].entries()) {
      caption.addEventListener('artifact-reveal', () => {
        slider.value = i ? '0' : '100';
        slider.dispatchEvent(new Event('input'));
      });
    }

    const difference = document.createElement('button');
    difference.type = 'button';
    difference.className = 'compare-difference';
    difference.textContent = ui.difference;
    difference.setAttribute('aria-pressed', 'false');
    function setDifference(enabled) {
      frames.classList.toggle('difference', enabled);
      difference.setAttribute('aria-pressed', String(enabled));
      controls.hidden = enabled;
    }
    difference.onclick = () => setDifference(!frames.classList.contains('difference'));
    slider.addEventListener('input', () => setDifference(false));
    toolbar.append(difference);
    controls.hidden = false;
    frames.addEventListener('pointerdown', (e) => {
      if (frames.classList.contains('difference') || e.button !== 0 || e.target.closest('[data-note]'))
        return;
      frames.setPointerCapture(e.pointerId);
      slider.focus({ preventScroll: true });
      move(e);
    });
    function move(e) {
      if (!frames.hasPointerCapture(e.pointerId)) return;
      const rect = frames.getBoundingClientRect();
      slider.value = String((100 * (e.clientX - rect.left)) / rect.width);
      slider.dispatchEvent(new Event('input'));
    }
    frames.addEventListener('pointermove', move);
    frames.addEventListener('dragstart', (e) => e.preventDefault());

    slider.addEventListener('input', () => this.style.setProperty('--split', `${slider.value}%`));
  }
}

customElements.define('artifact-compare', ArtifactCompare);

for (const frames of document.querySelectorAll('.compare-images')) {
  const viewport = document.createElement('div');
  viewport.className = 'scroll compare-viewport';
  viewport.tabIndex = 0;
  frames.before(viewport);
  viewport.append(frames);
  let toolbar = viewport.parentElement.querySelector('.compare-tools');
  if (!toolbar) {
    toolbar = document.createElement('div');
    toolbar.className = 'compare-tools';
    viewport.after(toolbar);
  }
  const zoom = document.createElement('button');
  zoom.type = 'button';
  zoom.className = 'compare-zoom';
  zoom.textContent = ui.zoomTwice;
  zoom.setAttribute('aria-pressed', 'false');
  zoom.onclick = () => {
    const enlarged = viewport.classList.toggle('enlarged');
    zoom.setAttribute('aria-pressed', String(enlarged));
    viewport.scrollLeft = enlarged ? viewport.clientWidth / 2 : 0;
  };
  toolbar.append(zoom);
}
