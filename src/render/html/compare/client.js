class ArtifactCompare extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('is-slider')) return;
    const slider = this.querySelector('[data-compare-slider]');
    const controls = this.querySelector('[data-compare-controls]');
    if (!slider || !controls) return;
    this.classList.add('is-slider');
    const frames = this.querySelector('.compare-images');
    frames.append(controls);
    controls.hidden = false;
    frames.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('[data-note]')) return;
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
