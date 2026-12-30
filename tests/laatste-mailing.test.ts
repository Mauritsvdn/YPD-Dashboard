// Het dashboard toont of er echt is verstuurd. Een storing mag nooit lijken op "niets verstuurd".
import { describe, test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { Nepdiensten, type Campagne } from "./nepdiensten";

describe("laatste mailing volgens Mailchimp", () => {
  let nep: Nepdiensten;
  beforeEach(() => {
    nep = new Nepdiensten();
    nep.start();
  });
  afterEach(() => {
    nep.stop();
    // Alleen lezen: elk ander verzoek komt in een van deze lijsten terecht.
    assert.deepEqual([nep.onbekend, nep.verzendingen, nep.mails], [[], [], []]);
  });

  const zet = (id: string, status: Campagne["status"], send_time = "", list_id = "audience-test") =>
    nep.campagnes.set(id, { id, status, send_time, list_id, emails_sent: 455, settings: { subject_line: `Onderwerp ${id}` } });
  async function haal() {
    const { GET } = await import("../app/api/laatste-mailing/route");
    const res: Response = await GET();
    return { status: res.status, data: await res.json() };
  }

  test("de nieuwste verstuurde mailing; concepten, testmails en andere lijsten tellen niet mee", async () => {
    zet("november", "sent", "2026-11-26T10:00:00+00:00");
    zet("december", "sent", "2026-12-29T21:45:00+00:00");
    zet("andere-lijst", "sent", "2026-12-30T09:00:00+00:00", "audience-anders");
    zet("testmail", "save");
    assert.deepEqual(await haal(), {
      status: 200,
      data: { mailing: { onderwerp: "Onderwerp december", bezig: false, tijdstip: "2026-12-29T21:45:00+00:00", aantal: 455 } },
    });
  });

  test("een lopende verzending gaat voor", async () => {
    zet("november", "sent", "2026-11-26T10:00:00+00:00");
    zet("december", "sending");
    const { data } = await haal();
    assert.equal(data.mailing.onderwerp, "Onderwerp december");
    assert.equal(data.mailing.bezig, true);
    assert.equal(data.mailing.tijdstip, null);
  });

  test("nog nooit iets verstuurd", async () => {
    zet("testmail", "save");
    assert.deepEqual(await haal(), { status: 200, data: { mailing: null } });
  });

  for (const [naam, storing] of [["HTTP 500", { status: 500 }], ["netwerkfout", "netwerkfout"]] as const) {
    test(`${naam} bij Mailchimp: een fout, niet 'niets verstuurd'`, async () => {
      nep.bij.lijst = () => storing;
      const { status, data } = await haal();
      assert.equal(status, 502);
      assert.ok(data.error);
      assert.equal("mailing" in data, false);
    });
  }
});
