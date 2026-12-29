/* Accounts. They live in this browser only: there is no FloodGuard server, so nothing here is sent anywhere.
   To move to a real backend, set window.FLOODGUARD_AUTH to an object with the same five functions. */
const KEY = "fg-accounts", NOW = "fg-session", enc = new TextEncoder(), hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const read = (s, k) => { try { return JSON.parse(s.getItem(k)); } catch { return null; } };
const write = (s, k, v) => { try { v == null ? s.removeItem(k) : s.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
/** A public building near the river, not a home: what guests and judges try first. */
export const SAMPLE = { name: "Bowie Middle School, 700 Plantation Dr, Richmond", lon: -95.71786, lat: 29.6263 };
async function hash(password, salt) {
  const k = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(salt), iterations: 310000 }, k, 256));
}
const local = {
  /** address: {name, lon, lat} or null. Throws Error with a message fit to show. */
  async signUp({ name, email, password, address = null }) {
    const id = email.trim().toLowerCase(), all = read(localStorage, KEY) || {};
    if (!name.trim()) throw Error("Enter your name."); if (!/^\S+@\S+\.\S+$/.test(id)) throw Error("Enter a full email address, like name@example.com."); if (password.length < 8) throw Error("Use a password with at least 8 characters.");
    if (all[id]) throw Error("This email already has an account in this browser. Sign in instead.");
    const salt = hex(crypto.getRandomValues(new Uint8Array(16))); all[id] = { name: name.trim(), email: id, salt, hash: await hash(password, salt), address };
    if (!write(localStorage, KEY, all)) throw Error("This browser won't save accounts. Continue as a guest instead."); write(localStorage, NOW, { id }); return local.user();
  },
  async signIn({ email, password }) {
    const id = email.trim().toLowerCase(), a = (read(localStorage, KEY) || {})[id];
    if (!a || await hash(password, a.salt) !== a.hash) throw Error("That email and password don't match an account in this browser."); write(localStorage, NOW, { id }); return local.user();
  },
  guest() { write(localStorage, NOW, null); write(sessionStorage, NOW, { guest: true, address: SAMPLE }); return local.user(); },
  /** {name, email, guest, address} or null */
  user() {
    const g = read(sessionStorage, NOW), s = read(localStorage, NOW), a = s && (read(localStorage, KEY) || {})[s.id];
    return a ? { name: a.name, email: a.email, guest: false, address: a.address } : g?.guest ? { name: "Guest", email: null, guest: true, address: g.address } : null;
  },
  setAddress(address) {
    const s = read(localStorage, NOW), all = read(localStorage, KEY) || {};
    if (s && all[s.id]) { all[s.id].address = address; return write(localStorage, KEY, all); } return write(sessionStorage, NOW, { guest: true, address });
  },
  signOut() { write(localStorage, NOW, null); write(sessionStorage, NOW, null); }
};
export const Session = globalThis.FLOODGUARD_AUTH || local;
const PAGES = [["map.html", "Flood map"], ["evacuate.html", "Evacuate"], ["intelligence.html", "How it works"], ["valley.html", "3D view"]];
/** Fills <header class="topbar"> on every page. current: file name of this page. */
export function header(current) {
  const h = document.querySelector(".topbar"), el = (t, x, c) => { const e = document.createElement(t); if (x != null) e.textContent = x; if (c) e.className = c; return e; }, u = Session.user();
  const n = el("a", "FloodGuard", "name"), nav = el("nav"), w = el("div", null, "who"), b = el("button", u ? "Sign out" : "Sign in"); n.href = "map.html"; nav.setAttribute("aria-label", "Pages");
  for (const [f, t] of PAGES) { const a = el("a", t); a.href = f; if (f === current) a.setAttribute("aria-current", "page"); nav.append(a); }
  b.onclick = () => { Session.signOut(); location.href = "index.html"; }; w.append(el("span", u ? u.guest ? "Guest" : u.name : ""), b); h.replaceChildren(n, nav, w); return u;
}
/** Links between pages carry the spot: evacuate.html?lon=&lat=&name=&level= */
export const link = (page, { lon, lat, name, level } = {}) => { const p = new URLSearchParams(); if (lon != null) { p.set("lon", lon.toFixed(5)); p.set("lat", lat.toFixed(5)); } if (name) p.set("name", name); if (level != null) p.set("level", level); return p.size ? `${page}?${p}` : page; };
export const spotFromUrl = () => { const p = new URLSearchParams(location.search), lon = +p.get("lon"), lat = +p.get("lat"); return p.has("lon") && Number.isFinite(lon) && Number.isFinite(lat) ? { lon, lat, name: p.get("name") || "The spot you picked", level: p.has("level") ? +p.get("level") : null } : null; };
