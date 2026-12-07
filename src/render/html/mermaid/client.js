class ArtifactMermaid extends HTMLElement {
  async connectedCallback() {
    if (this.dataset.started || !globalThis.mermaid) return;
    this.dataset.started = 'true';
    const holder = this.querySelector('[data-diagram]');
    const source = this.querySelector('[data-diagram-source]');
    try {
      const { svg } = await globalThis.mermaid.render(
        `diagram-${crypto.randomUUID?.() ?? this.id}`,
        source.textContent,
      );
      holder.innerHTML = svg;
      source.hidden = true;
    } catch (error) {
      this.querySelector('[data-error]').textContent = `Unable to render diagram: ${error.message}`;
    }
  }
}

if (globalThis.mermaid)
  globalThis.mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
  });

customElements.define('artifact-mermaid', ArtifactMermaid);
