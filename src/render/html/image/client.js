/* global ui */
// Keep the numbered circles readable without scaling the underlying lines and points.
const annotationSizes = new ResizeObserver((entries) => {
  for (const { target, contentRect } of entries) {
    const { width, height } = target.viewBox.baseVal;
    const scale = Math.min(contentRect.width / width, contentRect.height / height);
    if (!scale) continue;
    for (const badge of target.querySelectorAll('[data-badge]')) {
      const [x, y, cx, cy, radius] = badge.dataset.badge.split(' ').map(Number);
      const r = Math.min(width / 2, height / 2, Math.max(radius, 14 / scale));
      const left = Math.max(r, Math.min(width - r, x + r));
      const top = Math.max(r, Math.min(height - r, y - r));
      badge.setAttribute(
        'transform',
        `translate(${left} ${top}) scale(${r / radius}) translate(${-cx} ${-cy})`,
      );
    }
  }
});

function imageAnnotations(frame) {
  const figure = document.getElementById('node:' + frame.dataset.frame);
  const notes = figure.querySelector('.annotation-list');
  const views = new Map();

  function show(visible) {
    for (const [overlay, checkbox] of views) {
      checkbox.checked = visible;
      overlay.toggleAttribute('hidden', !visible);
    }
  }

  function bind(container, list, controls) {
    const overlay = container.querySelector('.annotation-overlay');
    annotationSizes.observe(overlay);
    const label = document.createElement('label');
    label.className = 'checkbox';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = !overlay.hasAttribute('hidden');
    checkbox.onchange = () => show(checkbox.checked);
    views.set(overlay, checkbox);
    label.append(checkbox, ui.annotations);
    if (controls) controls.prepend(label);
    else list.before(label);

    for (const [index, mark] of overlay.querySelectorAll('[data-note]').entries()) {
      const note = list.children[index];
      note.tabIndex = 0;
      const highlight = (on) => {
        mark.classList.toggle('highlight', on);
        note.classList.toggle('highlight', on);
      };
      highlight(false);
      for (const el of [mark, note]) {
        el.onpointerenter = () => highlight(true);
        el.onpointerleave = () => highlight(note === document.activeElement);
      }
      note.onfocus = () => highlight(true);
      note.onblur = () => highlight(false);
      mark.onclick = () => note.focus();
    }
    return () => {
      annotationSizes.unobserve(overlay);
      views.delete(overlay);
    };
  }

  bind(frame, notes);
  notes.addEventListener('artifact-reveal', (event) => {
    const note = event.target.closest('li');
    if (!note) return;
    show(true);
    event.preventDefault();
    requestAnimationFrame(() => {
      note.focus({ preventScroll: true });
      frame.scrollIntoView({ block: 'center' });
    });
  });

  return (preview, dialog, controls) => {
    const sidebar = document.createElement('aside');
    const list = notes.cloneNode(true);
    for (const note of list.children) note.removeAttribute('id');
    sidebar.append(list);
    dialog.append(sidebar);
    return bind(preview, list, controls);
  };
}

function imageViewport(viewport, preview) {
  const image = preview.querySelector('img');
  const ratio = Number(image.getAttribute('width')) / Number(image.getAttribute('height'));
  let zoom = 1;

  function change(level, clientX, clientY) {
    const before = preview.getBoundingClientRect();
    const bounds = viewport.getBoundingClientRect();
    const x = clientX ?? bounds.left + bounds.width / 2;
    const y = clientY ?? bounds.top + bounds.height / 2;
    zoom = Math.min(8, Math.max(1, level));
    const fit = Math.min(bounds.width, bounds.height * ratio);
    preview.style.width = fit * zoom + 'px';
    viewport.classList.toggle('enlarged', zoom > 1);
    if (!before.width || !before.height) return;
    const after = preview.getBoundingClientRect();
    viewport.scrollBy(
      after.left + ((x - before.left) * after.width) / before.width - x,
      after.top + ((y - before.top) * after.height) / before.height - y,
    );
  }

  const resize = new ResizeObserver(() => change(zoom));
  resize.observe(viewport);
  change(1);

  let lastPan = -Infinity;
  viewport.addEventListener(
    'wheel',
    (event) => {
      const { deltaMode, deltaX, deltaY, ctrlKey, clientX, clientY } = event;
      // A pinch sends Ctrl+wheel. Keep a fine scroll gesture panning even as it accelerates.
      if (!ctrlKey && !deltaMode && (deltaX || Math.abs(deltaY) < 40 || event.timeStamp - lastPan < 100)) {
        lastPan = event.timeStamp;
        return;
      }
      event.preventDefault();
      const delta = deltaMode ? Math.sign(deltaY) * 100 : deltaY;
      change(zoom * Math.exp(-delta * (ctrlKey ? 0.01 : 0.002)), clientX, clientY);
    },
    { passive: false },
  );

  // Safari uses gesture events for trackpad pinch.
  let startZoom;
  viewport.addEventListener('gesturestart', (event) => {
    event.preventDefault();
    startZoom = zoom;
  });
  viewport.addEventListener('gesturechange', (event) => {
    event.preventDefault();
    change(startZoom * event.scale, event.clientX, event.clientY);
  });

  viewport.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const levels = { '+': zoom * 1.5, '=': zoom * 1.5, '-': zoom / 1.5, 0: 1 };
    if (!Object.hasOwn(levels, event.key)) return;
    event.preventDefault();
    change(levels[event.key]);
  };

  image.draggable = false;
  viewport.onpointerdown = (event) => {
    if (zoom === 1 || event.button || event.pointerType === 'touch' || event.target.closest('[data-note]'))
      return;
    viewport.setPointerCapture(event.pointerId);
    const x = viewport.scrollLeft + event.clientX;
    const y = viewport.scrollTop + event.clientY;
    viewport.onpointermove = (move) => {
      if (viewport.hasPointerCapture(move.pointerId)) viewport.scrollTo(x - move.clientX, y - move.clientY);
    };
  };
  viewport.onlostpointercapture = () => {
    viewport.onpointermove = null;
  };
  return () => resize.disconnect();
}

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
  viewport.className = 'image-viewport scroll';
  viewport.tabIndex = 0;
  viewport.autofocus = true;
  const preview = frame.cloneNode(true);
  const copy = preview.querySelector('img');
  for (const name of ['tabindex', 'aria-label', 'role']) copy.removeAttribute(name);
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
  const disconnect = imageViewport(viewport, preview);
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

for (const gallery of document.querySelectorAll('[data-gallery]')) {
  const images = [...gallery.querySelectorAll(':scope > figure')];
  if (images.length < 2) continue;
  const controls = document.createElement('div');
  const count = document.createElement('output');
  const number = new Intl.NumberFormat([document.documentElement.lang, 'en']).format;
  let current = 0;
  const show = (i) => {
    current = (i + images.length) % images.length;
    images.forEach((image, index) => (image.hidden = index !== current));
    count.textContent = number(current + 1) + ' / ' + number(images.length);
  };
  for (const [action, delta] of [
    [ui.previous, -1],
    [ui.next, 1],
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
