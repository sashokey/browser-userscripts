const domainLabel = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/;
const emptySettings = { domains: [], enabled: false };

export function parseDomains(input) {
  const domains = new Set();
  const lines = input.split(/\r?\n/);

  for (const [index, raw] of lines.entries()) {
    const entry = raw.trim().replace(/^(?:\[\*\.\]|\*\.)/, "");
    if (!raw.trim()) continue;

    try {
      const url = new URL(entry.includes("://") ? entry : `https://${entry}`);
      const host = url.hostname.replace(/\.$/, "");
      const validHost = host.startsWith("[") || (host.length <= 253 && host.split(".").every((label) => domainLabel.test(label)));
      if (!validHost || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
        throw new Error();
      }
      domains.add(host);
    } catch {
      throw new Error(`Enter a valid domain or HTTP URL on line ${index + 1}.`);
    }
  }

  return [...domains];
}

export function createSettings(input, enabled) {
  const domains = parseDomains(input);
  return { domains, enabled: enabled === true && domains.length > 0 };
}

export async function loadSettings() {
  const { settings } = await chrome.storage.local.get("settings");
  const domains = settings?.domains;
  if (!Array.isArray(domains) || domains.some((domain) => typeof domain !== "string")) return emptySettings;

  try {
    const normalized = createSettings(domains.join("\n"), settings.enabled);
    const matches = domains.length === normalized.domains.length && domains.every((domain, index) => domain === normalized.domains[index]);
    return matches ? normalized : emptySettings;
  } catch {
    return emptySettings;
  }
}
