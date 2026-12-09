// @ts-check
/**
 * DOM helpers. Text from the API, including what the LLM wrote, only ever
 * enters the page as text nodes or attribute values, never as HTML.
 */

/** @typedef {Node | string | number | null | undefined | false} Child */
/** @typedef {Record<string, string | number | boolean | null | undefined>} Attributes */

const ICONS = {
  arrow: "M5 12h14m-6-6l6 6-6 6",
  bridge: "M4 17h16M6 17V9m12 8V9M4 9c3-4 13-4 16 0",
  check: "M5 13l4 4L19 7",
  chevron: "M9 5l7 7-7 7",
  clock: "M12 7v5l3 2m6-2a9 9 0 11-18 0 9 9 0 0118 0z",
  lock: "M8 11V8a4 4 0 118 0v3M6 11h12v9H6z",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z",
  spinner: "M12 3a9 9 0 109 9",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 010 10h-3",
  warning: "M12 9v4m0 4h.01M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  x: "M6 6l12 12M18 6L6 18",
};

/**
 * The element with this id. Throws when the page doesn't have it or it is another kind of element.
 * @template {HTMLElement} T
 * @param {string} id
 * @param {new () => T} type
 * @returns {T}
 */
export function byId(id, type) {
  const node = document.getElementById(id);
  if (!(node instanceof type)) throw new Error(`#${id} is missing or is not the expected element.`);
  return node;
}

/**
 * Builds an element. `true` sets an empty attribute; null, undefined and false leave it out.
 * @template {keyof HTMLElementTagNameMap} K
 * @param {K} tag
 * @param {Attributes} [attributes]
 * @param {...(Child | Child[])} children
 * @returns {HTMLElementTagNameMap[K]}
 */
export function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === null || value === undefined || value === false) continue;
    node.setAttribute(name, value === true ? "" : String(value));
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    node.append(child instanceof Node ? child : String(child));
  }
  return node;
}

/**
 * Shows the `code` spans the coach writes as code. Every part stays a text node,
 * so nothing in the text is read as HTML.
 * @param {string} text
 * @returns {(string | HTMLElement)[]}
 */
export function withCode(text) {
  return text
    .split(/`([^`\n]+)`/)
    .map((part, index) => (index % 2 === 1 ? el("code", { class: "inline-code" }, part) : part))
    .filter((part) => part !== "");
}

/**
 * @param {keyof typeof ICONS} name
 * @param {string} [className]
 */
export function icon(name, className = "size-4") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `shrink-0 ${className}`);
  svg.append(path);
  return svg;
}

/**
 * Closes a modal dialog when its backdrop is clicked. Only a click on the backdrop
 * targets the dialog element itself, because the dialog's content fills it.
 * @param {HTMLDialogElement} dialog
 */
export function closeOnBackdrop(dialog) {
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
}

let toastTimer = 0;

/**
 * Shows a short message at the bottom of the page for a few seconds.
 * @param {string} message
 * @param {"info" | "error"} [tone]
 */
export function notify(message, tone = "info") {
  const toast = byId("toast", HTMLDivElement);
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.dataset.tone = tone;
  toast.hidden = false;
  toastTimer = window.setTimeout(() => (toast.hidden = true), tone === "error" ? 7000 : 4000);
}

/**
 * Runs a UI action. A failure becomes a toast instead of an unhandled rejection;
 * the button that started it, if any, is disabled until it settles.
 * @param {() => unknown} action
 * @param {HTMLButtonElement} [button]
 * @returns {Promise<void>}
 */
export async function guarded(action, button) {
  // An earlier error no longer describes what is on screen once the developer acts again.
  const toast = byId("toast", HTMLDivElement);
  if (toast.dataset.tone === "error") toast.hidden = true;
  if (button) button.disabled = true;
  try {
    await action();
  } catch (error) {
    notify(error instanceof Error ? error.message : String(error), "error");
  } finally {
    if (button) button.disabled = false;
  }
}

/**
 * A button that runs `action` through {@link guarded} when clicked.
 * @param {Attributes} attributes
 * @param {Child[]} children
 * @param {() => unknown} action
 */
export function actionButton(attributes, children, action) {
  const button = el("button", { type: "button", ...attributes }, ...children);
  button.addEventListener("click", () => void guarded(action, button));
  return button;
}

/**
 * Swaps a button's content for a spinner and a label while `work` runs.
 * @template T
 * @param {HTMLButtonElement} button
 * @param {string} label
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function busy(button, label, work) {
  const content = [...button.childNodes];
  button.replaceChildren(icon("spinner", "size-4 animate-spin"), label);
  try {
    return await work();
  } finally {
    button.replaceChildren(...content);
  }
}
