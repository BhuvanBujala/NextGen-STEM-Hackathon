/* Flood insurance facts by the kind of policy someone has. Every entry was read on its source page in December 2026.
   Company numbers are the ones FEMA's FloodSmart lists for flood insurers that serve Texas. */
export const SOURCES = {
  covered: ["FloodSmart: what's covered", "https://www.floodsmart.gov/whats-covered"],
  claim: ["FloodSmart: claims checklist", "https://www.floodsmart.gov/claims-checklist"],
  start: ["FloodSmart: start a claim", "https://www.floodsmart.gov/start"],
  buy: ["FloodSmart: buy a policy", "https://www.floodsmart.gov/get-insured/buy-a-policy"],
  contact: ["FloodSmart: contact", "https://www.floodsmart.gov/contact"],
  firms: ["FloodSmart: flood insurance providers", "https://www.floodsmart.gov/get-insured/flood-insurance-provider"],
  tdi: ["Texas Department of Insurance: flood insurance", "https://www.tdi.texas.gov/consumer/storms/flood-insurance.html"],
  tips: ["Texas Department of Insurance: claim tips after a flood", "https://tdi.texas.gov/blog/insurance-claim-tips-for-texas-flood-victims.html"],
  renters: ["Texas Department of Insurance: renters and floods", "https://tdi.texas.gov/blog/renter-flood-insurance.html"],
  opic: ["Texas Office of Public Insurance Counsel: flood basics", "https://www.opic.texas.gov/flood-insurance/basics/"],
  shop: ["Texas Office of Public Insurance Counsel: shopping guide", "https://www.opic.texas.gov/flood-insurance/shopping-guide/"],
  fema: ["FEMA: help for individuals", "https://www.fema.gov/assistance/individual"]
};
const NFIP = ["877-336-2627", "National Flood Insurance Program"], TDI = ["800-252-3439", "Texas Department of Insurance"], FEMA = ["800-621-3362", "FEMA disaster assistance"];
/** Car cover doesn't depend on the home policy. */
export const CAR = { text: "Your car: flood damage is covered if your auto policy has comprehensive coverage, and not if it is liability only.", source: "opic" };
const CLAIM = ["Photograph everything, including the water line, before you clean up.", "Report the claim to your insurer as soon as you can. An adjuster should contact you within 48 hours.", "Send all your paperwork within 60 days of the flood. If money is tight, ask for an advance."];
export const PLANS = [
  { id: "nfip", name: "Federal flood policy (NFIP)", firm: true, answer: "Covered, up to your policy's limits.",
    covers: ["The building, up to $250,000", "Belongings, up to $100,000, if you bought contents coverage"], not: ["Hotel or rent while you repair", "Cars, fences, decks, pools and landscaping", "Cash and valuable papers", "Mold"],
    wait: "New policies start 30 days after you buy them. There is no wait if you buy when you take out or renew a mortgage.", before: ["Check that you have contents coverage. It is separate from the building.", "Save your policy number and photos of each room on your phone."],
    claim: CLAIM, call: [NFIP], sources: ["covered", "claim", "start", "buy", "tdi"] },
  { id: "private", name: "Private flood policy or add-on", answer: "Covered, but limits and rules differ by company.",
    covers: ["Anything from about $10,000 in total to more than NFIP offers", "Sometimes hotel or rent while you can't live at home"], not: ["Whatever your own policy excludes. Ask whether it matches NFIP coverage."],
    wait: "Most flood policies in Texas start after 30 days. Check yours.", before: ["Find your limits, deductible and start date on the first page of the policy.", "Ask if it pays for living somewhere else."],
    claim: ["Photograph everything, including the water line, before you clean up.", "Call the claims number on your policy. Deadlines are set by your policy, so ask for them."], call: [TDI], sources: ["shop", "tips"] },
  { id: "home", name: "Homeowners policy only", answer: "Most home policies don't cover flood damage.",
    covers: ["Often wind damage and fallen tree limbs from the same storm"], not: ["Water rising from the river, creeks or heavy rain"],
    wait: "If you buy flood insurance now, it usually starts in 30 days, so it won't help with a flood already on the way.", before: ["Ask your agent if your policy includes flood. A few do.", "If not, ask for a flood quote, or call the NFIP."],
    claim: ["Report wind damage to your home insurer.", "Ask for a written denial for the flood damage. You may need it to apply for federal help.", "Apply to FEMA if a disaster is declared."], call: [NFIP, FEMA], sources: ["tdi", "tips", "buy", "fema"] },
  { id: "rent", name: "Renters policy only", answer: "Renters policies typically don't cover flood damage.",
    covers: ["Check your policy: a few do include flood"], not: ["Belongings damaged by rising water. Your landlord's policy doesn't cover them either."],
    wait: "Flood coverage for renters' belongings, up to $100,000, usually starts 30 days after you buy it.", before: ["Ask your agent for a contents-only flood policy, or call the NFIP.", "Photograph your belongings and keep the photos online."],
    claim: ["Ask your insurer for a written denial. You may need it to apply for federal help.", "Apply to FEMA if a disaster is declared. Renters can apply too."], call: [NFIP, FEMA], sources: ["renters", "covered", "shop", "tips"] },
  { id: "none", name: "No insurance", answer: "You may still be able to get federal help after a declared disaster.",
    covers: ["FEMA may help with temporary housing, basic home repairs and other serious needs"], not: ["FEMA aid covers basic needs. It is not a substitute for insurance and won't cover every loss."],
    wait: "Flood insurance bought today usually starts in 30 days.", before: ["Ask the NFIP which companies sell flood policies here. Renters can buy one too."],
    claim: ["Photograph the damage and keep receipts.", "Apply at DisasterAssistance.gov or by phone. Have your Social Security number, address and bank details ready."], call: [FEMA, NFIP], sources: ["fema", "tdi"] },
  { id: "unsure", name: "I'm not sure", answer: "Look for a separate flood policy. Most home and renters policies leave floods out.",
    covers: ["You are covered for floods only if a policy says so"], not: ["Assume flood damage isn't covered until your insurer confirms it"],
    wait: "New flood policies usually start in 30 days.", before: ["Look for the words \"flood\" or \"NFIP\" on the first page of your policy, or on your mortgage statement.", "If you can't find your insurer, call the NFIP or the state help line."],
    claim: ["Call your insurer or agent and ask if you have flood coverage.", "Photograph the damage while you wait."], call: [NFIP, TDI], sources: ["contact", "tips"] }
];
/** FloodSmart's list of companies that serve Texas, December 2026. */
export const FIRMS = [["Allied Trust", "844-200-2842"], ["Allstate", "855-435-7255"], ["American Bankers (Assurant)", "800-423-4403"], ["American Family", "800-692-6326"], ["American National (ANPAC)", "417-887-4990"], ["Centauri Specialty", "866-318-4113"], ["Cypress Property & Casualty", "877-560-5224"], ["Farmers", "833-351-1635"], ["Hartford", "860-547-7440"], ["Homesite", "800-466-3748"], ["Liberty Mutual", "800-225-8297"], ["National General", "800-462-2123"], ["NFIP Direct", "800-638-6620"], ["Philadelphia Indemnity", "877-672-7945"], ["QBE", "877-372-3996"], ["SafePoint", "877-858-7445"], ["Selective", "877-348-0552"], ["USAA", "800-531-8722"], ["Wright National Flood", "866-373-5663"]];
/** County and city alert sign-up pages, from https://www.fortbendcountytx.gov/alerts-warnings */
export const ALERTS = { county: "https://member.everbridge.net/453003085616997/new", text: ["FBCAlert", "888777"], about: "https://www.fortbendcountytx.gov/alerts-warnings" };
