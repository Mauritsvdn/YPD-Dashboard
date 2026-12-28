// Verzending van de echte mailing: een storing mag nooit als succes gelden en een retry mag
// nooit tot een tweede verzending leiden. Alles is gemockt; zie nepdiensten.ts.
import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Nepdiensten, postVerzoek } from "./nepdiensten";
import { maakKandidaten } from "./fixtures";

describe("mailing versturen", () => {
  const kandidaten = maakKandidaten(3);
  let nep: Nepdiensten;

  beforeEach(() => {
    nep = new Nepdiensten();
    for (const k of kandidaten) nep.kandidaten.set(k.id, null);
    nep.start();
  });
  afterEach(() => {
    nep.stop();
    assert.deepEqual(nep.onbekend, []);
  });

  async function verstuur(lijst: unknown[] = kandidaten) {
    const { POST } = await import("../app/api/send-mailchimp/route");
    const res: Response = await POST(postVerzoek({ kandidaten: lijst, maandJaar: "december 2026" }));
    return { status: res.status, data: await res.json() };
  }
  const gearchiveerd = () => [...nep.kandidaten.values()].filter(Boolean).length;

  test("normaal: één verzending en alle kandidaten gearchiveerd", async () => {
    const { status, data } = await verstuur();
    assert.equal(status, 200, JSON.stringify(data));
    assert.equal(data.ok, true);
    assert.equal(nep.verzendingen.length, 1);
    assert.equal(gearchiveerd(), 3);
  });

  test("opslag mislukt: geen succesmelding en niets verstuurd", async () => {
    nep.bij.claim = () => ({ status: 503, body: { message: "database onbereikbaar" } });
    const { status, data } = await verstuur();
    assert.equal(status, 500);
    assert.ok(data.error);
    assert.equal(nep.verzendingen.length, 0);
    assert.equal(nep.campagnes.size, 0);
  });

  test("tweede poging na een geslaagde verzending verstuurt niet opnieuw", async () => {
    await verstuur();
    const { status, data } = await verstuur();
    assert.equal(status, 409);
    assert.match(data.error, /al verstuurd/);
    assert.equal(nep.verzendingen.length, 1);
  });

  test("twee gelijktijdige verzoeken leiden tot één verzending", async () => {
    const statussen = (await Promise.all([verstuur(), verstuur()])).map((r) => r.status).sort();
    assert.deepEqual(statussen, [200, 409]);
    assert.equal(nep.verzendingen.length, 1);
    assert.equal(gearchiveerd(), 3);
  });

  test("één kandidaat al verstuurd: niets versturen en de rest blijft klaarstaan", async () => {
    nep.kandidaten.set(kandidaten[0].id, "2026-11-01T10:00:00.000000Z");
    assert.equal((await verstuur()).status, 409);
    assert.equal(nep.verzendingen.length, 0);
    assert.deepEqual([...nep.kandidaten.values()], ["2026-11-01T10:00:00.000000Z", null, null]);
  });

  for (const stap of ["aanmaken", "inhoud"] as const) {
    test(`fout bij campagne-${stap}: retry kan en verstuurt precies één keer`, async () => {
      nep.bij[stap] = () => "netwerkfout";
      assert.equal((await verstuur()).status, 500);
      assert.equal(nep.verzendingen.length, 0);
      assert.equal(gearchiveerd(), 0);
      assert.equal(nep.campagnes.size, 0, "geen losse conceptcampagne achterlaten");

      delete nep.bij[stap];
      assert.equal((await verstuur()).status, 200);
      assert.equal(nep.verzendingen.length, 1);
    });
  }

  test("verbinding valt weg terwijl Mailchimp wél verstuurde: succes, en retry verstuurt niet", async () => {
    nep.bij.verzenden = () => {
      nep.campagnes.get(nep.verzendingen[0])!.status = "sending";
      return "netwerkfout";
    };
    assert.equal((await verstuur()).status, 200);
    assert.equal((await verstuur()).status, 409);
    assert.equal(nep.verzendingen.length, 1);
  });

  for (const [naam, status] of [
    ["status onbekend", () => "netwerkfout" as const],
    ["status nog 'save'", () => undefined],
  ] as const) {
    test(`5xx bij verzenden, ${naam}: geen succes, geen retry, campagne blijft staan`, async () => {
      nep.bij.verzenden = () => ({ status: 503 });
      nep.bij.status = status;
      const eerste = await verstuur();
      assert.equal(eerste.status, 502);
      assert.match(eerste.data.error, /niet opnieuw/i);
      assert.match(eerste.data.error, /camp-1/);
      assert.equal(nep.campagnes.size, 1);

      nep.bij = {};
      assert.equal((await verstuur()).status, 409);
      assert.equal(nep.verzendingen.length, 1);
    });
  }

  test("Mailchimp weigert de verzending (4xx): niets verstuurd, retry kan", async () => {
    nep.bij.verzenden = () => ({ status: 400, body: { detail: "Campaign not ready" } });
    const eerste = await verstuur();
    assert.equal(eerste.status, 500);
    assert.match(eerste.data.error, /Campaign not ready/);
    assert.equal(gearchiveerd(), 0);

    nep.bij = {};
    assert.equal((await verstuur()).status, 200);
    assert.equal([...nep.campagnes.values()].filter((c) => c.status === "sending").length, 1);
  });

  test("vrijgeven mislukt: expliciet gemeld dat er niets is verstuurd", async () => {
    nep.bij.aanmaken = () => ({ status: 500 });
    nep.bij.vrijgave = () => ({ status: 503 });
    const { status, data } = await verstuur();
    assert.equal(status, 500);
    assert.match(data.error, /niet verstuurd[^]*gearchiveerd/i);
    assert.equal(nep.verzendingen.length, 0);
  });

  test("kandidaat zonder id wordt geweigerd, dubbele kandidaat ook", async () => {
    assert.equal((await verstuur([{ ...kandidaten[0], id: "" }])).status, 400);
    assert.equal((await verstuur([kandidaten[0], kandidaten[0]])).status, 400);
    assert.equal(nep.verzendingen.length, 0);
  });
});
