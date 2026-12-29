/* First page. The form works on its own; the river status and the 3D valley arrive when they are ready. */
import { Session, SAMPLE } from "./session.js";
const $ = id => document.getElementById(id), NEXT = "map.html", AREA = [-96.10, 29.34, -95.50, 29.80], MINOR = 45, LO = 6, HI = 56, HARVEY = 55.2;
const ft = v => `${(+v).toFixed(1).replace(/\.0$/, "")} ft`, go = () => { location.href = NEXT; };

/* ---------- account ---------- */
const me = Session.user(), who = me && !me.guest ? me.name : null;
if (who) { $("guest").textContent = `Continue as ${who}`; $("guestnote").textContent = "You are signed in on this browser. "; const b = document.createElement("button"); b.type = "button"; b.className = "text"; b.textContent = "Sign out"; b.onclick = () => { Session.signOut(); location.reload(); }; $("guestnote").append(b); }
else $("guestnote").textContent = "Nothing to fill in. Starts at Bowie Middle School in Richmond, so you can try it right away.";
$("guest").onclick = () => { if (!who) Session.guest(); go(); };

const tabs = ["new", "in"], tab = id => { for (const t of tabs) { const on = t === id, b = $(`t-${t}`); b.setAttribute("aria-selected", on); b.tabIndex = on ? 0 : -1; $(t).hidden = !on; } };
for (const t of tabs) { $(`t-${t}`).onclick = () => tab(t); $(`t-${t}`).onkeydown = e => { if (["ArrowLeft", "ArrowRight"].includes(e.key)) { const o = tabs[1 - tabs.indexOf(t)]; tab(o); $(`t-${o}`).focus(); } }; }
for (const b of document.querySelectorAll(".pass button")) b.onclick = () => { const i = b.previousElementSibling, on = i.type === "password"; i.type = on ? "text" : "password"; b.textContent = on ? "Hide" : "Show"; b.setAttribute("aria-pressed", on); b.setAttribute("aria-label", on ? "Hide password" : "Show password"); };

function fail(form, text, input) { const p = form.querySelector(".err"); p.textContent = text; p.hidden = !text; for (const i of form.querySelectorAll("input")) i.removeAttribute("aria-invalid"); if (input) { p.id = `${form.id}-err`; input.setAttribute("aria-invalid", true); input.setAttribute("aria-errormessage", p.id); input.closest(".field").after(p); input.focus(); } else if (text) form.querySelector(".go").before(p); }
const wait = (form, text) => { const b = form.querySelector(".go"); b.dataset.t ??= b.textContent; b.textContent = text || b.dataset.t; b.setAttribute("aria-disabled", !!text); form.busy = !!text; };

let found = null; const addr = $("n-addr"), forget = () => { found = null; $("match").hidden = true; $("new").querySelector(".go").hidden = false; };
$("sample").textContent = "Use a sample: Bowie Middle School"; $("sample").onclick = () => { forget(); addr.value = SAMPLE.name; $("new").querySelector(".go").focus(); };
addr.oninput = forget; $("nomatch").onclick = () => { forget(); addr.focus(); addr.select(); };

$("new").onsubmit = async e => {
  e.preventDefault(); const f = e.target; if (f.busy) return; const name = $("n-name").value, email = $("n-email").value, password = $("n-pass").value, q = addr.value.trim(); fail(f, "");
  if (!name.trim()) return fail(f, "Enter your name.", $("n-name")); if (!/^\S+@\S+\.\S+$/.test(email.trim())) return fail(f, "Enter a full email address, like name@example.com.", $("n-email")); if (password.length < 8) return fail(f, "Use a password with at least 8 characters.", $("n-pass"));
  let address = null;
  if (q === SAMPLE.name) address = SAMPLE; else if (q) {
    if (found?.q !== q) {
      wait(f, "Finding your address…"); let p; try { p = await Adapters.place(q, AREA); } catch { return fail(f, "Address search isn't answering. Clear this box to go on; you can search again on the map.", addr); } finally { wait(f); }
      if (addr.value.trim() !== q) return; if (!p) return fail(f, "We couldn't find that near the Brazos in Fort Bend County. Check the street and city, or leave this empty.", addr);
      found = { q, p }; $("matchname").textContent = p.name; $("match").hidden = false; f.querySelector(".go").hidden = true; $("match").querySelector(".btn").focus(); return;
    }
    address = found.p;
  }
  wait(f, "Creating your account…"); try { await Session.signUp({ name, email, password, address }); go(); } catch (x) { wait(f); if ($("match").hidden === false) forget(); fail(f, x.message, /email/i.test(x.message) ? $("n-email") : null); }
};
$("in").onsubmit = async e => {
  e.preventDefault(); const f = e.target; if (f.busy) return; fail(f, ""); const email = $("i-email").value, password = $("i-pass").value;
  if (!email.trim()) return fail(f, "Enter your email.", $("i-email")); if (!password) return fail(f, "Enter your password.", $("i-pass"));
  wait(f, "Signing in…"); try { await Session.signIn({ email, password }); go(); } catch (x) { wait(f); fail(f, x.message, $("i-pass")); }
};

/* ---------- this week's river ---------- */
const short = d => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }), weekday = d => new Date(`${d.slice(0, 10)}T12:00`).toLocaleDateString("en-US", { weekday: "long" }), most = (a, k) => a.reduce((x, y) => y[k] > x[k] ? y : x);
let river = null, touched = false;
(async () => {
  const [f, r, o] = await Promise.all([Adapters.forecast(), Adapters.river(), Adapters.official()].map(p => p.catch(() => null))), say = (h, p, bad) => { $("verdict").textContent = h; $("verdict").classList.toggle("bad", !!bad); $("live").textContent = p; };
  const now = r?.level ?? f?.river.level ?? null; river = now; if (V && now != null && !touched) V.setLevel(now, { animate: true });
  const at = now == null ? "The river gauge isn't answering." : `The Brazos at Richmond is at ${ft(now)}. It floods at ${MINOR} ft.`;
  if (now >= MINOR) return say("The Brazos is flooding now", `${at} Check your address, then look at your way out.`, true);
  if (!f) return say("This week's forecast isn't loading", `${at} See water.noaa.gov for the official forecast.`);
  const p = most(f.days, "level"), n = o?.length ? most(o, "level") : null, hrs = (Date.now() - new Date(f.made)) / 36e5, old = hrs > 12 ? ` This forecast is ${Math.round(hrs)} hours old.` : "", rain = most(f.rain, "inches");
  if (p.level >= MINOR || n?.level >= MINOR) { const d = [p.level >= MINOR && f.days.find(d => d.level >= MINOR).day, n?.level >= MINOR && o.find(x => x.level >= MINOR).time].filter(Boolean).sort()[0]; return say(`River flooding possible by ${weekday(d)}`, `${at} It could reach ${ft(Math.max(p.level, n?.level ?? 0))}.${old}`, true); }
  if (p.high >= MINOR) return say("River flooding can't be ruled out this week", `${at} It could reach ${ft(p.high)} by ${weekday(p.day)}.${old}`);
  if (rain.inches >= 3) return say(`Street flooding possible ${weekday(rain.day)}`, `${rain.inches.toFixed(1)} inches of rain are forecast. ${at}${old}`);
  say(`No river flooding expected through ${short(f.days.at(-1).day)}`, at + old);
})();

/* ---------- the valley ---------- */
let V = null, shown = 8.5; const wide = matchMedia("(min-width:901px)"), pad = () => wide.matches ? [$("account").offsetWidth + 40, Math.min(300, $("sheet").offsetHeight * .7)] : [0, 0];
const what = l => l >= 55 ? "Hurricane Harvey, 2017" : l >= 50 ? "Major flooding" : l >= 48 ? "Moderate flooding" : l >= 45 ? "Minor flooding" : "Below flood level", raised = () => shown > 45;
function draw(l) {
  l = Math.round(l * 10) / 10; shown = l; const p = Math.max(0, Math.min(100, (l - LO) / (HI - LO) * 100)), n = V?.homes(l), bar = $("level"); $("ft").textContent = ft(l); $("what").textContent = what(l); $("what").classList.toggle("bad", l >= 45); bar.value = l; bar.style.setProperty("--p", `${p}%`); bar.setAttribute("aria-valuetext", `${l.toFixed(1)} feet, ${what(l)}`);
  $("harvey").textContent = raised() ? "Back to today" : "Raise it to Harvey"; $("homes").textContent = n ? `The river could reach ${n.toLocaleString("en-US")} buildings in this model, marked in red, if levees hold.` : "Drag to raise the river and see which land it reaches.";
}
for (const [v, t, c] of [[45, "Floods at 45", "end"], [HARVEY, "Harvey", "end"]]) { const i = document.createElement("i"), p = (v - LO) / (HI - LO); i.textContent = t; i.className = c; i.style.left = `calc(${p * 100}% + ${11 - p * 22 + (c ? 11 : 0)}px)`; $("river").append(i); }
$("level").oninput = e => { touched = true; V?.setLevel(+e.target.value); };
$("harvey").onclick = () => { touched = true; V?.setLevel(raised() ? Math.max(LO, river ?? 8.5) : HARVEY, { animate: 4200 }); };
const start = async () => { try { const { valley } = await import("./valley3d.js"); V = await valley($("scene"), { view: "valley", level: river ?? 8.5, controls: "page", pad: pad(), onlevel: draw }); if (!V.ok) { $("try").hidden = true; return; } { $("level").disabled = $("harvey").disabled = false; draw(V.level); if (river != null && !touched) V.setLevel(river); new ResizeObserver(() => V.setPad(pad())).observe($("account")); } } catch (e) { console.error(e); $("try").hidden = true; } };
const soon = globalThis.requestIdleCallback || (f => setTimeout(f, 200)); document.readyState === "complete" ? soon(start) : addEventListener("load", () => soon(start), { once: true });
