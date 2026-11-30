// Pro license: checks a Gumroad license key and remembers the result in chrome.storage.
// Checking happens only when you activate, then about once a week (works offline in between).

import { GUMROAD_PRODUCT_ID, MAX_ACTIVATIONS, PERSONAL_FULL } from "./config.js";

const VERIFY_URL = "https://api.gumroad.com/v2/licenses/verify";
const RECHECK_MS = 7 * 24 * 3600 * 1000;
export const GUMROAD_ORIGIN = "https://api.gumroad.com/*";

async function verify(key, increment) {
  const body = new URLSearchParams({
    product_id: GUMROAD_PRODUCT_ID,
    license_key: key,
    increment_uses_count: increment ? "true" : "false",
  });
  let r;
  try {
    r = await fetch(VERIFY_URL, { method: "POST", body });
  } catch {
    return { network: true };
  }
  let json = {};
  try { json = await r.json(); } catch { /* not JSON */ }
  return { httpStatus: r.status, json };
}

function badPurchase(p) {
  if (!p) return null;
  if (p.refunded) return "This purchase was refunded.";
  if (p.chargebacked || (p.disputed && !p.dispute_won)) return "This purchase was disputed.";
  if (p.product_id && GUMROAD_PRODUCT_ID && p.product_id !== GUMROAD_PRODUCT_ID) return "That key is for a different product.";
  return null;
}

export async function getLicense() {
  return (await chrome.storage.local.get({ license: null })).license;
}

export async function isPro() {
  if (PERSONAL_FULL) return true;
  const lic = await getLicense();
  return !!lic?.active;
}

/** Called when the user pastes a key. Returns { ok, error?, license? }. */
export async function activate(rawKey) {
  const key = (rawKey || "").trim();
  if (!GUMROAD_PRODUCT_ID) return { ok: false, error: "Pro isn't on sale yet." };
  if (!key) return { ok: false, error: "Paste the license key from your Gumroad receipt." };
  const res = await verify(key, true);
  if (res.network) return { ok: false, error: "Couldn't reach Gumroad. Check your internet and try again." };
  const { json } = res;
  if (!json.success) return { ok: false, error: json.message || "That license key isn't valid." };
  const bad = badPurchase(json.purchase);
  if (bad) return { ok: false, error: bad };
  if ((json.uses || 0) > MAX_ACTIVATIONS) {
    return { ok: false, error: `This key is already used on ${MAX_ACTIVATIONS} computers. Contact support to reset it.` };
  }
  const license = { active: true, key, email: json.purchase?.email || "", activatedAt: Date.now(), checkedAt: Date.now() };
  await chrome.storage.local.set({ license });
  return { ok: true, license };
}

/** Re-checks the key about once a week. Only removes Pro when Gumroad clearly says the key is no longer valid. */
export async function recheck(force = false) {
  const lic = await getLicense();
  if (!lic?.active || !GUMROAD_PRODUCT_ID) return lic;
  if (!force && Date.now() - (lic.checkedAt || 0) < RECHECK_MS) return lic;
  const res = await verify(lic.key, false);
  if (res.network || res.httpStatus >= 500 || res.httpStatus === 429) return lic; // try again later
  const bad = res.json.success ? badPurchase(res.json.purchase) : (res.json.message || "This license key is no longer valid.");
  const next = bad ? { ...lic, active: false, problem: bad, checkedAt: Date.now() } : { ...lic, checkedAt: Date.now(), problem: null };
  await chrome.storage.local.set({ license: next });
  return next;
}

export async function removeLicense() {
  await chrome.storage.local.remove("license");
}
