class ArtifactVideo extends HTMLElement {
  connectedCallback() {
    if (this.video) return;
    const video = this.querySelector('video');
    if (!video) return;
    this.video = video;
    const buttons = [...this.querySelectorAll('button[data-start]')];
    for (const button of buttons) {
      button.disabled = false;
      button.addEventListener('click', () => {
        video.currentTime = Number(button.dataset.start) / 1000;
      });
    }
    video.addEventListener('timeupdate', () => {
      const current = video.currentTime * 1000;
      for (const button of buttons) {
        const start = Number(button.dataset.start);
        const end = button.dataset.end ? Number(button.dataset.end) : start + 500;
        button.setAttribute('aria-current', String(current >= start && current < end));
      }
    });
  }
}

class ArtifactCompare extends HTMLElement {
  connectedCallback() {
    if (this.classList.contains('is-slider')) return;
    const slider = this.querySelector('input[type=range]');
    if (!slider) return;
    this.classList.add('is-slider');
    slider.closest('label').hidden = false;
    slider.addEventListener('input', () => this.style.setProperty('--split', `${slider.value}%`));
  }
}

class ArtifactCode extends HTMLElement {
  connectedCallback() {
    const button = this.querySelector('button');
    if (!button || !button.hidden) return;
    button.hidden = false;
    button.addEventListener('click', async () => {
      const text = JSON.parse(this.querySelector('script[type="application/json"]').textContent);
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied';
      } catch {
        // Some offline contexts restrict the clipboard API.
        const selection = document.createElement('textarea');
        selection.value = text;
        this.append(selection);
        selection.select();
        const copied = document.execCommand('copy');
        selection.remove();
        button.textContent = copied ? 'Copied' : 'Copy unavailable';
      }
    });
  }
}

class ArtifactMermaid extends HTMLElement {
  async connectedCallback() {
    if (this.dataset.started || !globalThis.mermaid) return;
    this.dataset.started = 'true';
    const holder = this.querySelector('[data-diagram]');
    const source = this.querySelector('pre');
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
customElements.define('artifact-video', ArtifactVideo);
customElements.define('artifact-compare', ArtifactCompare);
customElements.define('artifact-code', ArtifactCode);
customElements.define('artifact-mermaid', ArtifactMermaid);
