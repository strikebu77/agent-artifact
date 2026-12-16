/* global ui */
class ArtifactCode extends HTMLElement {
  connectedCallback() {
    const button = this.querySelector('[data-copy-code]');
    button.onclick = async () => {
      const lines = this.querySelectorAll('code > .source-line');
      const text = Array.from(lines, (line) => {
        let value = '';
        for (const part of line.childNodes) {
          if (!part.matches?.('.line-number, .line-comment')) value += part.textContent;
        }
        return value;
      }).join('\n');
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
    };
  }
}

customElements.define('artifact-code', ArtifactCode);
