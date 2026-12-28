import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Nepdiensten, postVerzoek } from "./nepdiensten";

const aanvraag = {
  kandidaat: "Robert",
  naam: "Test Persoon",
  email: "test@example.invalid",
  telefoonnummer: "0600000000",
  bedrijf: "Testbedrijf",
};

describe("CV-aanvraag", () => {
  let nep: Nepdiensten;
  beforeEach(() => {
    nep = new Nepdiensten();
    nep.start();
  });
  afterEach(() => {
    nep.stop();
    assert.deepEqual(nep.onbekend, []);
  });

  async function vraagAan(body: unknown = aanvraag) {
    const { POST } = await import("../app/api/cv-request/route");
    const res: Response = await POST(postVerzoek(body));
    return { status: res.status, data: await res.json() };
  }

  test("normaal: opgeslagen, YPD en aanvrager krijgen mail met het nieuwe nummer", async () => {
    const { status, data } = await vraagAan();
    assert.equal(status, 200);
    assert.deepEqual(data, { ok: true, notificatieVerstuurd: true, bevestigingVerstuurd: true });
    assert.equal(nep.cvAanvragen.length, 1);
    assert.deepEqual(nep.mails.map((m) => m.to), ["info@ypd.nl", aanvraag.email]);
    assert.match(nep.mails[1].html, /06-20112650/);
  });

  for (const [naam, fout] of [
    ["databasefout", () => ({ status: 503, body: { message: "onbereikbaar" } })],
    ["netwerkfout", () => "netwerkfout" as const],
  ] as const) {
    test(`opslag mislukt (${naam}): geen succes en geen bevestiging, wel een seintje naar YPD`, async () => {
      nep.bij.cvInsert = fout;
      const { status, data } = await vraagAan();
      assert.equal(status, 500);
      assert.ok(data.error);
      assert.ok(!data.ok);
      assert.deepEqual(nep.mails.map((m) => m.to), ["info@ypd.nl"]);
      assert.match(nep.mails[0].subject, /NIET OPGESLAGEN/);
    });
  }

  test("opslag én mail mislukt: geen succes", async () => {
    nep.bij.cvInsert = () => ({ status: 503, body: { message: "onbereikbaar" } });
    nep.bij.mail = () => ({ status: 500, body: { message: "storing", name: "application_error" } });
    assert.equal((await vraagAan()).status, 500);
  });

  test("interne mail mislukt: aanvraag blijft staan, bevestiging gaat wel uit, fout is zichtbaar", async () => {
    let eerste = true;
    nep.bij.mail = () => {
      if (!eerste) return undefined;
      eerste = false;
      return { status: 422, body: { message: "ongeldig", name: "validation_error" } };
    };
    const { status, data } = await vraagAan();
    assert.equal(status, 200);
    assert.deepEqual(data, { ok: true, notificatieVerstuurd: false, bevestigingVerstuurd: true });
    assert.equal(nep.cvAanvragen.length, 1);
    assert.deepEqual(nep.mails.map((m) => m.to), [aanvraag.email]);
  });

  test("ontbrekende Resend-sleutel laat een opgeslagen aanvraag niet mislukken", async () => {
    delete process.env.RESEND_API_KEY;
    const { status, data } = await vraagAan();
    assert.equal(status, 200);
    assert.deepEqual(data, { ok: true, notificatieVerstuurd: false, bevestigingVerstuurd: false });
    assert.equal(nep.cvAanvragen.length, 1);
  });

  test("verplichte velden ontbreken: niets opgeslagen of gemaild", async () => {
    for (const veld of ["kandidaat", "naam", "email", "telefoonnummer"]) {
      assert.equal((await vraagAan({ ...aanvraag, [veld]: "" })).status, 400, veld);
    }
    assert.equal(nep.cvAanvragen.length, 0);
    assert.equal(nep.mails.length, 0);
  });
});
