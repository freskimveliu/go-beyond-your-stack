// @ts-check
/**
 * A text field with a list of suggestions under it: type to narrow the list,
 * move with the arrow keys, choose with Enter or a click. It follows the ARIA
 * combobox pattern, so it works from the keyboard and with a screen reader.
 *
 * The field keeps holding plain text. Whoever reads it decides whether the
 * text names something valid.
 */
import { el } from "./dom.js";

/** @typedef {{ label: string, note?: string | null }} Suggestion */

export const LIST_CLASS =
  "absolute top-full left-0 z-10 mt-1 max-h-64 w-full min-w-56 overflow-y-auto rounded-xl bg-white p-1 text-sm shadow-lg ring-1 ring-slate-200";
export const OPTION_CLASS =
  "flex cursor-pointer items-baseline justify-between gap-3 rounded-lg px-3 py-2 text-slate-700 aria-selected:bg-indigo-50 aria-selected:text-indigo-950";

let lists = 0;

/**
 * @param {HTMLInputElement} input Its parent must be positioned (`relative`): the list is placed under the field.
 * @param {{
 *   suggest: (query: string) => readonly Suggestion[],
 *   onCommit?: () => void,
 * }} options `suggest("")` returns every choice. `onCommit` runs when Enter is pressed
 *   with the list closed, that is on a value that was already chosen; without it Enter is left to the form.
 * @returns {{ focus: () => void }} `focus` puts the cursor in the field without opening the list.
 */
export function mountCombobox(input, { suggest, onCommit }) {
  const host = input.parentElement;
  if (!host) throw new Error("A combobox field needs a parent element.");

  const list = el("ul", { id: `combobox-list-${++lists}`, role: "listbox", class: LIST_CLASS, hidden: true });
  host.append(list);
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", list.id);
  input.setAttribute("aria-expanded", "false");
  input.autocomplete = "off";

  /** @type {readonly Suggestion[]} */
  let shown = [];
  let active = -1;

  /** @param {boolean} typing True while the developer types: the list narrows to what matches. */
  function open(typing) {
    const query = input.value.trim();
    const all = suggest("");
    const chosen = all.findIndex((suggestion) => suggestion.label.toLowerCase() === query.toLowerCase());
    // Opening on a value that is already a choice shows every choice, like a select does.
    if (!typing && chosen >= 0) [shown, active] = [all, chosen];
    else [shown, active] = [suggest(query), 0];

    list.replaceChildren(
      ...(shown.length > 0
        ? shown.map((suggestion, index) => option(suggestion, index, typing || chosen < 0 ? query : ""))
        : [el("li", { class: "px-3 py-2 text-slate-500" }, `Nothing matches “${query}”.`)]),
    );
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    activate(active);
  }

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
  }

  /**
   * @param {Suggestion} suggestion
   * @param {number} index
   * @param {string} query
   */
  function option(suggestion, index, query) {
    const item = el(
      "li",
      { id: `${list.id}-${index}`, role: "option", class: OPTION_CLASS },
      el("span", {}, highlighted(suggestion.label, query)),
      suggestion.note ? el("span", { class: "shrink-0 text-xs text-slate-400" }, suggestion.note) : null,
    );
    item.addEventListener("click", () => choose(suggestion));
    item.addEventListener("pointermove", () => {
      if (active !== index) activate(index, false);
    });
    return item;
  }

  /**
   * @param {number} index
   * @param {boolean} [reveal] Scroll the list so the option is visible.
   */
  function activate(index, reveal = true) {
    active = shown.length === 0 ? -1 : (index + shown.length) % shown.length;
    for (const [position, item] of [...list.children].entries()) {
      item.setAttribute("aria-selected", String(position === active));
    }
    const item = list.children[active];
    if (!item) return input.removeAttribute("aria-activedescendant");
    input.setAttribute("aria-activedescendant", item.id);
    if (reveal) item.scrollIntoView({ block: "nearest" });
  }

  /** @param {Suggestion} suggestion */
  function choose(suggestion) {
    input.value = suggestion.label;
    close();
    // Setting a value from script fires no event, so anything listening for edits is told here.
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  let quiet = false;
  input.addEventListener("focus", () => {
    input.select();
    if (!quiet) open(false);
  });
  input.addEventListener("click", () => {
    if (list.hidden) open(false);
  });
  input.addEventListener("input", () => open(true));
  input.addEventListener("blur", close);
  // Pressing on the list must not take focus from the field, or the blur above closes it before the click lands.
  list.addEventListener("mousedown", (event) => event.preventDefault());

  input.addEventListener("keydown", (event) => {
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        if (list.hidden) open(false);
        else activate(active + (event.key === "ArrowDown" ? 1 : -1));
        return;
      }
      case "Enter": {
        const suggestion = list.hidden ? undefined : shown[active];
        if (suggestion) {
          event.preventDefault();
          choose(suggestion);
        } else if (onCommit) {
          event.preventDefault();
          close();
          onCommit();
        }
        return;
      }
      case "Escape": {
        if (list.hidden) return;
        event.preventDefault();
        close();
      }
    }
  });

  return {
    focus: () => {
      // The focus event fires inside focus(), so the flag covers exactly this call.
      quiet = true;
      input.focus();
      quiet = false;
    },
  };
}

/**
 * The label with the part that matches the query set apart.
 * @param {string} label
 * @param {string} query
 */
function highlighted(label, query) {
  const at = query ? label.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return [label];
  return [
    label.slice(0, at),
    el("mark", { class: "bg-transparent font-semibold text-indigo-600" }, label.slice(at, at + query.length)),
    label.slice(at + query.length),
  ];
}
