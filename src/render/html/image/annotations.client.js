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

globalThis.imageAnnotations = function (frame) {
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
    label.append(checkbox, ui.annotations);
    views.set(overlay, checkbox);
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
};
