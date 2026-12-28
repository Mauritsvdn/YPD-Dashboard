import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSalaris } from "../lib/email-template";
import { CATEGORIEEN } from "../lib/types";

test("formatSalaris: precies één euroteken, op de juiste plek", () => {
  for (const [invoer, uitvoer] of [
    // Notaties uit het document van december 2026
    ["circa € 95.000 bruto per jaar inclusief 8% vakantiegeld", "circa € 95.000 bruto per jaar inclusief 8% vakantiegeld"],
    ["circa 85.000 bruto per jaar", "circa €85.000 bruto per jaar"],
    ["€ 100 per uur excl. btw", "€ 100 per uur excl. btw"],
    ["interimtarief op aanvraag", "Interimtarief op aanvraag"],
    ["op aanvraag", "Salaris op aanvraag"],
    // Bestaand gedrag
    ["4300", "€4.300,- bruto/maand"],
    ["85K", "85K"],
    ["62,- excl. BTW per uur", "€62,- excl. BTW per uur"],
    ["3000 tot 3500 per maand", "€3.000,- tot €3.500,- bruto/maand"],
    ["in overleg", "Salaris in overleg"],
    ["", ""],
  ]) {
    assert.equal(formatSalaris(invoer), uitvoer, invoer);
  }
});

test("alle rubrieken uit het document zijn beschikbaar, zonder dubbele", () => {
  for (const rubriek of ["Management en directie", "Finance en ERP", "Interim ondersteuning", "HR", "Sales en partnerships", "Logistiek supply chain en inkoop"]) {
    assert.ok((CATEGORIEEN as readonly string[]).includes(rubriek), rubriek);
  }
  assert.equal(new Set(CATEGORIEEN).size, CATEGORIEEN.length);
});
