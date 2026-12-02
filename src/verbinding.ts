import {
  type AggregatieOnderdeel,
  type Persoonsverwijzing,
  type Procedure,
  type ProcedureDetail,
  type Proceduresoort,
  type Taak,
  type Taaksoort,
  type Taakstatus,
  type Werkgroep,
  type WooDossierStuk,
  type WooStuk,
  type WooStukInvoer,
  type WooVerwijzing,
  type Zoekslag,
  type ZoekslagInvoer,
  type CentraalAntwoord,
  type Aard,
  type AnonimiseerAntwoord,
  type AnonimiseringsMeting,
  type PiiCategorie,
  type PiiInvoer,
  type PiiOnthuld,
  type PiiRegister,
  type PiiSoort,
  type ToepassenAntwoord,
  LEES,
  VASTLEG,
  type Fout,
  type Gebeurtenis,
  type Inhoud,
  type Objecttype,
  type ToegankelijkheidAntwoord,
  type WieBenIk,
  type Informatieobject,
  type Zoekvraag,
  type Zoekantwoord,
  type Classificatiemodel,
  type Procestype,
  type SelectielijstResultaat,
  type Afwijking,
  type Wijzigingsvoorstel,
  type ZaakClassificatie,
  type Omgeving,
  type Werkomgeving,
} from "@digitaalgemeengoed/oa-contract";

/** Het classificatiemodel dat nu geldt, met de resultaten uit de selectielijst die de gemeente gebruikt. */
export interface ClassificatieAntwoord {
  model: Classificatiemodel | null;
  selectielijst?: { id: string; naam: string; toelichting: string; procestypen: Procestype[]; resultaten: (SelectielijstResultaat & { afwijking?: Afwijking; zoektermen?: string[] })[] };
}

export interface ObjectMetStaat extends Informatieobject {
  volgnummer: number;
  volledigheid: { volledig: boolean; ontbreekt: string[] };
}

export class VerbindingsFout extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    melding: string,
    readonly details?: unknown,
  ) {
    super(melding);
  }
  /** Platform of dienst weg: de assistent biedt niet aan wat zij niet kan waarmaken. */
  get nietBereikbaar(): boolean {
    return this.status === 0 || this.status === 502 || this.status === 503 || this.status === 504;
  }
}

/**
 * De verbinding met de integratielaag. De kern praat alleen hiermee; de
 * sessie zit in een httpOnly-cookie, dus hier staan geen tokens.
 */
export class Verbinding {
  /** Waarmee versies worden gemaakt; gaat mee bij elke nieuwe versie (Archiefregeling 2026, art. 2.8). */
  private omgeving: Omgeving | undefined;

  constructor(
    private readonly basis = "",
    private readonly doeFetch: typeof fetch = (...a) => fetch(...a),
  ) {}

  /** De werkomgeving (programma, versie, besturingssysteem) en de browser van het paneel. */
  zetOmgeving(w: Werkomgeving, browser?: string): void {
    this.omgeving = {
      werkomgeving: { id: w.id, naam: w.naam, ...(w.versie ? { versie: w.versie } : {}), ...(w.platform ? { platform: w.platform } : {}) },
      ...(browser ? { browser: browser.slice(0, 300) } : {}),
    };
  }

  private async vraag<T>(pad: string, init: RequestInit = {}): Promise<T> {
    let r: Response;
    try {
      r = await this.doeFetch(`${this.basis}${pad}`, {
        ...init,
        credentials: "same-origin",
        headers: { ...(init.body ? { "content-type": "application/json" } : {}), "x-oa-verzoek": "1", ...(init.headers ?? {}) },
      });
    } catch {
      throw new VerbindingsFout(0, "niet-bereikbaar", "De assistent kan de server nu niet bereiken.");
    }
    if (!r.ok) {
      let f: Partial<Fout> = {};
      try {
        f = await r.json();
      } catch {
        /* geen json */
      }
      throw new VerbindingsFout(r.status, f.fout ?? "fout", f.melding ?? `Fout ${r.status}`, f.details);
    }
    return (await r.json()) as T;
  }

  wieBenIk() {
    return this.vraag<WieBenIk>(LEES.wieBenIk);
  }
  /** Het actieve objecttype, of de versie waarmee een stuk is vastgelegd. */
  objecttype(naam: string, versie?: number) {
    return this.vraag<Objecttype>(LEES.objecttype(naam, versie));
  }
  object(id: string) {
    return this.vraag<ObjectMetStaat>(LEES.object(id));
  }
  gebeurtenissen(id: string) {
    return this.vraag<Gebeurtenis[]>(LEES.gebeurtenissen(id));
  }
  toegankelijkheid(inhoud: Inhoud, taal?: string, bestand?: Inhoud) {
    return this.vraag<ToegankelijkheidAntwoord>(LEES.toegankelijkheid, { method: "POST", body: JSON.stringify({ inhoud, taal, bestand }) });
  }
  anonimiseren(inhoud: Inhoud) {
    return this.vraag<AnonimiseerAntwoord>(LEES.anonimiseren, { method: "POST", body: JSON.stringify({ inhoud }) });
  }
  anonimiserenToepassen(inhoud: Inhoud, treffers: { begin: number; eind: number; soort: PiiSoort }[]) {
    return this.vraag<ToepassenAntwoord>(LEES.anonimiserenToepassen, { method: "POST", body: JSON.stringify({ inhoud, treffers }) });
  }
  legAnonimiseringVast(id: string, nummer: number, inhoud: Inhoud, overzicht: Partial<Record<PiiSoort, number>>) {
    return this.vraag<ObjectMetStaat>(VASTLEG.anonimisering(id, nummer), { method: "POST", body: JSON.stringify({ inhoud, overzicht, ...this.metOmgeving() }) });
  }
  /** Persoonsgegevens versleuteld registreren; dezelfde waarde krijgt dezelfde plaatshouder. */
  registreerPii(id: string, items: PiiInvoer[], voorvertoning = false) {
    return this.vraag<{ plaatshouders: { plaatshouder: string; soort: PiiSoort; categorie: PiiCategorie; nieuw: boolean }[] }>(VASTLEG.pii(id), {
      method: "POST",
      body: JSON.stringify({ items, ...(voorvertoning ? { voorvertoning } : {}) }),
    });
  }
  /** Voorvertoningen die de medewerker laat staan, uit het register. */
  vervallenPii(id: string, plaatshouders: string[]) {
    return this.vraag<PiiRegister>(VASTLEG.piiVervallen(id), { method: "POST", body: JSON.stringify({ plaatshouders }) });
  }
  /** Een voorvertoning in een andere AVG-categorie (grondslag); de plaatshouder blijft. */
  wijzigPiiCategorie(id: string, plaatshouder: string, categorie: PiiCategorie) {
    return this.vraag<{ plaatshouder: string; soort: PiiSoort; categorie: PiiCategorie }>(VASTLEG.piiCategorie(id), {
      method: "POST",
      body: JSON.stringify({ plaatshouder, categorie }),
    });
  }
  /** Bevestigen: register definitief en het geanonimiseerde document als nieuwe versie. */
  bevestigPii(id: string, v: { inhoud: Inhoud; weergave?: Inhoud; bronversie: number; behouden: string[]; meting?: AnonimiseringsMeting }) {
    return this.vraag<ObjectMetStaat>(VASTLEG.piiBevestig(id), { method: "POST", body: JSON.stringify(v) });
  }
  /** Bevestigde gegevens terugzetten: de waarden, binnen het eigen niveau. */
  terugzettenPii(id: string, plaatshouders: string[]) {
    return this.vraag<{ waarden: PiiOnthuld[] }>(VASTLEG.piiTerugzetten(id), { method: "POST", body: JSON.stringify({ plaatshouders }) });
  }
  /** Een eerdere versie terugzetten als nieuwe versie (niveau van die versie, met reden). */
  versieTerugzetten(id: string, nummer: number, reden: string) {
    return this.vraag<ObjectMetStaat>(VASTLEG.versieTerugzetten(id, nummer), { method: "POST", body: JSON.stringify({ reden }) });
  }
  /** De html van een versie: de versie zelf of haar html-weergave. */
  async versieHtml(id: string, versie: { nummer: number; formaat: string }): Promise<string> {
    const pad = versie.formaat === "html" ? LEES.inhoud(id, versie.nummer) : LEES.weergave(id, versie.nummer, "html");
    let r: Response;
    try {
      r = await this.doeFetch(`${this.basis}${pad}`, { credentials: "same-origin", headers: { "x-oa-verzoek": "1" } });
    } catch {
      throw new VerbindingsFout(0, "niet-bereikbaar", "De assistent kan de server nu niet bereiken.");
    }
    if (!r.ok) {
      const f = (await r.json().catch(() => ({}))) as Partial<Fout>;
      throw new VerbindingsFout(r.status, f.fout ?? "fout", f.melding ?? `Fout ${r.status}`);
    }
    return r.text();
  }
  piiRegister(id: string) {
    return this.vraag<PiiRegister>(LEES.pii(id));
  }
  /** De oorspronkelijke waarden; het platform toetst het niveau (PPL) en legt het inzien vast. */
  onthulPii(id: string, plaatshouders: string[]) {
    return this.vraag<{ waarden: PiiOnthuld[] }>(VASTLEG.piiOnthul(id), { method: "POST", body: JSON.stringify({ plaatshouders }) });
  }
  /** De sleutel van een categorie vernietigen (alleen beheerder): die waarden zijn daarna onleesbaar. */
  vernietigPii(id: string, categorie: PiiCategorie, reden: string, originelen: "laten" | "beperken" = "laten") {
    return this.vraag<PiiRegister>(VASTLEG.piiVernietig(id), { method: "POST", body: JSON.stringify({ categorie, reden, originelen }) });
  }
  zoeken(vraag: Zoekvraag) {
    return this.vraag<Zoekantwoord>(LEES.zoeken(vraag));
  }
  /** Sleutel vernietigen; alleen voor de rol beheerder. */
  maakOnleesbaar(id: string, reden: string) {
    return this.vraag<ObjectMetStaat>(VASTLEG.onleesbaar(id), { method: "POST", body: JSON.stringify({ reden }) });
  }

  /** Een persoonlijk stuk vernietigen (de maker): alle versies, metadata en de details in het logboek. Onherroepelijk. */
  vernietig(id: string): Promise<ObjectMetStaat> {
    return this.vraag<ObjectMetStaat>(VASTLEG.vernietigen(id), { method: "POST", body: "{}" });
  }

  /** Eén versie van een persoonlijk stuk vernietigen (de maker). Onherroepelijk. */
  vernietigVersie(id: string, nummer: number): Promise<ObjectMetStaat> {
    return this.vraag<ObjectMetStaat>(VASTLEG.versieVernietigen(id, nummer), { method: "POST", body: "{}" });
  }

  /** Legal hold zetten of opheffen (rol beheerder), met een reden. */
  /** De objecten die direct in een map, dossier of zaak zitten. */
  onderdelen(id: string) {
    return this.vraag<AggregatieOnderdeel[]>(LEES.onderdelen(id));
  }
  /** Een object in een map, dossier of zaak zetten, of eruit halen (null). */
  zetOnderdeelVan(id: string, aggregatie: string | null, verwachteVolgnummer?: number) {
    return this.vraag<ObjectMetStaat>(VASTLEG.onderdeelVan(id), { method: "POST", body: JSON.stringify({ aggregatie, verwachteVolgnummer }) });
  }
  // --- Procedures (Woo-verzoek), taken en werkgroepen ---------------------------

  procedures(status?: "open" | "alle") {
    return this.vraag<{ procedures: Procedure[] }>(LEES.procedures(status)).then((r) => r.procedures);
  }
  procedure(id: string) {
    return this.vraag<ProcedureDetail>(LEES.procedure(id));
  }
  /** De procedure van een dossier, of van het dossier waar het stuk in zit; null als er geen is. */
  procedureVan(object: string) {
    return this.vraag<{ procedure: ProcedureDetail | null }>(LEES.procedureVan(object)).then((r) => r.procedure);
  }
  startProcedure(p: { dossier: string; ontvangen: string; kenmerk?: string; onderwerp?: string; soort?: Proceduresoort; behandelaar?: Persoonsverwijzing | null }) {
    return this.vraag<ProcedureDetail>(VASTLEG.procedures, { method: "POST", body: JSON.stringify(p) });
  }
  procedureActie(id: string, actie: Parameters<typeof VASTLEG.procedureActie>[1], gegevens: Record<string, unknown> = {}) {
    return this.vraag<ProcedureDetail>(VASTLEG.procedureActie(id, actie), { method: "POST", body: JSON.stringify(gegevens) });
  }
  /** Taken voor mij (ook via een werkgroep), of van één object. */
  taken(object?: string) {
    return this.vraag<{ taken: Taak[] }>(LEES.taken(object)).then((r) => r.taken);
  }
  geefTaak(t: { procedure?: string | null; object?: string | null; soort: Taaksoort; titel?: string; toelichting?: string; aan: Taak["aan"]; deadline?: string | null }) {
    return this.vraag<Taak>(VASTLEG.taken, { method: "POST", body: JSON.stringify(t) });
  }
  handelTaakAf(id: string, status: Taakstatus, uitkomst?: string) {
    return this.vraag<Taak>(VASTLEG.taak(id), { method: "POST", body: JSON.stringify({ status, ...(uitkomst ? { uitkomst } : {}) }) });
  }
  // --- Woo, fase 2: beoordeling per stuk en de inventarislijst ------------------

  /** De stukken van het dossier van een behandeling, met hun beoordeling. */
  wooStukken(procedure: string) {
    return this.vraag<{ stukken: WooDossierStuk[] }>(LEES.wooStukken(procedure)).then((r) => r.stukken);
  }
  bewaarWooStuk(procedure: string, object: string, invoer: WooStukInvoer) {
    return this.vraag<WooStuk>(VASTLEG.wooStuk(procedure, object), { method: "PUT", body: JSON.stringify(invoer) });
  }
  bevestigWooStuk(procedure: string, object: string) {
    return this.vraag<WooStuk>(VASTLEG.wooStukBevestigen(procedure, object), { method: "POST", body: "{}" });
  }
  /** Fase 3: de stukken met ook de verwijzingen (opgenomen, wachtend, bezwaar). */
  wooDossier(procedure: string) {
    return this.vraag<{ stukken: WooDossierStuk[]; verwijzingen: WooVerwijzing[] }>(LEES.wooStukken(procedure));
  }
  /** Een stuk van elders opnemen: een verwijzing naar een vaste versie (de laatste, of de gegeven). */
  voegWooToe(procedure: string, object: string, versie?: number) {
    return this.vraag<WooVerwijzing>(VASTLEG.wooVerwijzingen(procedure), { method: "POST", body: JSON.stringify({ object, ...(versie ? { versie } : {}) }) });
  }
  trekWooIn(procedure: string, object: string) {
    return this.vraag<object>(VASTLEG.wooVerwijzing(procedure, object, "intrekken"), { method: "POST", body: "{}" });
  }
  neemWooOp(procedure: string, object: string, reden: string) {
    return this.vraag<WooVerwijzing>(VASTLEG.wooVerwijzing(procedure, object, "opnemen"), { method: "POST", body: JSON.stringify({ reden }) });
  }
  zoekslagen(procedure: string) {
    return this.vraag<{ zoekslagen: Zoekslag[] }>(LEES.wooZoekslagen(procedure)).then((r) => r.zoekslagen);
  }
  legZoekslagVast(procedure: string, z: ZoekslagInvoer) {
    return this.vraag<Zoekslag>(VASTLEG.wooZoekslag(procedure), { method: "POST", body: JSON.stringify(z) });
  }
  /** De centrale zoekindex van de gemeente (als die is ingericht). */
  zoekenCentraal(tekst: string, aantal = 20) {
    return this.vraag<CentraalAntwoord>(LEES.zoekenCentraal(tekst, aantal));
  }

  /** De inventarislijst als tekst (csv of html). */
  async wooInventaris(procedure: string, formaat: "csv" | "html"): Promise<string> {
    let r: Response;
    try {
      r = await this.doeFetch(`${this.basis}${LEES.wooInventaris(procedure, formaat)}`, { credentials: "same-origin", headers: { "x-oa-verzoek": "1" } });
    } catch {
      throw new VerbindingsFout(0, "niet-bereikbaar", "De assistent kan de server nu niet bereiken.");
    }
    if (!r.ok) {
      const f = (await r.json().catch(() => ({}))) as Partial<Fout>;
      throw new VerbindingsFout(r.status, f.fout ?? "fout", f.melding ?? `Fout ${r.status}`);
    }
    return r.text();
  }
  /** De gelakte (geanonimiseerde) weergave van een versie, als html. */
  async geanonimiseerdeHtml(id: string, nummer: number): Promise<string> {
    let r: Response;
    try {
      r = await this.doeFetch(`${this.basis}${LEES.weergave(id, nummer, "html")}?soort=geanonimiseerd`, { credentials: "same-origin", headers: { "x-oa-verzoek": "1" } });
    } catch {
      throw new VerbindingsFout(0, "niet-bereikbaar", "De assistent kan de server nu niet bereiken.");
    }
    if (!r.ok) {
      const f = (await r.json().catch(() => ({}))) as Partial<Fout>;
      throw new VerbindingsFout(r.status, f.fout ?? "fout", f.melding ?? `Fout ${r.status}`);
    }
    return r.text();
  }

  werkgroepen() {
    return this.vraag<{ werkgroepen: Werkgroep[] }>(LEES.werkgroepen).then((r) => r.werkgroepen);
  }
  medewerkers() {
    return this.vraag<{ medewerkers: Persoonsverwijzing[] }>(LEES.medewerkers).then((r) => r.medewerkers);
  }

  /** Weer de classificatie van de map, het dossier of de zaak volgen. */
  volgClassificatie(id: string) {
    return this.vraag<ObjectMetStaat>(VASTLEG.classificatieVolgen(id), { method: "POST", body: "{}" });
  }
  zetLegalHold(id: string, aan: boolean, reden: string): Promise<ObjectMetStaat> {
    return this.vraag<ObjectMetStaat>(VASTLEG.legalHold(id), { method: "POST", body: JSON.stringify({ aan, reden }) });
  }
  maakObject(objecttype: string, metadata: Record<string, unknown>, inhoud?: Inhoud, weergave?: Inhoud, aard?: Aard) {
    return this.vraag<ObjectMetStaat>(VASTLEG.objecten, { method: "POST", body: JSON.stringify({ objecttype, aard, metadata, inhoud, weergave, ...(inhoud ? this.metOmgeving() : {}) }) });
  }
  /** Zakelijk of persoonlijk; het platform staat in het prototype alleen persoonlijk naar zakelijk toe. */
  wijzigAard(id: string, aard: Aard) {
    return this.vraag<ObjectMetStaat>(VASTLEG.aard(id), { method: "PUT", body: JSON.stringify({ aard }) });
  }
  legMetadataVast(id: string, metadata: Record<string, unknown>, verwachteVolgnummer?: number) {
    return this.vraag<ObjectMetStaat>(VASTLEG.metadata(id), { method: "PUT", body: JSON.stringify({ metadata, verwachteVolgnummer }) });
  }
  /** Met de selectielijst (voor Classificeren), of alleen het model. */
  /** Hoe andere stukken in dezelfde zaak of hetzelfde dossier zijn geclassificeerd. */
  zaakclassificatie(id: string) {
    return this.vraag<ZaakClassificatie | { rol: null; waarde: null; klassen: [] }>(LEES.zaakclassificatie(id));
  }
  classificatie(alleenModel = false) {
    return this.vraag<ClassificatieAntwoord>(alleenModel ? LEES.classificatiemodel : LEES.classificatie);
  }
  /** Een eerdere versie van het model, met de selectielijst: zo toont het paneel een classificatie zoals ze is vastgelegd. */
  classificatieVersie(versie: number) {
    return this.vraag<ClassificatieAntwoord>(`${LEES.classificatie}?versie=${encodeURIComponent(String(versie))}`);
  }
  legClassificatieVast(id: string, keuze: { resultaat: string; attributen?: Record<string, string | boolean>; einddatumProcesobject?: string; toetsvragenBevestigd?: boolean; afwijkingReden?: string }, verwachteVolgnummer?: number) {
    return this.vraag<ObjectMetStaat>(VASTLEG.classificatie(id), { method: "PUT", body: JSON.stringify({ ...keuze, verwachteVolgnummer }) });
  }
  /** Bij een vergrendeld stuk: de wijziging als voorstel, naast het stuk. */
  dienVoorstelIn(id: string, inhoud: Inhoud, weergave: Inhoud | undefined, reden: string) {
    return this.vraag<Wijzigingsvoorstel>(VASTLEG.voorstel(id), { method: "POST", body: JSON.stringify({ inhoud, weergave, reden }) });
  }
  /** Met een object: de voorstellen bij dat stuk. Zonder: de open voorstellen (alleen een vrijgever). */
  voorstellen(object?: string) {
    return this.vraag<Wijzigingsvoorstel[]>(LEES.voorstellen(object));
  }
  voorstelWeergave(id: string) {
    return this.vraag<Inhoud>(LEES.voorstelWeergave(id));
  }
  beoordeel(id: string, besluit: "goedkeuren" | "afwijzen", toelichting?: string) {
    return this.vraag<Wijzigingsvoorstel>(VASTLEG.beoordeling(id), { method: "POST", body: JSON.stringify({ besluit, ...(toelichting ? { toelichting } : {}) }) });
  }
  voegVersieToe(id: string, inhoud: Inhoud, weergave?: Inhoud) {
    return this.vraag<ObjectMetStaat>(VASTLEG.versies(id), { method: "POST", body: JSON.stringify({ inhoud, weergave, ...this.metOmgeving() }) });
  }

  private metOmgeving(): { omgeving?: Omgeving } {
    return this.omgeving ? { omgeving: this.omgeving } : {};
  }
}
