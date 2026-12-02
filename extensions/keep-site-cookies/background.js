import { loadSettings } from "./settings.js";

chrome.runtime.onStartup.addListener(async () => {
  const { domains, enabled } = await loadSettings();
  if (!enabled) return;

  const excludeOrigins = domains.map((domain) => `https://${domain}`);
  await chrome.browsingData.removeCookies({ excludeOrigins });
});
