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

const contents = document.querySelector('.report-contents');
if (contents) {
  const links = [...contents.querySelectorAll('a')];
  const sections = links.map((link) => document.getElementById(link.hash.slice(1)));
  if (links.length > 3) {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.textContent = contents.getAttribute('aria-label');
    const small = matchMedia('(max-width: 39.999rem)');
    const expand = (open) => {
      contents.querySelector('ul').hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
    };
    const resize = () => {
      toggle.hidden = !small.matches;
      expand(!small.matches);
    };
    toggle.onclick = () => expand(toggle.getAttribute('aria-expanded') !== 'true');
    contents.prepend(toggle);
    small.addEventListener('change', resize);
    resize();
  }
  let active;
  const track = () => {
    const index = sections.findLastIndex((section) => section.getBoundingClientRect().top <= innerHeight / 4);
    if (active === links[index]) return;
    active?.removeAttribute('aria-current');
    active = links[index];
    active?.setAttribute('aria-current', 'location');
  };
  document.addEventListener('scroll', track, { passive: true });
  window.addEventListener('resize', track);
  track();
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
