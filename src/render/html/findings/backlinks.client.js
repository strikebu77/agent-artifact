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
