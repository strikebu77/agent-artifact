for (const plot of document.querySelectorAll('.chart-plot')) {
  const tip = document.createElement('output');
  tip.hidden = true;
  plot.append(tip);
  for (const title of plot.querySelectorAll(':is(circle,path,rect) > title')) {
    const mark = title.parentElement;
    mark.setAttribute('tabindex', '0');
    mark.setAttribute('aria-label', title.textContent);
    const show = () => {
      tip.textContent = title.textContent;
      tip.hidden = false;
    };
    const hide = () => {
      tip.hidden = true;
    };
    mark.addEventListener('focus', show);
    mark.addEventListener('pointerenter', show);
    mark.addEventListener('pointerdown', show);
    mark.addEventListener('pointerleave', hide);
    mark.addEventListener('blur', hide);
  }
}
