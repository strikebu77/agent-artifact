class ArtifactCompare extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('is-slider')) return;
    const slider = this.querySelector('[data-compare-slider]');
    const controls = this.querySelector('[data-compare-controls]');
    if (!slider || !controls) return;
    this.classList.add('is-slider');
    controls.hidden = false;
    slider.addEventListener('input', () => this.style.setProperty('--split', `${slider.value}%`));
  }
}

customElements.define('artifact-compare', ArtifactCompare);
