// The first child is the scalable content. A divider or other controls stay outside it.
globalThis.imageViewport = function (viewport, { fit = false, peer } = {}) {
  function aspectRatio(view) {
    const image = view.querySelector('img');
    return Number(image.getAttribute('width')) / Number(image.getAttribute('height'));
  }
  const fitRatio = fit && aspectRatio(viewport);
  const views = peer ? [viewport, peer] : [viewport];
  let zoom = 1;

  function change(active, level, clientX, clientY) {
    const preview = active.firstElementChild;
    const before = preview.getBoundingClientRect();
    const bounds = active.getBoundingClientRect();
    const x = clientX ?? bounds.left + bounds.width / 2;
    const y = clientY ?? bounds.top + bounds.height / 2;
    zoom = Math.min(8, Math.max(1, level));
    const width = fitRatio
      ? Math.min(bounds.width, bounds.height * fitRatio) * zoom + 'px'
      : zoom * 100 + '%';
    for (const view of views) {
      view.classList.toggle('enlarged', zoom > 1);
      view.firstElementChild.style.width = width;
    }
    if (!before.width || !before.height) return;
    const after = preview.getBoundingClientRect();
    active.scrollBy(
      after.left + ((x - before.left) * after.width) / before.width - x,
      after.top + ((y - before.top) * after.height) / before.height - y,
    );
    if (peer) sync(active);
  }

  // Both panes queue scroll events after zoom. Only propagate movement since the last sync.
  const positions = new Map();
  function onScroll({ currentTarget: view }) {
    const last = positions.get(view);
    if (last?.x === view.scrollLeft && last.y === view.scrollTop) return;
    sync(view);
  }

  function sync(source) {
    const target = source === viewport ? peer : viewport;
    const x = source.scrollLeft / (source.scrollWidth - source.clientWidth || 1);
    const y = source.scrollTop / (source.scrollHeight - source.clientHeight || 1);
    target.scrollTo(
      x * (target.scrollWidth - target.clientWidth),
      y * (target.scrollHeight - target.clientHeight),
    );
    for (const view of views) positions.set(view, { x: view.scrollLeft, y: view.scrollTop });
  }

  for (const view of views) {
    view.classList.add('scroll', 'zoom-viewport');
    view.tabIndex = 0;
    if (!fit) view.style.aspectRatio = String(aspectRatio(view));
    if (peer) view.addEventListener('scroll', onScroll);
    bindImageGestures(
      view,
      () => zoom,
      (level, x, y) => change(view, level, x, y),
    );
  }
  if (fitRatio) {
    const resize = new ResizeObserver(() => change(viewport, zoom));
    resize.observe(viewport);
    change(viewport, zoom);
    return () => resize.disconnect();
  }
};

function bindImageGestures(viewport, zoom, change) {
  const preview = viewport.firstElementChild;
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
      if (!ctrlKey && zoom() === 1 && deltaY >= 0) return;
      event.preventDefault();
      const delta = deltaMode ? Math.sign(deltaY) * 100 : deltaY;
      change(zoom() * Math.exp(-delta * (ctrlKey ? 0.01 : 0.002)), clientX, clientY);
    },
    { passive: false },
  );

  // Safari uses gesture events for trackpad pinch.
  let startZoom;
  viewport.addEventListener('gesturestart', (event) => {
    event.preventDefault();
    startZoom = zoom();
  });
  viewport.addEventListener('gesturechange', (event) => {
    event.preventDefault();
    change(startZoom * event.scale, event.clientX, event.clientY);
  });

  viewport.onkeydown = (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const levels = { '+': zoom() * 1.5, '=': zoom() * 1.5, '-': zoom() / 1.5, 0: 1 };
    if (!Object.hasOwn(levels, event.key)) return;
    event.preventDefault();
    change(levels[event.key]);
  };

  for (const image of preview.querySelectorAll('img')) image.draggable = false;
  viewport.onpointerdown = (event) => {
    if (
      zoom() === 1 ||
      event.button ||
      event.pointerType === 'touch' ||
      !preview.contains(event.target) ||
      event.target.closest('[data-note]')
    )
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
}
