import { test } from "node:test";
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
