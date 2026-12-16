/* global ui, imageViewport, imageAnnotations */
function openImage(frame, addAnnotations) {
  const dialog = document.createElement('dialog');
  dialog.className = 'image-viewer';
  dialog.setAttribute('aria-label', frame.querySelector('img').alt);
  const controls = document.createElement('header');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'icon-button';
  close.setAttribute('aria-label', ui.close);
  close.title = ui.close;
  close.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="2"/></svg>';
  close.onclick = () => dialog.close();
  controls.append(close);
  const viewport = document.createElement('div');
  viewport.className = 'image-viewport';
  viewport.tabIndex = 0;
  viewport.autofocus = true;
  const preview = frame.cloneNode(true);
  const copy = preview.querySelector('img');
  for (const name of ['id', 'tabindex', 'aria-label', 'role']) copy.removeAttribute(name);
  viewport.append(preview);
  dialog.append(controls, viewport);
  const removeAnnotations = addAnnotations?.(preview, dialog, controls);

  const outside = (event) => {
    if (event.target !== dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      event.clientX < rect.left ||
      event.clientX > rect.right ||
      event.clientY < rect.top ||
      event.clientY > rect.bottom
    );
  };
  let backdrop;
  dialog.onpointerdown = (event) => {
    backdrop = outside(event);
  };
  dialog.onclick = (event) => {
    if (backdrop && outside(event)) dialog.close();
  };
  document.body.append(dialog);
  dialog.showModal();
  const disconnect = imageViewport(viewport, { fit: true });
  dialog.onclose = () => {
    disconnect();
    removeAnnotations?.();
    dialog.remove();
  };
}

for (const frame of document.querySelectorAll('[data-frame]')) {
  const annotations = frame.querySelector('.annotation-overlay') ? imageAnnotations(frame) : null;
  if (!frame.matches('figure > .image-content')) continue;
  const image = frame.querySelector('img');
  image.tabIndex = 0;
  image.setAttribute('role', 'button');
  image.setAttribute('aria-label', ui.enlarge + ' — ' + image.alt);
  image.onclick = () => openImage(frame, annotations);
  image.onkeydown = (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      image.click();
    }
  };
}
