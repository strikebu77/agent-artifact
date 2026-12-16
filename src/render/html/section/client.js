/* global ui */
for (const block of document.querySelectorAll('main [id^="node:"]')) {
  const title = block.querySelector(':scope > :is(h2,h3,h4,h5,h6)');
  if (!title) continue;
  const link = document.createElement('a');
  link.href = '#' + block.id;
  link.className = 'section-permalink';
  link.append(...title.childNodes);
  title.append(link);
}

const progress = document.createElement('progress');
progress.className = 'reading-progress';
progress.setAttribute('aria-label', ui.readingProgress);
document.body.append(progress);
const back = document.createElement('a');
back.href = '#' + document.querySelector('main').id;
back.className = 'back-to-top icon-button';
back.textContent = '↑';
back.setAttribute('aria-label', ui.backToTop);
document.body.append(back);
function updateReadingPosition() {
  const length = document.documentElement.scrollHeight - innerHeight;
  back.hidden = scrollY < innerHeight;
  progress.hidden = length <= 0 || scrollY <= 0;
  if (length > 0) progress.value = scrollY / length;
}
new ResizeObserver(updateReadingPosition).observe(document.body);
window.addEventListener('scroll', updateReadingPosition, { passive: true });
window.addEventListener('resize', updateReadingPosition);
updateReadingPosition();

function revealTarget() {
  const target = document.querySelector(':target');
  if (!target) return;
  for (let current = target; current; current = current.parentElement) {
    if (current.matches('details')) current.open = true;
  }
  if (!target.dispatchEvent(new CustomEvent('artifact-reveal', { bubbles: true, cancelable: true }))) return;
  target.scrollIntoView({ block: 'start', inline: 'nearest' });
}
window.addEventListener('hashchange', revealTarget);
window.addEventListener('load', revealTarget);
document.addEventListener('click', (event) => {
  if (location.hash && event.target.closest('a')?.hash === location.hash) requestAnimationFrame(revealTarget);
});
