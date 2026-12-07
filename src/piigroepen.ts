/**
 * Welke gevonden persoonsgegevens hetzelfde zijn, ook als ze anders
 * geschreven staan, zodat ze in een stuk dezelfde plaatshouder krijgen:
 *
 *   "Thomas de Vries", "de heer De Vries", "T. de Vries"  → [PERSOON 1]
 *   "06-12345678", "06 1234 5678", "+31 6 12345678"         → [TELEFOON 1]
 *   "NL91 ABNA 0417 1643 00", "NL91ABNA0417164300"          → [IBAN 1]
 *   "12 maart 1958", "12-03-1958"                           → [GEBOORTEDATUM 1]
 *
 * Bij twijfel niet samenvoegen: "mevrouw Van der Meulen" blijft een eigen
 * plaatshouder als er twee personen Van der Meulen in het stuk staan. Liever
 * één persoon onder twee nummers dan twee personen onder één.
 */
import type { PiiSoort } from "@digitaalgemeengoed/oa-contract";

const spaties = (w: string) => w.replace(/\s+/g, " ").trim();

const MAANDEN: Record<string, number> = {
  jan: 1, januari: 1, feb: 2, februari: 2, mrt: 3, maart: 3, apr: 4, april: 4, mei: 5, jun: 6, juni: 6,
  jul: 7, juli: 7, aug: 8, augustus: 8, sep: 9, sept: 9, september: 9, okt: 10, oktober: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function datum(w: string): string | null {
  const t = w.toLowerCase().replace(/\./g, " ").replace(/\s+/g, " ").trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t);
  if (m) return iso(+m[1]!, +m[2]!, +m[3]!);
  m = /^(\d{1,2})[-/ ](\d{1,2})[-/ ](\d{4})$/.exec(t);
  if (m) return iso(+m[3]!, +m[2]!, +m[1]!);
  m = /^(\d{1,2}) ([a-z]+) (\d{4})$/.exec(t);
  if (m && MAANDEN[m[2]!]) return iso(+m[3]!, MAANDEN[m[2]!]!, +m[1]!);
  return null;
}
const iso = (j: number, mnd: number, d: number) => (mnd >= 1 && mnd <= 12 && d >= 1 && d <= 31 ? `${j}-${String(mnd).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null);

/** Een vaste schrijfwijze voor wat niet van de context afhangt (alles behalve namen). */
export function piiSleutel(soort: PiiSoort, tekst: string): string {
  const w = spaties(tekst);
  switch (soort) {
    case "telefoon": {
      let c = w.replace(/\(0\)/g, "").replace(/[^\d+]/g, "");
      if (c.startsWith("+31")) c = "0" + c.slice(3);
      else if (c.startsWith("0031")) c = "0" + c.slice(4);
      return c.replace(/\+/g, "");
    }
    case "iban":
    case "bsn":
    case "kenteken":
    case "kvk-nummer":
    case "btw-nummer":
    case "identiteitsbewijs":
    case "rijbewijs":
      return w.toUpperCase().replace(/[\s.\-]/g, "");
    case "e-mail":
      return w.toLowerCase();
    case "datum":
    case "geboortedatum":
      return datum(w) ?? w.toLowerCase();
    case "adres":
      // "Zeeweg 7 a" = "Zeeweg 7a"; komma's en hoofdletters tellen niet.
      return w.toLowerCase().replace(/,/g, " ").replace(/(\d)\s+([a-z])\b/g, "$1$2").replace(/\s+/g, " ").trim();
    default:
      return w.toLowerCase();
  }
}

// ---------------------------------------------------------------------------
// Namen
// ---------------------------------------------------------------------------

const AANHEF = /^(?:de\s+heer|heer|mevrouw|mevr\.?|mw\.?|dhr\.?|hr\.?|mr\.?|dr\.?|drs\.?|ir\.?|ing\.?|prof\.?|ds\.?|wethouder|burgemeester)\s+/i;
// Tussenvoegsels en voorvoegsels die bij de achternaam horen ("El Amrani", "Al Khatib").
const TUSSEN = new Set(["van", "de", "der", "den", "het", "'t", "ten", "ter", "te", "in", "op", "von", "la", "le", "du", "da", "di", "del", "dos", "uit", "el", "al", "ait", "ben", "bin", "abu"]);
const INITIALEN = /^(?:\p{Lu}\.)+(?:-?(?:\p{Lu}\.)+)*$/u;

interface Naam {
  /** Voornamen of initialen, als letters: "Pieter-Jan" → ["pieter-jan"], "P.J." → ["p", "j"]. */
  voor: string[];
  /** Alleen initialen gegeven (geen voornaam voluit). */
  alleenInitialen: boolean;
  /** De achternaam met tussenvoegsels, in kleine letters: "de vries". */
  achter: string;
}

/** "de heer T. de Vries" → voor [t], achter "de vries". Null als het geen naam lijkt. */
export function ontleedNaam(tekst: string): Naam | null {
  let w = spaties(tekst).replace(/[,;:]+$/, "");
  // Een punt aan het eind hoort er alleen bij als het een initiaal is ("T. de V.").
  if (w.endsWith(".") && !INITIALEN.test(w.split(" ").pop()!)) w = w.slice(0, -1);
  for (let i = 0; i < 3 && AANHEF.test(w); i++) w = w.replace(AANHEF, "");
  const delen = w.split(" ").filter(Boolean);
  if (!delen.length) return null;
  // De achternaam begint bij het eerste tussenvoegsel na de voornamen, anders is het het laatste woord.
  let start = delen.length - 1;
  for (let i = 1; i < delen.length; i++) {
    if (TUSSEN.has(delen[i]!.toLowerCase())) {
      start = i;
      break;
    }
  }
  // Alleen een achternaam met tussenvoegsel ("De Vries", "van der Meulen").
  if (TUSSEN.has(delen[0]!.toLowerCase()) && delen.length > 1) start = 0;
  const voorDelen = delen.slice(0, start);
  const achter = delen.slice(start).join(" ").toLowerCase();
  if (!/\p{L}/u.test(achter)) return null;
  const voor: string[] = [];
  let alleenInitialen = voorDelen.length > 0;
  for (const d of voorDelen) {
    if (INITIALEN.test(d)) voor.push(...d.toLowerCase().split(/[.\-]/).filter(Boolean));
    else {
      alleenInitialen = false;
      voor.push(d.toLowerCase());
    }
  }
  return { voor, alleenInitialen, achter };
}

/** Passen de voornamen of initialen bij elkaar? "t" past bij "thomas", "p j" bij "pieter-jan". */
function voornamenPassen(a: Naam, b: Naam): boolean {
  if (!a.voor.length || !b.voor.length) return true;
  const letters = (n: Naam) => (n.alleenInitialen ? n.voor : n.voor.flatMap((v) => v.split("-")).map((v) => v[0]!));
  if (!a.alleenInitialen && !b.alleenInitialen) return a.voor.join(" ") === b.voor.join(" ");
  const la = letters(a);
  const lb = letters(b);
  const kort = la.length <= lb.length ? la : lb;
  const lang = la.length <= lb.length ? lb : la;
  return kort.every((l, i) => lang[i] === l);
}

// ---------------------------------------------------------------------------
// Groeperen
// ---------------------------------------------------------------------------

/**
 * Per gevonden gegeven de schrijfwijze die voor de hele groep staat: bij
 * namen de vollediste vorm (de eerste als ze even volledig zijn), anders de
 * eerste in het stuk. Gelijke representant = dezelfde plaatshouder.
 */
export function groepeerPii(items: { soort: PiiSoort; tekst: string }[]): string[] {
  const uit: string[] = items.map((it) => spaties(it.tekst));

  // Alles behalve namen: op de vaste schrijfwijze.
  const eerste = new Map<string, string>();
  items.forEach((it, i) => {
    if (it.soort === "naam") return;
    const k = `${it.soort}\0${piiSleutel(it.soort, it.tekst)}`;
    if (!eerste.has(k)) eerste.set(k, uit[i]!);
    uit[i] = eerste.get(k)!;
  });
  // Adressen: "Kerkstraat 14" hoort bij "Kerkstraat 14, 2011 AB Duinwijk" als er maar één zo begint.
  const adressen = [...new Set(items.map((it, i) => (it.soort === "adres" ? uit[i]! : null)).filter((x): x is string => !!x))];
  const adresVan = new Map<string, string>();
  for (const a of adressen) {
    const ka = piiSleutel("adres", a);
    const langer = adressen.filter((b) => b !== a && piiSleutel("adres", b).startsWith(ka + " "));
    if (langer.length === 1) adresVan.set(a, langer[0]!);
  }
  items.forEach((it, i) => {
    if (it.soort === "adres" && adresVan.has(uit[i]!)) uit[i] = adresVan.get(uit[i]!)!;
  });

  // Namen: per achternaam de personen; een korte vorm hoort bij de enige persoon die past.
  const namen = items.map((it) => (it.soort === "naam" ? ontleedNaam(it.tekst) : null));
  type Persoon = { naam: Naam; tekst: string; volledig: number };
  const personen: Persoon[] = [];
  const volledigheid = (n: Naam) => n.voor.length * (n.alleenInitialen ? 1 : 2) + 1;
  // Eerst de vormen met voornaam of initialen: elk een persoon, tenzij hij past bij een eerdere.
  const volgorde = items.map((_, i) => i).filter((i) => namen[i]?.voor.length).sort((a, b) => volledigheid(namen[b]!) - volledigheid(namen[a]!) || a - b);
  const persoonVan = new Map<number, Persoon>();
  for (const i of volgorde) {
    const n = namen[i]!;
    const passend = personen.filter((p) => p.naam.achter === n.achter && voornamenPassen(p.naam, n));
    if (passend.length === 1) persoonVan.set(i, passend[0]!);
    else if (passend.length === 0) {
      const p = { naam: n, tekst: uit[i]!, volledig: volledigheid(n) };
      personen.push(p);
      persoonVan.set(i, p);
    }
    // Meer dan één persoon past ("A. de Vries" bij Anna en Arend): eigen plaatshouder.
  }
  // Dan de vormen zonder voornaam ("De Vries", "mevrouw Van der Meulen").
  items.forEach((it, i) => {
    const n = namen[i];
    if (!n || n.voor.length) return;
    const passend = personen.filter((p) => p.naam.achter === n.achter);
    if (passend.length === 1) persoonVan.set(i, passend[0]!);
  });
  // Ook achternamen onderling: "De Vries" en "de Vries" zonder voornaam ergens.
  const kaal = new Map<string, string>();
  items.forEach((it, i) => {
    if (it.soort !== "naam") return;
    const p = persoonVan.get(i);
    if (p) {
      uit[i] = p.tekst;
      return;
    }
    const n = namen[i];
    if (n && !n.voor.length && !personen.some((q) => q.naam.achter === n.achter)) {
      if (!kaal.has(n.achter)) kaal.set(n.achter, uit[i]!);
      uit[i] = kaal.get(n.achter)!;
    }
  });
  return uit;
}
