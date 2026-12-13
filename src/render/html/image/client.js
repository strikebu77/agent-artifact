function openImage(frame) {
  const dialog = document.createElement('dialog');
  dialog.className = 'image-viewer';
  dialog.setAttribute('aria-label', frame.querySelector('img').alt);
  const viewport = document.createElement('div');
  viewport.className = 'scroll';
  viewport.tabIndex = 0;
  const preview = frame.cloneNode(true);
  viewport.append(preview);
  const controls = document.createElement('div');
  let zoom = 1;
  const change = (level) => {
    zoom = Math.min(8, Math.max(1, level));
    preview.style.width = zoom * 100 + '%';
  };
  for (const [text, action] of [
    ['Close', () => dialog.close()],
    ['Zoom in', () => change(zoom * 1.5)],
    ['Zoom out', () => change(zoom / 1.5)],
    ['Fit', () => change(1)],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.onclick = action;
    controls.append(button);
  }
  dialog.append(controls, viewport);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
}
for (const frame of document.querySelectorAll('figure > .image-content')) {
  const image = frame.querySelector('img');
  image.tabIndex = 0;
  image.setAttribute('role', 'button');
  image.setAttribute('aria-label', 'Enlarge ' + image.alt);
  image.onclick = () => openImage(frame);
  image.onkeydown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openImage(frame);
    }
  };
}
