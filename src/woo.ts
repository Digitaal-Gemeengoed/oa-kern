import { groepeerPii } from "./piigroepen.js";
import {
  PII_SOORT,
  WOO_GROND_VOOR_SOORT,
  wooLabel,
  type Inhoud,
  type PiiSoort,
  type WooBeoordeling,
  type WooDossierStuk,
  type WooExtra,
  type WooKeuzes,
  type WooPassage,
  type WooStuk,
} from "@digitaalgemeengoed/oa-contract";
import type { Verbinding } from "./verbinding.js";

/**
 * Woo, fase 2 (OA-ontwerp woo): een stuk uit het Woo-dossier lakken voor de
 * openbaarmaking. Het stuk zelf verandert niet: de assistent maakt van de
 * html (de html-weergave; bij een PDF de tekst die pdf.js eruit haalde) een
 * gelakte weergave met per passage de plaatshouder en de weigeringsgrond,
 * zoals "[PERSOON 1 · 5.1.2.e]". Die gaat als geanonimiseerde weergave van
 * de versie naar het platform (met een PDF/A), de beoordeling ernaast. Daarna
 * bevestigt een ander.
 *
 * De oorspronkelijke waarden gaan nergens heen: alleen het paneel ziet ze,
 * zolang het concept open staat.
 */

/** Wat de herkenning vond, per plaatshouder: de keuze van de behandelaar staat ernaast. */
export interface WooKandidaat {
  plaatshouder: string;
  soort: PiiSoort;
  /** De tekst zoals hij de eerste keer in het stuk staat. */
  tekst: string;
  aantal: number;
  /** Het voorstel van de assistent; null = gewoonlijk niet gelakt. */
  voorstel: string | null;
  /** Wat nu geldt: een grond, of null (niet lakken). */
  grond: string | null;
  /** Toegevoegd door de behandelaar (iets wat de herkenning miste). */
  extra?: boolean;
}

export interface WooConcept {
  object: string;
  versie: number;
  /** De gelakte html; null als er niets te lakken is. */
  html: string | null;
  passages: WooPassage[];
  kandidaten: WooKandidaat[];
  overzicht: Partial<Record<PiiSoort, number>>;
  motor: string;
}

const normaal = (w: string) => w.replace(/\s+/g, " ").trim().toLowerCase();

/** Het concept berekenen (nog niets vastleggen). */
export async function maakConcept(verbinding: Verbinding, stuk: Pick<WooDossierStuk, "object" | "versie" | "formaat">, keuzes: WooKeuzes = {}, extra: WooExtra[] = []): Promise<WooConcept> {
  const html = await verbinding.versieHtml(stuk.object, { nummer: stuk.versie, formaat: stuk.formaat ?? "" });
  const inhoud: Inhoud = { formaat: "html", mediaType: "text/html", codering: "tekst", data: html };
  const a = await verbinding.anonimiseren(inhoud);

  // Alle treffers, plus wat de behandelaar toevoegde (overal waar het staat).
  type T = { begin: number; eind: number; soort: PiiSoort; tekst: string; extra?: WooExtra };
  const ruw: T[] = a.treffers.map((t) => ({ begin: t.begin, eind: t.eind, soort: t.soort, tekst: t.tekst }));
  for (const e of extra) {
    const zoek = e.tekst.trim();
    if (zoek.length < 2) continue;
    for (let i = a.tekst.indexOf(zoek); i >= 0; i = a.tekst.indexOf(zoek, i + zoek.length)) ruw.push({ begin: i, eind: i + zoek.length, soort: "overig", tekst: zoek, extra: e });
  }
  // Overlap: wat eerst begint (en dan het langste) gaat voor; een toevoeging gaat voor de herkenning.
  ruw.sort((x, y) => x.begin - y.begin || Number(!!y.extra) - Number(!!x.extra) || y.eind - y.begin - (x.eind - x.begin));
  const treffers: T[] = [];
  for (const t of ruw) if (!treffers.length || t.begin >= treffers[treffers.length - 1]!.eind) treffers.push(t);

  // Een plaatshouder per soort en waarde, genummerd op volgorde in het stuk.
  // Dezelfde persoon of hetzelfde gegeven in een andere schrijfwijze ("De Vries"
  // na "Thomas de Vries", "06 1234 5678" na "06-12345678") krijgt hetzelfde nummer.
  const representant = groepeerPii(treffers.map((t) => ({ soort: t.soort, tekst: t.tekst })));
  const nummers = new Map<string, string>();
  const teller = new Map<PiiSoort, number>();
  const kandidaten = new Map<string, WooKandidaat>();
  const metLabel: { begin: number; eind: number; soort: PiiSoort; label: string; plaatshouder: string }[] = [];
  for (const [i, t] of treffers.entries()) {
    const sleutel = `${t.soort}\0${normaal(t.extra ? t.tekst : representant[i]!)}`;
    let ph = nummers.get(sleutel);
    if (!ph) {
      const n = (teller.get(t.soort) ?? 0) + 1;
      teller.set(t.soort, n);
      ph = `${PII_SOORT[t.soort].plaatshouder} ${n}`;
      nummers.set(sleutel, ph);
    }
    const voorstel = t.extra ? t.extra.grond : WOO_GROND_VOOR_SOORT[t.soort];
    const grond = ph in keuzes ? keuzes[ph]! : voorstel;
    const k = kandidaten.get(ph) ?? { plaatshouder: ph, soort: t.soort, tekst: t.extra ? t.tekst : representant[i]!, aantal: 0, voorstel, grond, ...(t.extra ? { extra: true } : {}) };
    k.aantal++;
    kandidaten.set(ph, k);
    if (grond) metLabel.push({ begin: t.begin, eind: t.eind, soort: t.soort, label: wooLabel(ph, grond), plaatshouder: ph });
  }

  const passages: WooPassage[] = [...kandidaten.values()].filter((k) => k.grond).map((k) => ({ plaatshouder: k.plaatshouder, soort: k.soort, grond: k.grond!, aantal: k.aantal }));
  if (!metLabel.length) return { object: stuk.object, versie: stuk.versie, html: null, passages, kandidaten: [...kandidaten.values()], overzicht: {}, motor: a.motor };
  const t = await verbinding.anonimiserenToepassen(
    inhoud,
    metLabel.map(({ begin, eind, soort, label }) => ({ begin, eind, soort, label })),
  );
  return { object: stuk.object, versie: stuk.versie, html: t.inhoud.data as string, passages, kandidaten: [...kandidaten.values()], overzicht: t.overzicht, motor: a.motor };
}

/**
 * Het concept vastleggen: de gelakte weergave (als er iets gelakt is) en de
 * beoordeling. Zonder gelakte passages is het stuk openbaar, tenzij de
 * behandelaar anders koos.
 */
export async function legConceptVast(
  verbinding: Verbinding,
  procedure: string,
  c: WooConcept,
  keuze: { keuzes?: WooKeuzes; extra?: WooExtra[]; beoordeling?: WooBeoordeling; gronden?: string[]; toelichting?: string | null } = {},
): Promise<WooStuk> {
  const beoordeling = keuze.beoordeling ?? (c.passages.length ? "deels-openbaar" : "openbaar");
  if (beoordeling === "deels-openbaar" && c.html) {
    await verbinding.legAnonimiseringVast(c.object, c.versie, { formaat: "html", mediaType: "text/html", codering: "tekst", data: c.html }, c.overzicht);
  }
  return verbinding.bewaarWooStuk(procedure, c.object, {
    versie: c.versie,
    beoordeling,
    passages: beoordeling === "deels-openbaar" ? c.passages : [],
    keuzes: keuze.keuzes ?? {},
    extra: keuze.extra ?? [],
    gronden: keuze.gronden ?? [],
    toelichting: keuze.toelichting ?? null,
  });
}

/** Voor de batch: elk stuk na elkaar, met de voortgang; een fout bij één stuk stopt de rest niet. */
export async function lakAlles(
  verbinding: Verbinding,
  procedure: string,
  stukken: WooDossierStuk[],
  voortgang: (klaar: number, totaal: number, stuk: WooDossierStuk, fout?: string) => void,
): Promise<{ gelukt: number; mislukt: { stuk: WooDossierStuk; fout: string }[] }> {
  let gelukt = 0;
  const mislukt: { stuk: WooDossierStuk; fout: string }[] = [];
  for (const [i, s] of stukken.entries()) {
    try {
      const b = s.beoordeling;
      const c = await maakConcept(verbinding, s, b?.keuzes ?? {}, b?.extra ?? []);
      await legConceptVast(verbinding, procedure, c, { keuzes: b?.keuzes, extra: b?.extra });
      gelukt++;
      voortgang(i + 1, stukken.length, s);
    } catch (e) {
      const fout = (e as Error).message;
      mislukt.push({ stuk: s, fout });
      voortgang(i + 1, stukken.length, s, fout);
    }
  }
  return { gelukt, mislukt };
}
