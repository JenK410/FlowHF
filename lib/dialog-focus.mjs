/** Contain a modal without changing the underlying feature's state. */
export function containDialog(dialog, trigger, dismiss) {
  const doc = dialog.ownerDocument;
  const overflow = doc.body.style.overflow;
  const suppressed = [];
  for (let branch = dialog; branch.parentElement; branch = branch.parentElement) {
    for (const sibling of branch.parentElement.children) {
      if (sibling !== branch) {
        suppressed.push([sibling, sibling.inert]);
        sibling.inert = true;
      }
    }
    if (branch.parentElement === doc.body) break;
  }
  const controls = () => [...dialog.querySelectorAll('button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex="0"]')]
    .filter((element) => !element.hidden && element.getClientRects().length);
  const focusFirst = () => (controls()[0] || dialog).focus();
  const keydown = (event) => {
    if (event.key === 'Escape') { event.preventDefault(); dismiss(); return; }
    if (event.key !== 'Tab') return;
    const items = controls();
    const first = items[0], last = items.at(-1);
    if (!items.length) { event.preventDefault(); dialog.focus(); }
    else if (event.shiftKey && (doc.activeElement === first || !dialog.contains(doc.activeElement))) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && (doc.activeElement === last || !dialog.contains(doc.activeElement))) {
      event.preventDefault(); first.focus();
    }
  };
  const focusin = (event) => { if (!dialog.contains(event.target)) focusFirst(); };
  doc.body.style.overflow = 'hidden';
  doc.addEventListener('keydown', keydown);
  doc.addEventListener('focusin', focusin);
  focusFirst();
  return () => {
    doc.removeEventListener('keydown', keydown);
    doc.removeEventListener('focusin', focusin);
    for (const [element, inert] of suppressed) element.inert = inert;
    doc.body.style.overflow = overflow;
    if (trigger?.isConnected) trigger.focus();
  };
}
