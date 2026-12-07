// Dezelfde persoon of hetzelfde gegeven in een andere schrijfwijze: dezelfde plaatshouder.
import { test } from "node:test";
import assert from "node:assert/strict";
import { groepeerPii, piiSleutel, ontleedNaam, woo, anonimiseren } from "../dist/index.js";

const n = (...t) => t.map((tekst) => ({ soort: "naam", tekst }));

test("namen: aanhef, initialen, alleen de achternaam, hoofdletters", () => {
  assert.deepEqual(ontleedNaam("de heer T. de Vries"), { voor: ["t"], alleenInitialen: true, achter: "de vries" });
  assert.deepEqual(ontleedNaam("Ahmed El Amrani").achter, "el amrani");
  assert.deepEqual(ontleedNaam("De Vries"), { voor: [], alleenInitialen: false, achter: "de vries" });
  const r = groepeerPii(n("Thomas de Vries", "De Vries", "de heer De Vries", "T. de Vries", "mr. T. de Vries", "Pieter-Jan Bakker", "P.J. Bakker", "Bakker", "de heer El Amrani", "Ahmed El Amrani"));
  assert.deepEqual(r, ["Thomas de Vries", "Thomas de Vries", "Thomas de Vries", "Thomas de Vries", "Thomas de Vries", "Pieter-Jan Bakker", "Pieter-Jan Bakker", "Pieter-Jan Bakker", "Ahmed El Amrani", "Ahmed El Amrani"]);
});

test("namen: bij twijfel niet samenvoegen", () => {
  // Twee personen Van der Meulen: "mevrouw Van der Meulen" blijft apart.
  const r = groepeerPii(n("Johanna van der Meulen", "Ellen van der Meulen", "mevrouw Van der Meulen", "J. van der Meulen"));
  assert.deepEqual(r, ["Johanna van der Meulen", "Ellen van der Meulen", "mevrouw Van der Meulen", "Johanna van der Meulen"]);
  // Andere voornaam, andere achternaam (Hoogland-Brink), andere initiaal: niet samen.
  assert.deepEqual(groepeerPii(n("Gerrit Hoogland", "Hendrika Hoogland-Brink", "Hoogland")), ["Gerrit Hoogland", "Hendrika Hoogland-Brink", "Gerrit Hoogland"]);
  // Met nog een Hoogland (K.) is "Hoogland" alleen niet meer te plaatsen.
  assert.deepEqual(groepeerPii(n("Gerrit Hoogland", "Hoogland", "K. Hoogland")), ["Gerrit Hoogland", "Hoogland", "K. Hoogland"]);
  // Initialen die bij twee personen passen.
  assert.deepEqual(groepeerPii(n("Anna Smit", "Arend Smit", "A. Smit")), ["Anna Smit", "Arend Smit", "A. Smit"]);
  // Alleen achternamen: onderling wel, ongeacht hoofdletters.
  assert.deepEqual(groepeerPii(n("De Graaf", "de Graaf")), ["De Graaf", "De Graaf"]);
});

test("vaste schrijfwijzen: telefoon, IBAN, e-mail, kenteken, datum, adres", () => {
  assert.equal(piiSleutel("telefoon", "+31 (0)6 1234 5678"), "0612345678");
  assert.equal(piiSleutel("telefoon", "06-12345678"), "0612345678");
  assert.equal(piiSleutel("iban", "nl91 abna 0417 1643 00"), "NL91ABNA0417164300");
  assert.equal(piiSleutel("kenteken", "gz 418 k"), "GZ418K");
  assert.equal(piiSleutel("geboortedatum", "12 maart 1958"), "1958-03-12");
  assert.equal(piiSleutel("geboortedatum", "12-03-1958"), "1958-03-12");
  assert.equal(piiSleutel("adres", "Zeeweg 7 A"), "zeeweg 7a");
  const items = [
    { soort: "telefoon", tekst: "06-12345678" }, { soort: "telefoon", tekst: "06 1234 5678" },
    { soort: "e-mail", tekst: "T.deVries@Voorbeeld.nl" }, { soort: "e-mail", tekst: "t.devries@voorbeeld.nl" },
    { soort: "adres", tekst: "Kerkstraat 14, 2011 AB Duinwijk" }, { soort: "adres", tekst: "Kerkstraat 14" },
    { soort: "adres", tekst: "Molenwerf 3" }, { soort: "adres", tekst: "Molenwerf 3, Duinwijk" }, { soort: "adres", tekst: "Molenwerf 3, 2012 CD Duinwijk" },
    { soort: "plaats", tekst: "Duinwijk" }, { soort: "plaats", tekst: "DUINWIJK" },
  ];
  assert.deepEqual(groepeerPii(items), [
    "06-12345678", "06-12345678", "T.deVries@Voorbeeld.nl", "T.deVries@Voorbeeld.nl",
    "Kerkstraat 14, 2011 AB Duinwijk", "Kerkstraat 14, 2011 AB Duinwijk",
    // Twee langere adressen beginnen met "Molenwerf 3": niet raden welke.
    "Molenwerf 3", "Molenwerf 3, Duinwijk", "Molenwerf 3, 2012 CD Duinwijk",
    "Duinwijk", "Duinwijk",
  ]);
  // Een telefoonnummer en een BSN met dezelfde cijfers blijven gescheiden (per soort).
  assert.deepEqual(groepeerPii([{ soort: "bsn", tekst: "111222333" }, { soort: "telefoon", tekst: "111222333" }]), ["111222333", "111222333"]);
});

test("Woo: dezelfde persoon in andere schrijfwijzen krijgt één plaatshouder", async () => {
  const TEKST = "Thomas de Vries belde. De heer De Vries (06-12345678, 06 1234 5678) en Anna Smit.";
  const t = (tekst, soort) => { const b = TEKST.indexOf(tekst); return { begin: b, eind: b + tekst.length, soort, tekst }; };
  const v = {
    versieHtml: async () => `<p>${TEKST}</p>`,
    anonimiseren: async () => ({ tekst: TEKST, motor: "nep", treffers: [t("Thomas de Vries", "naam"), t("De Vries", "naam"), t("06-12345678", "telefoon"), t("06 1234 5678", "telefoon"), t("Anna Smit", "naam")] }),
    anonimiserenToepassen: async (inhoud, tr) => {
      let x = TEKST;
      for (const y of [...tr].sort((a, b) => b.begin - a.begin)) x = x.slice(0, y.begin) + y.label + x.slice(y.eind);
      return { inhoud: { ...inhoud, data: x }, overzicht: {} };
    },
  };
  // "De Vries" staat in "De heer De Vries": de herkenning gaf alleen "De Vries" (index van de eerste).
  const c = await woo.maakConcept(v, { object: "o", versie: 1 });
  assert.deepEqual(c.kandidaten.map((k) => [k.plaatshouder, k.tekst, k.aantal]), [["PERSOON 1", "Thomas de Vries", 2], ["TELEFOON 1", "06-12345678", 2], ["PERSOON 2", "Anna Smit", 1]]);
  assert.equal((c.html.match(/PERSOON 1/g) ?? []).length, 2);
});

test("in het document: één plaatshouder, en laat staan zet de eigen schrijfwijze terug", async () => {
  let tekst = "<p>Thomas de Vries belde. Later belde De Vries opnieuw.</p>";
  let volg = 0;
  const adapter = {
    werkomgeving: () => ({ id: "t", naam: "t", vermogens: ["inhoud-opleveren", "pii-markeren"] }),
    leverInhoud: async () => ({ formaat: "html", mediaType: "text/html", codering: "tekst", data: tekst }),
    markeerPii: async (ms) => {
      const uit = [];
      for (const m of [...ms].sort((a, b) => b.van.length - a.van.length))
        tekst = tekst.replace(new RegExp(`(?<![\\p{L}{:])${m.van}(?![\\p{L}}])`, "gu"), () => {
          const p = `p${++volg}`;
          uit.push({ plek: p, plaatshouder: m.plaatshouder, voorvertoning: true });
          return `{${p}:${m.plaatshouder}}`;
        });
      return uit;
    },
    leesPiiPlekken: async () => [...tekst.matchAll(/\{(p\d+):([^}]+)\}/g)].map((m) => ({ plek: m[1], plaatshouder: m[2], voorvertoning: true })),
    herstelPii: async (ps) => ps.forEach(({ plek, waarde }) => (tekst = tekst.replace(new RegExp(`\\{${plek}:[^}]+\\}`), waarde))),
  };
  const register = [];
  const geregistreerd = [];
  const verbinding = {
    anonimiseren: async () => ({
      tekst: "Thomas de Vries belde. Later belde De Vries opnieuw.", blokken: [], standaard: ["naam"], motor: "nep",
      treffers: [
        { soort: "naam", tekst: "Thomas de Vries", begin: 0, eind: 15, score: 0.9, bron: "model" },
        { soort: "naam", tekst: "De Vries", begin: 35, eind: 43, score: 0.8, bron: "model" },
      ],
    }),
    registreerPii: async (id, items) => {
      geregistreerd.push(...items.map((i) => i.waarde));
      return { plaatshouders: items.map((i) => { let r = register.find((x) => x.waarde === i.waarde); if (!r) register.push((r = { plaatshouder: `[PERSOON ${register.length + 1}]`, soort: i.soort, categorie: "c1", waarde: i.waarde, status: "voorvertoning" })); return { ...r, nieuw: true }; }) };
    },
    piiRegister: async () => ({ registraties: register, niveau: 1 }),
    vervallenPii: async () => undefined,
  };
  const stand = { afdruk: null, object: { identificatie: "o-1", objecttype: { naam: "nota" }, versies: [{ nummer: 1 }] } };
  const { sessie } = await anonimiseren.vindEnMarkeer(adapter, verbinding, stand, { bronversie: 1, kaarten: [] });
  assert.deepEqual(geregistreerd, ["Thomas de Vries"]);
  assert.equal(tekst, "<p>{p1:[PERSOON 1]} belde. Later belde {p2:[PERSOON 1]} opnieuw.</p>");
  assert.equal(sessie.kaarten.length, 1);
  assert.deepEqual(sessie.kaarten[0].plekken, ["p1", "p2"]);
  await anonimiseren.laatStaan(adapter, verbinding, stand, sessie, "[PERSOON 1]");
  assert.equal(tekst, "<p>Thomas de Vries belde. Later belde De Vries opnieuw.</p>");
});
