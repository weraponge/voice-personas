/*
 * Small pieces every screen uses: making elements, icons, the toast, the
 * "are you sure?" box and saving a text file.
 */
(function () {
  'use strict';

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const $ = (id) => document.getElementById(id);

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  /** An icon from the sprite in index.html. */
  function icon(name) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ico');
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS(SVG_NS, 'use');
    use.setAttribute('href', '#i-' + name);
    svg.appendChild(use);
    return svg;
  }

  /** A round button that shows only an icon. */
  function iconButton(name, label, cls) {
    const b = el('button', 'btn quiet icon' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.appendChild(icon(name));
    return b;
  }

  let toastTimer = 0;
  function toast(text, bad) {
    const box = $('toast');
    box.textContent = text;
    box.classList.toggle('bad', !!bad);
    box.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, bad ? 7000 : 3200);
  }

  /**
   * "Are you sure?" Resolves true when the user confirms.
   * The answer is settled in the click itself. A dialog's own close event can
   * arrive a frame later (much later in a background tab), and an answer that
   * waited for it could be picked up by the next question.
   */
  let settleConfirm = null;   // answers the question on screen, if there is one
  function confirmBox(title, body, yes) {
    const dialog = $('confirmDialog');
    if (settleConfirm) settleConfirm(false);
    $('confirmTitle').textContent = title;
    $('confirmBody').textContent = body;
    $('btnConfirmYes').textContent = yes;
    return new Promise((resolve) => {
      const settle = (answer) => {
        if (settleConfirm !== settle) return;
        settleConfirm = null;
        if (dialog.open) dialog.close();
        resolve(answer);
      };
      settleConfirm = settle;
      if (!dialog.open) dialog.showModal();
      $('btnConfirmNo').focus();
    });
  }
  // "cancel" is the Escape key.
  $('btnConfirmYes').addEventListener('click', () => { if (settleConfirm) settleConfirm(true); });
  $('btnConfirmNo').addEventListener('click', () => { if (settleConfirm) settleConfirm(false); });
  $('confirmDialog').addEventListener('cancel', () => { if (settleConfirm) settleConfirm(false); });

  /** A file name from a person's name. Letters and digits of any script, so a Thai or Japanese name survives. */
  const slug = (name, fallback) => String(name || '').toLowerCase().replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '') || fallback;

  /** Hand the user a text file to keep. */
  function saveText(filename, lines) {
    const blob = new Blob([lines.join('\r\n') + '\r\n'], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  window.VA = window.VA || {};
  window.VA.ui = { $: $, el: el, icon: icon, iconButton: iconButton, toast: toast, confirmBox: confirmBox, slug: slug, saveText: saveText };
})();
