/* global ui */
function splitPatch(unified) {
  const split = document.createElement('code');
  split.className = 'split-patch';
  const removed = [],
    added = [];
  function side(line, index) {
    const cell = line.cloneNode(true);
    cell.querySelectorAll('.line-number')[1 - index].remove();
    for (const note of cell.querySelectorAll('.line-comment')) {
      if (note.dataset.side !== (index ? 'after' : 'before')) note.remove();
    }
    return cell;
  }
  function flush() {
    for (let i = 0; i < Math.max(removed.length, added.length); i++) {
      split.append(removed[i] ?? document.createElement('span'), added[i] ?? document.createElement('span'));
    }
    removed.length = added.length = 0;
  }
  for (const line of unified.children) {
    if (line.classList.contains('diff-remove')) removed.push(side(line, 0));
    else if (line.classList.contains('diff-add')) added.push(side(line, 1));
    else {
      flush();
      if (line.classList.contains('diff-head') || !line.querySelector('.line-number[id]')) {
        const header = line.cloneNode(true);
        header.classList.add('diff-head');
        split.append(header);
      } else split.append(side(line, 0), side(line, 1));
    }
  }
  flush();
  return split;
}
for (const file of document.querySelectorAll('.diff-file')) {
  const unified = file.querySelector('pre > code');
  if (!unified) continue;
  const control = document.createElement('button');
  control.type = 'button';
  control.textContent = ui.splitView;
  control.setAttribute('aria-pressed', 'false');
  file.querySelector('pre').before(control);
  let split;
  control.onclick = () => {
    split ??= splitPatch(unified);
    const useSplit = unified.isConnected;
    if (useSplit) unified.replaceWith(split);
    else split.replaceWith(unified);
    control.setAttribute('aria-pressed', String(useSplit));
    control.textContent = useSplit ? ui.unifiedView : ui.splitView;
  };
}
