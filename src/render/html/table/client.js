/* global ui */
for (const panel of document.querySelectorAll('[data-table]')) {
  const lang = document.documentElement.lang;
  const table = panel.querySelector('table');
  const body = table.tBodies[0];
  const search = document.createElement('input');
  search.type = 'search';
  search.placeholder = ui.filterRows;
  search.setAttribute('aria-label', search.placeholder);
  // Match a typed space against non-breaking thousands separators.
  const normalize = (text) => text.replace(/\s+/gu, ' ').toLocaleLowerCase(lang);
  search.oninput = () => {
    const term = normalize(search.value.trim());
    for (const row of body.rows)
      row.hidden = ![...row.cells].some((cell) => normalize(cell.textContent).includes(term));
  };
  if (body.rows.length) panel.insertBefore(search, table.parentElement);
  const headers = table.tHead.rows[0].cells;
  const collator = new Intl.Collator([lang, 'en'], { numeric: true });
  for (const header of headers) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = header.textContent;
    header.replaceChildren(button);
    button.onclick = () => {
      const ascending = header.getAttribute('aria-sort') !== 'ascending';
      for (const other of headers) other.removeAttribute('aria-sort');
      header.setAttribute('aria-sort', ascending ? 'ascending' : 'descending');
      const rows = [...body.rows];
      rows.sort((a, b) => {
        const left = a.cells[header.cellIndex],
          right = b.cells[header.cellIndex];
        const missing =
          Number(left.hasAttribute('data-missing')) - Number(right.hasAttribute('data-missing'));
        if (missing) return missing;
        const delta = header.hasAttribute('data-numeric')
          ? Number(left.dataset.value) - Number(right.dataset.value)
          : collator.compare(left.textContent, right.textContent);
        return ascending ? delta : -delta;
      });
      body.replaceChildren(...rows);
    };
  }
}
