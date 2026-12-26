// Brings a part of the page to new HTML and leaves alone what is the same: a
// field keeps its cursor, a canvas its picture, a list its place.

const keyOf = (node) => node.getAttribute?.("data-key");

function morphNode(old, next) {
  if (old.nodeType !== next.nodeType || old.nodeName !== next.nodeName || keyOf(old) !== keyOf(next)) {
    old.replaceWith(next);
    return;
  }
  if (old.nodeType !== Node.ELEMENT_NODE) {
    if (old.nodeValue !== next.nodeValue) old.nodeValue = next.nodeValue;
    return;
  }
  // Marked `data-own`: what is typed there is in no play yet, only in the field.
  const isOwn = next.hasAttribute("data-own") && old.id === next.id;
  // What the page measured itself stays.
  for (const { name } of [...old.attributes]) if (!next.hasAttribute(name) && name !== "style") old.removeAttribute(name);
  for (const { name, value } of [...next.attributes]) if (old.getAttribute(name) !== value) old.setAttribute(name, value);
  if (old.nodeName === "TEXTAREA") {
    if (!isOwn && document.activeElement !== old && old.value !== next.value) old.value = next.value;
    return;
  }
  if (old.nodeName === "INPUT") {
    if (!isOwn && document.activeElement !== old && old.value !== next.value) old.value = next.value;
    old.checked = next.hasAttribute("checked");
    return;
  }
  if (old.nodeName !== "CANVAS") morphChildren(old, next);
}

function morphChildren(old, next) {
  const kept = new Map([...old.children].filter(keyOf).map((n) => [keyOf(n), n]));
  let at = old.firstChild;
  for (const want of [...next.childNodes]) {
    const same = kept.get(keyOf(want));
    if (same && same !== at) old.insertBefore(same, at);
    const now = same ?? at;
    if (!now || (!same && keyOf(now))) old.insertBefore(want, at);
    else {
      at = now.nextSibling;
      morphNode(now, want);
    }
  }
  while (at) {
    const gone = at;
    at = at.nextSibling;
    gone.remove();
  }
}

/** Shows `html` inside of `root`. */
export function morph(root, html) {
  const next = document.createElement("template");
  next.innerHTML = html;
  morphChildren(root, next.content);
}

const SIGNS = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (text) => String(text).replace(/[&<>"']/g, (c) => SIGNS[c]);
