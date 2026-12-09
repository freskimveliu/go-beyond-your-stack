// @ts-check
/**
 * The header's profile controls: pick a saved profile, start a new one, or delete the open one.
 *
 * @import { ProfileSummary } from "../../src/http/api-types.ts"
 */
import { byId, el, guarded } from "./dom.js";

const picker = byId("profile-picker", HTMLSelectElement);
const newButton = byId("new-profile", HTMLButtonElement);
const deleteButton = byId("delete-profile", HTMLButtonElement);
const dialog = byId("delete-dialog", HTMLDialogElement);
const dialogText = byId("delete-text", HTMLParagraphElement);
const cancelButton = byId("delete-cancel", HTMLButtonElement);
const confirmButton = byId("delete-confirm", HTMLButtonElement);

/**
 * @param {{
 *   onSelect: (profileId: string | null) => unknown,
 *   onDelete: () => unknown,
 * }} handlers `onSelect(null)` starts a new profile. `onDelete` runs after the developer confirms.
 */
export function mountSwitcher({ onSelect, onDelete }) {
  picker.addEventListener("change", () => void guarded(() => onSelect(picker.value || null)));
  newButton.addEventListener("click", () => void guarded(() => onSelect(null), newButton));

  deleteButton.addEventListener("click", () => dialog.showModal());
  cancelButton.addEventListener("click", () => dialog.close());
  // The dialog element itself is only hit by a click on its backdrop: its content fills it.
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  confirmButton.addEventListener("click", () => {
    void guarded(async () => {
      try {
        await onDelete();
      } finally {
        dialog.close();
      }
    }, confirmButton);
  });
}

/**
 * @param {readonly ProfileSummary[]} profiles
 * @param {string | null} selectedId
 */
export function renderSwitcher(profiles, selectedId) {
  picker.replaceChildren(
    el("option", { value: "" }, "New profile…"),
    ...profiles.map((profile) => el("option", { value: profile.id }, `${profile.name} → ${profile.goal}`)),
  );
  picker.value = selectedId ?? "";
  picker.hidden = profiles.length === 0;

  const selected = profiles.find((profile) => profile.id === selectedId);
  newButton.hidden = !selected;
  deleteButton.hidden = !selected;
  if (selected) {
    dialogText.textContent = `“${selected.name}” will be removed with its learning path and the progress recorded on it. This can't be undone.`;
  }
}
