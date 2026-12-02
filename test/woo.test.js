// Woo, fase 2: het concept van een stuk (plaatshouders met grond, keuzes en toevoegingen).
import { test } from "node:test";
import assert from "node:assert/strict";
import { woo } from "../dist/index.js";

const TEKST = "Jan Jansen schreef aan Piet. Jan Jansen woont in Haarlem, BSN 111222333. Project Duinzicht.";
function nep() {
  const vastgelegd = [];
  return {
    vastgelegd,
    versieHtml: async () => `<p>${TEKST}</p>`,
    anonimiseren: async () => ({
      tekst: TEKST,
      motor: "nep",
      treffers: [
        { begin: 0, eind: 10, soort: "naam", tekst: "Jan Jansen" },
        { begin: 23, eind: 27, soort: "naam", tekst: "Piet" },
        { begin: 29, eind: 39, soort: "naam", tekst: "Jan Jansen" },
        { begin: 49, eind: 56, soort: "plaats", tekst: "Haarlem" },
        { begin: 62, eind: 71, soort: "bsn", tekst: "111222333" },
      ],
    }),
    anonimiserenToepassen: async (inhoud, treffers) => {
      let t = TEKST;
      for (const x of [...treffers].sort((a, b) => b.begin - a.begin)) t = t.slice(0, x.begin) + x.label + t.slice(x.eind);
      const overzicht = {};
      for (const x of treffers) overzicht[x.soort] = (overzicht[x.soort] ?? 0) + 1;
      return { inhoud: { ...inhoud, data: `<p>${t}</p>` }, overzicht };
    },
    legAnonimiseringVast: async (...a) => vastgelegd.push(["weergave", ...a]),
    bewaarWooStuk: async (p, o, invoer) => (vastgelegd.push(["stuk", p, o, invoer]), { object: o, ...invoer, status: "concept" }),
  };
}
const STUK = { object: "o-1", versie: 3, formaat: "pdf" };

test("plaatshouders per waarde, met het voorstel als grond; een plaats wordt niet gelakt", async () => {
  const c = await woo.maakConcept(nep(), STUK);
  assert.equal(c.html, "<p>[PERSOON 1 · 5.1.2.e] schreef aan [PERSOON 2 · 5.1.2.e]. [PERSOON 1 · 5.1.2.e] woont in Haarlem, BSN [BSN 1 · 5.1.1.e]. Project Duinzicht.</p>");
  assert.deepEqual(c.passages, [
    { plaatshouder: "PERSOON 1", soort: "naam", grond: "5.1.2.e", aantal: 2 },
    { plaatshouder: "PERSOON 2", soort: "naam", grond: "5.1.2.e", aantal: 1 },
    { plaatshouder: "BSN 1", soort: "bsn", grond: "5.1.1.e", aantal: 1 },
  ]);
  assert.equal(c.kandidaten.find((k) => k.plaatshouder === "PLAATS 1").grond, null);
});

test("keuzes per passage (niet lakken, andere grond) en een toevoeging; dan vastleggen", async () => {
  const v = nep();
  const keuzes = { "PERSOON 2": null, "PLAATS 1": "5.1.2.h" };
  const extra = [{ tekst: "Duinzicht", grond: "5.1.2.b" }];
  const c = await woo.maakConcept(v, STUK, keuzes, extra);
  assert.ok(c.html.includes("aan Piet."));
  assert.ok(c.html.includes("woont in [PLAATS 1 · 5.1.2.h]"));
  assert.ok(c.html.includes("Project [OVERIG 1 · 5.1.2.b]."));
  const s = await woo.legConceptVast(v, "p-1", c, { keuzes, extra });
  assert.equal(s.beoordeling, "deels-openbaar");
  assert.equal(v.vastgelegd[0][0], "weergave");
  assert.equal(v.vastgelegd[0][2], 3, "de beoordeelde versie");
  assert.deepEqual(v.vastgelegd[1][3].keuzes, keuzes);
});

test("niets te lakken: openbaar, zonder gelakte weergave", async () => {
  const v = nep();
  const c = await woo.maakConcept(v, STUK, { "PERSOON 1": null, "PERSOON 2": null, "BSN 1": null });
  assert.equal(c.html, null);
  const s = await woo.legConceptVast(v, "p-1", c);
  assert.equal(s.beoordeling, "openbaar");
  assert.equal(v.vastgelegd.length, 1);
});
