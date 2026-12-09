// @ts-check
/**
 * Draws a native <select> as a button with a list under it, styled like the skill
 * search, so every pick in the app looks the same and the open list is part of the
 * page. It follows the ARIA select-only combobox pattern: arrows, Home/End, Enter
 * or Space to choose, Escape to close.
 *
 * The <select> stays the source of truth, hidden: code goes on reading and setting
 * its value and listening for its change event, and the button follows.
 */
import { el, icon } from "./dom.js";
import { LIST_CLASS, OPTION_CLASS } from "./combobox.js";

const valueProperty = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value"));
const indexProperty = /** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "selectedIndex"));

let lists = 0;

/** @param {HTMLSelectElement} select */
export function enhanceSelect(select) {
  const id = `select-list-${++lists}`;
  const current = el("span", { class: "truncate" });
  const button = el(
    "button",
    {
      type: "button",
      role: "combobox",
      class: "input flex w-full cursor-pointer items-center justify-between gap-2 text-left",
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      "aria-controls": id,
    },
    current,
    icon("chevron", "size-4 shrink-0 rotate-90 text-slate-400"),
  );
  const list = el("ul", { id, role: "listbox", class: LIST_CLASS, hidden: true });
  // The select's width classes move to the wrapper; "input" is the button's own.
  const host = el("div", { class: `relative ${select.className.replace(/\binput\b/, "")}` }, button, list);
  select.after(host);
  select.style.display = "none";

  const label = select.labels[0];
  if (label) {
    label.id ||= `${select.id}-label`;
    button.setAttribute("aria-labelledby", label.id);
    label.addEventListener("click", (event) => {
      event.preventDefault();
      button.focus();
    });
  } else {
    button.setAttribute("aria-label", select.getAttribute("aria-label") ?? "");
  }

  let active = -1;

  function render() {
    host.hidden = select.hidden;
    button.disabled = select.disabled;
    current.textContent = select.selectedOptions[0]?.textContent ?? "";
    list.replaceChildren(
      ...[...select.options].map((option, index) =>
        el(
          "li",
          { id: `${id}-${index}`, role: "option", class: OPTION_CLASS, "aria-selected": String(index === active) },
          el("span", { class: option.selected ? "font-medium text-indigo-950" : "" }, option.textContent),
          option.selected ? icon("check", "size-4 shrink-0 text-indigo-600") : null,
        ),
      ),
    );
    if (active >= 0) button.setAttribute("aria-activedescendant", `${id}-${active}`);
    else button.removeAttribute("aria-activedescendant");
  }

  /** @param {number} index */
  function activate(index) {
    active = Math.max(0, Math.min(select.options.length - 1, index));
    render();
    list.children[active]?.scrollIntoView({ block: "nearest" });
  }

  function open() {
    list.hidden = false;
    button.setAttribute("aria-expanded", "true");
    activate(select.selectedIndex);
  }

  function close() {
    list.hidden = true;
    button.setAttribute("aria-expanded", "false");
    active = -1;
    render();
  }

  /** @param {number} index */
  function choose(index) {
    const changed = index !== select.selectedIndex;
    indexProperty.set?.call(select, index);
    close();
    if (changed) {
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  button.addEventListener("click", () => (list.hidden ? open() : close()));
  button.addEventListener("blur", close);
  button.addEventListener("keydown", (event) => {
    const last = select.options.length - 1;
    /** @type {Record<string, () => void>} */
    const keys = list.hidden
      ? { ArrowDown: open, ArrowUp: open, Enter: open, " ": open }
      : {
          ArrowDown: () => activate(active + 1),
          ArrowUp: () => activate(active - 1),
          Home: () => activate(0),
          End: () => activate(last),
          Enter: () => choose(active),
          " ": () => choose(active),
          Escape: close,
        };
    const action = keys[event.key];
    if (!action) return;
    event.preventDefault();
    action();
  });
  // Pressing on the list must not take focus from the button, or its blur closes the list first.
  list.addEventListener("mousedown", (event) => event.preventDefault());
  list.addEventListener("click", (event) => {
    const item = event.target instanceof Element ? event.target.closest("[role=option]") : null;
    if (item) choose([...list.children].indexOf(item));
  });

  // Code that sets the value, fills the options or hides the select is followed.
  Object.defineProperty(select, "value", {
    configurable: true,
    get: () => valueProperty.get?.call(select),
    set: (value) => {
      valueProperty.set?.call(select, value);
      render();
    },
  });
  Object.defineProperty(select, "selectedIndex", {
    configurable: true,
    get: () => indexProperty.get?.call(select),
    set: (index) => {
      indexProperty.set?.call(select, index);
      render();
    },
  });
  select.focus = (options) => button.focus(options);
  new MutationObserver(render).observe(select, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] });
  render();
}
