import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bouwMailing } from "../lib/mailing";
import { maakKandidaten } from "./fixtures";

test("mailing toont het nummer van deze editie, met werkende bel-link", () => {
  const { html } = bouwMailing({ kandidaten: maakKandidaten(3) }, "https://ypd-dashboard.vercel.app");
  assert.match(html, /<a href="tel:\+31620112650"[^>]*>Tel: 06-20112650<\/a>/);
  assert.doesNotMatch(html, /088[\s-]*80/);
});

test("CV-aanvraagpagina en CV-mails bevatten het vaste nummer niet meer", () => {
  for (const bestand of ["app/cv-aanvragen/page.tsx", "app/api/cv-request/route.ts"]) {
    const bron = readFileSync(new URL(`../${bestand}`, import.meta.url), "utf8");
    assert.doesNotMatch(bron, /088[\s-]*80/, bestand);
    assert.match(bron, /\{TELEFOON\}/, bestand);
  }
});
