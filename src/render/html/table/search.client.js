for (const search of document.querySelectorAll('[data-table] input')) {
  const lang = document.documentElement.lang;
  const body = search.parentElement.querySelector('tbody');
  // Match a typed space against non-breaking thousands separators.
  const normalize = (text) => text.replace(/\s+/gu, ' ').toLocaleLowerCase(lang);
  search.oninput = () => {
    const term = normalize(search.value.trim());
    for (const row of body.rows)
      row.hidden = ![...row.cells].some((cell) => normalize(cell.textContent).includes(term));
  };
}
