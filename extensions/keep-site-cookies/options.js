import { createSettings, loadSettings } from "./settings.js";

const form = document.querySelector("form");
const controls = form.querySelector("fieldset");
const domains = document.querySelector("#domains");
const enabled = document.querySelector("#enabled");
const error = document.querySelector("#domain-error");
const status = document.querySelector("#status");

document.querySelector("#version").textContent = chrome.runtime.getManifest().version_name;

function updateToggle() {
  enabled.disabled = domains.value.trim() === "";
  if (enabled.disabled) enabled.checked = false;
}

function render(settings) {
  domains.value = settings.domains.join("\n");
  enabled.checked = settings.enabled;
  updateToggle();
}

domains.addEventListener("input", () => {
  domains.removeAttribute("aria-invalid");
  error.hidden = true;
  status.textContent = "";
  updateToggle();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  let settings;
  try {
    settings = createSettings(domains.value, enabled.checked);
  } catch (problem) {
    domains.setAttribute("aria-invalid", "true");
    error.textContent = problem.message;
    error.hidden = false;
    domains.focus();
    return;
  }

  controls.disabled = true;
  status.textContent = "Saving…";
  try {
    await chrome.storage.local.set({ settings });
    render(settings);
    status.textContent = "Saved";
  } catch {
    status.textContent = "Could not save settings. Try again.";
  } finally {
    controls.disabled = false;
  }
});

try {
  render(await loadSettings());
  status.textContent = "";
  controls.disabled = false;
} catch {
  status.textContent = "Could not load settings. Open the extension again to retry.";
}
