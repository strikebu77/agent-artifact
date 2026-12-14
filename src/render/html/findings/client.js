/* global ui */
for (const list of document.querySelectorAll('.findings-list')) {
  const rows = [...list.children];
  const filters = document.createElement('div');
  filters.className = 'finding-filters';
  const tests = [];
  for (const key of ['severity', 'status']) {
    const value = (row) => row.querySelector('[data-' + key + ']')?.dataset[key] ?? 'unrated';
    const choices = new Set(rows.map(value));
    if (choices.size < 2) continue;
    const select = document.createElement('select');
    select.setAttribute('aria-label', key === 'severity' ? ui.filterSeverity : ui.filterStatus);
    select.add(new Option(key === 'severity' ? ui.allSeverities : ui.allStatuses, ''));
    for (const item of choices) select.add(new Option(ui.finding[item], item));
    filters.append(select);
    tests.push((row) => !select.value || select.value === value(row));
  }
  if (!tests.length) continue;
  const count = document.createElement('output');
  const number = new Intl.NumberFormat([document.documentElement.lang, 'en']).format;
  filters.append(count);
  list.before(filters);
  function update() {
    let visible = 0;
    for (const row of rows) {
      row.hidden = !tests.every((check) => check(row));
      if (!row.hidden) visible++;
    }
    count.textContent = number(visible) + ' / ' + number(rows.length);
  }
  filters.onchange = update;
  update();
  list.addEventListener('artifact-reveal', (e) => {
    if (e.target.closest('[hidden]')) {
      for (const select of filters.querySelectorAll('select')) select.value = '';
      update();
    }
  });
}

const evidenceLinks = new Map();
for (const link of document.querySelectorAll('a[data-evidence]')) {
  const target = document.getElementById(link.dataset.evidence);
  const finding = link.closest('li[id]');
  if (!target || !finding) continue;
  const container = target.closest('figure,artifact-video,artifact-code,.block,section') ?? target;
  if (container === finding.closest('.block')) continue;
  if (!evidenceLinks.has(container)) evidenceLinks.set(container, new Map());
  evidenceLinks.get(container).set(finding.id, finding.querySelector('h2,h3,h4,h5,h6').textContent);
}
for (const [container, links] of evidenceLinks) {
  const back = document.createElement('p');
  back.className = 'media-caption';
  for (const [id, title] of links) {
    const link = document.createElement('a');
    link.href = '#' + id;
    link.textContent = '↩ ' + title;
    back.append(link, ' ');
  }
  container.append(back);
}
