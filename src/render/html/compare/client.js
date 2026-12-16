/* global imageViewport */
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
    const controls = slider.closest('label');
    const checkbox = this.querySelector('[data-difference]');
    checkbox.onchange = () => setDifference(checkbox.checked);
    function setDifference(enabled) {
      frames.classList.toggle('difference', enabled);
      checkbox.checked = enabled;
      controls.hidden = enabled;
    }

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
