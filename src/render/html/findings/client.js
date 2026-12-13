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
    select.setAttribute('aria-label', 'Filter by ' + key);
    select.add(new Option(key === 'severity' ? 'All severities' : 'All statuses', ''));
    for (const item of choices) select.add(new Option(item, item));
    filters.append(select);
    tests.push((row) => !select.value || select.value === value(row));
  }
  if (!tests.length) continue;
  const count = document.createElement('output');
  filters.append(count);
  list.before(filters);
  function update() {
    let visible = 0;
    for (const row of rows) {
      row.hidden = !tests.every((check) => check(row));
      if (!row.hidden) visible++;
    }
    count.textContent = visible + ' / ' + rows.length;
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
