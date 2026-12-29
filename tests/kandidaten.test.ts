import { describe, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { maakKandidaten } from "./fixtures";
import { postVerzoek } from "./nepdiensten";

test("een geïmporteerde lijst gaat in één insert, op volgorde van het document", async (t) => {
  process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://supabase.invalid";
  process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test";
  const inserts: { id: string; created_at: string }[][] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init: RequestInit) => {
    assert.match(String(url), /^https:\/\/supabase\.invalid\/rest\/v1\/kandidaten/);
    inserts.push(JSON.parse(String(init.body)));
    return new Response(null, { status: 201 });
  });
  const { POST } = await import("../app/api/kandidaten/route");
  const lijst = maakKandidaten(18);

  assert.equal((await POST(postVerzoek(lijst))).status, 200);
  assert.equal(inserts.length, 1);
  const opgehaald = [...inserts[0]].reverse().sort((a, b) => a.created_at.localeCompare(b.created_at));
  assert.deepEqual(opgehaald.map((k) => k.id), lijst.map((k) => k.id));

  assert.equal((await POST(postVerzoek(lijst[0]))).status, 200);
  assert.equal(inserts[1].length, 1);
});

describe("de hele mailing vervangen", () => {
  const nieuw = maakKandidaten(3).map((k, i) => ({ ...k, id: `nieuw-${i}` }));

  /** Nagebootste tabel; `storing` laat de zoveelste aanroep van een methode mislukken. */
  async function vervang(
    t: TestContext,
    storing: Partial<Record<"POST" | "DELETE" | "GET", (keer: number) => "voor" | "na" | undefined>> = {}
  ) {
    process.env.NEXT_PUBLIC_SUPABASE_URL ||= "https://supabase.invalid";
    process.env.SUPABASE_SERVICE_ROLE_KEY ||= "test";
    let rijen: { id: string; verstuurd_op: string | null }[] = [
      { id: "oud-1", verstuurd_op: null },
      { id: "oud-2", verstuurd_op: null },
      { id: "archief", verstuurd_op: "2026-11-01" },
    ];
    const keren: Record<string, number> = {};
    t.mock.method(globalThis, "fetch", async (invoer: string | URL, init: RequestInit = {}) => {
      const url = new URL(String(invoer));
      assert.equal(url.host, "supabase.invalid");
      const methode = (init.method ?? "GET") as "POST" | "DELETE" | "GET";
      keren[methode] = (keren[methode] ?? 0) + 1;
      const fout = storing[methode]?.(keren[methode]);
      const mislukt = () => new Response(JSON.stringify({ message: "storing" }), { status: 500 });
      if (fout === "voor") return mislukt();

      const id = url.searchParams.get("id") ?? "";
      const ids = [...id.matchAll(/[\w-]+(?=[",)])/g)].map((m) => m[0]);
      const past = (r: (typeof rijen)[number]) =>
        (url.searchParams.get("verstuurd_op") !== "is.null" || r.verstuurd_op === null) &&
        (!id || (id.startsWith("not.in.") ? !ids.includes(r.id) : ids.includes(r.id)));
      let antwoord: unknown = null;
      if (methode === "POST") rijen.push(...JSON.parse(String(init.body)).map((k: { id: string }) => ({ id: k.id, verstuurd_op: null })));
      if (methode === "DELETE") rijen = rijen.filter((r) => !past(r));
      if (methode === "GET") antwoord = rijen.filter(past).map(({ id }) => ({ id }));
      return fout === "na" ? mislukt() : new Response(JSON.stringify(antwoord ?? []), { status: 200 });
    });
    const { POST } = await import("../app/api/kandidaten/route");
    const res: Response = await POST(
      new Request("http://localhost/api/kandidaten?vervang=1", { method: "POST", body: JSON.stringify(nieuw) })
    );
    return { status: res.status, error: (await res.json()).error, ids: rijen.map((r) => r.id).sort() };
  }

  const OUD = ["archief", "oud-1", "oud-2"];
  const NIEUW = ["archief", "nieuw-0", "nieuw-1", "nieuw-2"];

  test("alleen de nieuwe lijst blijft over; verstuurde profielen blijven staan", async (t) => {
    assert.deepEqual(await vervang(t), { status: 200, error: undefined, ids: NIEUW });
  });

  test("opslaan mislukt: de oude mailing blijft staan", async (t) => {
    const r = await vervang(t, { POST: () => "voor" });
    assert.equal(r.status, 500);
    assert.deepEqual(r.ids, OUD);
  });

  test("verwijderen mislukt: de oude mailing blijft staan, zonder dubbele", async (t) => {
    const r = await vervang(t, { DELETE: (keer) => (keer === 1 ? "voor" : undefined) });
    assert.equal(r.status, 500);
    assert.match(r.error, /oude mailing staat er nog/);
    assert.deepEqual(r.ids, OUD);
  });

  test("verwijderen lukte maar het antwoord ging verloren: de nieuwe lijst blijft staan", async (t) => {
    assert.deepEqual(await vervang(t, { DELETE: () => "na" }), { status: 200, error: undefined, ids: NIEUW });
  });

  test("status onbekend: er wordt niets extra verwijderd en dat wordt gemeld", async (t) => {
    const r = await vervang(t, { DELETE: () => "voor", GET: () => "voor" });
    assert.equal(r.status, 500);
    assert.match(r.error, /deels gelukt/);
    assert.equal(r.ids.length, OUD.length + nieuw.length);
  });
});
