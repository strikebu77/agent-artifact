globalThis.checkboxControl = function (text, checked, onChange) {
  const label = document.createElement('label');
  label.className = 'checkbox';
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = checked;
  checkbox.onchange = () => onChange(checkbox.checked);
  label.append(checkbox, text);
  return { label, checkbox };
};
