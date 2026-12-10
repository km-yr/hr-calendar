// Przypomnienia mailowe dla Kalendarza wydarzeń HR.
// Czyta wydarzenia bezpośrednio z index.html (tablica MONTHS),
// szuka tych, które wypadają za 7 i za 3 dni, i wysyła maila.
// Nie trzeba tu niczego edytować – listę wydarzeń zmieniasz tylko w index.html.

import fs from "node:fs";
import vm from "node:vm";

const PLIK = process.env.CALENDAR_FILE || "index.html";
const WYPRZEDZENIA = [7, 3]; // ile dni przed wydarzeniem wysłać przypomnienie
const STREFA = "Europe/Warsaw";

// ---------- 1. Odczyt wydarzeń z index.html ----------
function wczytajKalendarz(sciezka) {
  const html = fs.readFileSync(sciezka, "utf8");

  const rokMatch = html.match(/const\s+YEAR\s*=\s*(\d{4})/);
  if (!rokMatch) throw new Error("Nie znalazłem 'const YEAR = ...' w " + sciezka);
  const rok = Number(rokMatch[1]);

  const start = html.search(/const\s+MONTHS\s*=\s*\[/);
  if (start < 0) throw new Error("Nie znalazłem 'const MONTHS = [' w " + sciezka);
  const otwarcie = html.indexOf("[", start);

  // Znajdź pasujący nawias zamykający, pomijając teksty w cudzysłowach
  let glebokosc = 0, i = otwarcie, cudzyslow = null;
  for (; i < html.length; i++) {
    const z = html[i];
    if (cudzyslow) {
      if (z === "\\") { i++; continue; }
      if (z === cudzyslow) cudzyslow = null;
      continue;
    }
    if (z === '"' || z === "'" || z === "`") { cudzyslow = z; continue; }
    if (z === "[") glebokosc++;
    else if (z === "]" && --glebokosc === 0) break;
  }
  const kod = html.slice(otwarcie, i + 1);
  const miesiace = vm.runInNewContext("(" + kod + ")", {}, { timeout: 1000 });
  return { rok, miesiace };
}

// ---------- 2. Daty w polskiej strefie czasowej ----------
function dzisiajWPolsce() {
  if (process.env.TEST_DATE) return process.env.TEST_DATE; // np. 2027-01-11 do testów
  return new Intl.DateTimeFormat("en-CA", { timeZone: STREFA }).format(new Date()); // RRRR-MM-DD
}
function dodajDni(iso, dni) {
  const d = new Date(iso + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + dni);
  return d.toISOString().slice(0, 10);
}
function ladnaData(iso) {
  return new Intl.DateTimeFormat("pl-PL", {
    weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
  }).format(new Date(iso + "T12:00:00Z"));
}
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// ---------- 3. Szukanie wydarzeń ----------
const { rok, miesiace } = wczytajKalendarz(PLIK);
const dzis = dzisiajWPolsce();

const wszystkie = [];
miesiace.forEach((m, idx) => {
  (m.events || []).forEach((e) => {
    if (!e.day) return; // termin do ustalenia – pomijamy
    const iso = `${rok}-${String(idx + 1).padStart(2, "0")}-${String(e.day).padStart(2, "0")}`;
    wszystkie.push({ ...e, iso, miesiac: m.name, kolor: m.color, tekst: m.text });
  });
});

const doWyslania = [];
for (const dni of WYPRZEDZENIA) {
  const cel = dodajDni(dzis, dni);
  wszystkie.filter((e) => e.iso === cel).forEach((e) => doWyslania.push({ ...e, dni }));
}

console.log(`Dziś (${STREFA}): ${dzis}. Wydarzeń z datą w kalendarzu: ${wszystkie.length}.`);
if (!doWyslania.length) {
  console.log("Brak wydarzeń za 7 ani za 3 dni – nic nie wysyłam.");
  process.exit(0);
}
doWyslania.forEach((e) => console.log(`→ za ${e.dni} dni: ${e.iso} ${e.title}`));

// ---------- 4. Treść maila ----------
const LINK = process.env.CALENDAR_URL || "";
const naglowek = (dni) => (dni === 7 ? "Za tydzień" : `Za ${dni} dni`);

const temat =
  doWyslania.length === 1
    ? `${naglowek(doWyslania[0].dni)}: ${doWyslania[0].title} (${doWyslania[0].iso.split("-").reverse().join(".")})`
    : `Kalendarz HR: zbliża się ${doWyslania.length} wydarzeń`;

const karty = doWyslania.map((e) => `
  <tr><td style="padding:0 0 16px">
    <table width="100%" cellpadding="0" cellspacing="0" style="border-radius:12px;overflow:hidden;border:1px solid #e5e2dd">
      <tr><td style="background:${esc(e.kolor)};color:${esc(e.tekst)};padding:12px 20px;font-size:13px;font-weight:bold;letter-spacing:.05em;text-transform:uppercase">
        ${esc(naglowek(e.dni))} · ${esc(ladnaData(e.iso))}
      </td></tr>
      <tr><td style="padding:16px 20px;background:#ffffff">
        <div style="font-size:20px;font-weight:bold;color:#1f2a2f;margin-bottom:6px">${esc(e.title)}</div>
        ${e.desc ? `<div style="font-size:15px;color:#4a5559;line-height:1.5">${esc(e.desc)}</div>` : ""}
        ${e.tag ? `<div style="margin-top:10px"><span style="display:inline-block;font-size:12px;font-weight:bold;padding:3px 10px;border-radius:999px;background:#eef1f2;color:#1f2a2f">${esc(e.tag)}</span></div>` : ""}
      </td></tr>
    </table>
  </td></tr>`).join("");

const html = `<!DOCTYPE html><html><body style="margin:0;background:#f4f2ee;font-family:Segoe UI,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
  <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%">
    <tr><td style="padding:0 0 18px;font-size:22px;font-weight:bold;color:#1f2a2f">Kalendarz wydarzeń HR ${rok} – przypomnienie</td></tr>
    ${karty}
    ${LINK ? `<tr><td style="padding:4px 0 0"><a href="${esc(LINK)}" style="display:inline-block;background:#1f2a2f;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:8px;font-weight:bold">Otwórz kalendarz</a></td></tr>` : ""}
    <tr><td style="padding:20px 0 0;font-size:12px;color:#8a9295">Wiadomość wysłana automatycznie z kalendarza HR (GitHub Actions).</td></tr>
  </table>
</td></tr></table></body></html>`;

const tekst = doWyslania
  .map((e) => `${naglowek(e.dni)} (${ladnaData(e.iso)}): ${e.title}${e.desc ? "\n" + e.desc : ""}`)
  .join("\n\n") + (LINK ? `\n\nKalendarz: ${LINK}` : "");

// ---------- 5. Wysyłka ----------
if (process.env.DRY_RUN === "1") {
  console.log("\n[DRY_RUN] Temat: " + temat + "\n\n" + tekst);
  fs.writeFileSync("podglad-maila.html", html);
  process.exit(0);
}

const wymagane = ["SMTP_HOST", "SMTP_USER", "SMTP_PASS", "MAIL_TO"];
const brak = wymagane.filter((k) => !process.env[k]);
if (brak.length) {
  console.error("Brakuje sekretów: " + brak.join(", ") + ". Dodaj je w Settings → Secrets and variables → Actions.");
  process.exit(1);
}

const nodemailer = (await import("nodemailer")).default;
const port = Number(process.env.SMTP_PORT || 587);
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port,
  secure: port === 465,
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
});

await transporter.sendMail({
  from: process.env.MAIL_FROM || `"Kalendarz HR" <${process.env.SMTP_USER}>`,
  to: process.env.MAIL_TO, // kilka adresów: oddziel przecinkami
  subject: temat,
  text: tekst,
  html,
});
console.log("Mail wysłany do: " + process.env.MAIL_TO);
