class ArtifactVideo extends HTMLElement {
  connectedCallback() {
    if (this.video) return;
    const video = this.querySelector('video');
    if (!video) return;
    this.video = video;
    const buttons = [...this.querySelectorAll('button[data-start]')];
    for (const button of buttons) {
      button.disabled = false;
      button.closest('li').addEventListener('artifact-reveal', (event) => {
        event.preventDefault();
        video.currentTime = Number(button.dataset.start) / 1000;
        requestAnimationFrame(() => video.scrollIntoView({ block: 'center' }));
      });
      button.addEventListener('click', () => {
        video.currentTime = Number(button.dataset.start) / 1000;
      });
    }
    const updateCurrentCues = () => {
      const current = video.currentTime * 1000;
      for (const button of buttons) {
        const start = Number(button.dataset.start);
        const end = button.dataset.end ? Number(button.dataset.end) : start + 500;
        button.setAttribute('aria-current', String(current >= start && current < end));
      }
    };
    updateCurrentCues();
    video.addEventListener('timeupdate', updateCurrentCues);
  }
}

customElements.define('artifact-video', ArtifactVideo);
