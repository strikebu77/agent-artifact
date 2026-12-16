/* global ui */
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
