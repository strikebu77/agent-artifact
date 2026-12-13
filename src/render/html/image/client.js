function openImage(frame) {
  const dialog = document.createElement('dialog');
  dialog.className = 'image-viewer';
  dialog.setAttribute('aria-label', frame.querySelector('img').alt);
  const viewport = document.createElement('div');
  viewport.className = 'scroll';
  viewport.tabIndex = 0;
  const preview = frame.cloneNode(true);
  const copy = preview.querySelector('img');
  for (const name of ['tabindex', 'aria-label', 'role']) copy.removeAttribute(name);
  viewport.append(preview);
  const controls = document.createElement('div');
  let zoom = 1;
  const ratio = Number(copy.getAttribute('width')) / Number(copy.getAttribute('height'));
  const change = (level) => {
    zoom = Math.min(8, Math.max(1, level));
    const fit = Math.min(viewport.clientWidth, innerHeight * 0.76 * ratio);
    preview.style.width = Math.round(fit * zoom) + 'px';
    preview.style.marginInline = 'auto';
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
  const resize = () => change(zoom);
  window.addEventListener('resize', resize);
  dialog.onclose = () => {
    window.removeEventListener('resize', resize);
    dialog.remove();
  };
  document.body.append(dialog);
  dialog.showModal();
  resize();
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

for (const gallery of document.querySelectorAll('[data-gallery]')) {
  const images = [...gallery.querySelectorAll(':scope > figure')];
  if (images.length < 2) continue;
  const controls = document.createElement('div');
  const count = document.createElement('output');
  let current = 0;
  const show = (i) => {
    current = (i + images.length) % images.length;
    images.forEach((image, index) => (image.hidden = index !== current));
    count.textContent = current + 1 + ' / ' + images.length;
  };
  for (const [action, delta] of [
    ['Previous', -1],
    ['Next', 1],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action;
    button.onclick = () => show(current + delta);
    controls.append(button);
  }
  controls.append(count);
  images[0].before(controls);
  images.forEach((image, i) => image.addEventListener('artifact-reveal', () => show(i)));
  show(0);
}

for (const overlay of document.querySelectorAll('.annotation-overlay')) {
  const frame = overlay.parentElement;
  const figure = document.getElementById('node:' + frame.dataset.frame);
  const notes = figure.querySelector('.annotation-list');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.textContent = 'Annotations';
  toggle.setAttribute('aria-pressed', 'true');
  toggle.onclick = () => {
    const hidden = overlay.toggleAttribute('hidden');
    toggle.setAttribute('aria-pressed', String(!hidden));
  };
  notes.before(toggle);
  for (const mark of overlay.querySelectorAll('[data-note]')) {
    const note = document.getElementById('node:' + mark.dataset.note);
    note.tabIndex = 0;
    const highlight = (on) => {
      mark.classList.toggle('highlight', on);
      note.classList.toggle('highlight', on);
    };
    for (const el of [mark, note]) {
      el.onpointerenter = () => highlight(true);
      el.onpointerleave = () => highlight(false);
    }
    note.onfocus = () => highlight(true);
    note.onblur = () => highlight(false);
    mark.onclick = () => note.focus();
    note.addEventListener('artifact-reveal', (event) => {
      if (overlay.hasAttribute('hidden')) toggle.click();
      event.preventDefault();
      requestAnimationFrame(() => {
        note.focus({ preventScroll: true });
        frame.scrollIntoView({ block: 'center' });
      });
    });
  }
}
