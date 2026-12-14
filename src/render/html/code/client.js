/* global ui */
class ArtifactCode extends HTMLElement {
  connectedCallback() {
    const button = this.querySelector('[data-copy-code]');
    const source = this.querySelector('[data-code-source]');
    if (!button?.hidden || !source) return;
    button.hidden = false;
    button.addEventListener('click', async () => {
      const text = JSON.parse(source.textContent);
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = ui.copied;
      } catch {
        // Some offline contexts restrict the clipboard API.
        const selection = document.createElement('textarea');
        selection.value = text;
        this.append(selection);
        selection.select();
        const copied = document.execCommand('copy');
        selection.remove();
        button.textContent = copied ? ui.copied : ui.copyUnavailable;
      }
    });
  }
}

customElements.define('artifact-code', ArtifactCode);
