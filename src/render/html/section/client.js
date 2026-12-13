for (const block of document.querySelectorAll('main [id^="node:"]')) {
  const title = block.querySelector(':scope > :is(h2,h3,h4,h5,h6)');
  if (!title) continue;
  const link = document.createElement('a');
  link.href = '#' + block.id;
  link.className = 'section-permalink';
  link.append(...title.childNodes);
  title.append(link);
}
