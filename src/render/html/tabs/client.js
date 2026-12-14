/* global ui */
for (const group of document.querySelectorAll('[data-tabs]')) {
  const panels = [...group.querySelectorAll(':scope > [data-tab]')];
  if (!panels.length) continue;
  const bar = document.createElement('div');
  bar.setAttribute('role', 'tablist');
  bar.setAttribute(
    'aria-label',
    group.querySelector(':scope > :is(h2,h3,h4,h5,h6)')?.textContent ?? ui.variants,
  );
  panels[0].before(bar);
  function select(index) {
    panels.forEach((panel, i) => {
      panel.hidden = i !== index;
      const tab = bar.children[i];
      tab.tabIndex = i === index ? 0 : -1;
      tab.setAttribute('aria-selected', String(index === i));
    });
  }
  panels.forEach((panel, i) => {
    const btn = document.createElement('button');
    btn.id = 'tab-' + panel.id;
    btn.type = 'button';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-controls', panel.id);
    const heading = panel.firstElementChild;
    btn.textContent = heading.textContent;
    heading.hidden = true;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', btn.id);
    panel.tabIndex = 0;
    btn.onclick = () => select(i);
    btn.onkeydown = (e) => {
      const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: panels.length - 1 }[e.key];
      if (next === undefined) return;
      e.preventDefault();
      const index = (next + panels.length) % panels.length;
      select(index);
      bar.children[index].focus();
    };
    bar.append(btn);
    panel.addEventListener('artifact-reveal', () => select(i));
  });
  select(0);
}
