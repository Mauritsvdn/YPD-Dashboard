// Fictieve profielen in dezelfde opbouw als het maanddocument (HTML zoals mammoth die levert).
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { leesDocument } from "../lib/document-lezer";

const p = (...regels: string[]) => regels.map((r) => `<p>${r}</p>`).join("");
/** Kopje en inhoud in één alinea, zoals bij de helft van de profielen. */
const compact = (regel: string, functies = "Functie A • Functie B") =>
  p(
    `<strong>${regel}</strong>`,
    `<strong>Gewenste functie(s)</strong><br />${functies}`,
    "<strong>Relevante werkervaring</strong><br />Manager | leiding aan 5 mensen • Adviseur – zorg",
    "<strong>Relevante opleidingen</strong><br />Bedrijfskunde – Saxion (HBO)",
    "<strong>Bijzonderheden</strong><br />Eerste zin."
  );
/** Kopjes met dubbele punt en losse alinea's of opsommingen. */
const uitgebreid = (regel: string) =>
  p(regel, "Gewenste functie(s):", "Functie A", "Functie B", "Relevante werkervaring:") +
  "<ul><li>Ervaring A</li><li>Ervaring B</li></ul>" +
  p("Relevante opleidingen:", "Bedrijfskunde – Saxion (HBO)", "Bijzonderheden:", "Eerste zin.", "Tweede zin &amp; slot.");

const kop = p(
  "YPD professionals december 2026",
  "Fijn nieuwjaar in 2027.<br /><br />Hartelijke groet,<br />Mascha &amp; Team YPD",
  "Een selectie van professionals.",
  "Finance en ERP   3 ",
  "Nieuwe rubriek   3 ",
  "Op zoek naar versterking?"
);
const document = () =>
  kop +
  "<h1>Finance en ERP</h1>" +
  compact("Anna – 56 jaar – regio Oost – beschikbaarheid en salarisindicatie op aanvraag (RH)") +
  uitgebreid("Bram – 42 jaar – Borne – huidig salaris circa € 95.000 bruto per jaar + auto, bespreekbaar (IN)") +
  uitgebreid("Carla – Azië – op afstand – uren in overleg – tarief € 100 per uur excl. btw (MB) ") +
  "<h1>Nieuwe rubriek</h1><h2>Tussenkopje</h2>" +
  compact("Dirk – 26 jaar – Almelo – 16–20 uur – per direct – salarisindicatie circa € 85.000 bruto per jaar (MB)", "Sales Manager | Account Manager") +
  compact("Els – 37 jaar – Hengelo – 32 uur – salarisindicatie in overleg (RH)");

describe("maanddocument letterlijk uitlezen", () => {
  const gelezen = leesDocument(document())!;
  const kandidaat = (naam: string) => gelezen.kandidaten.find((k) => k.neepnaam === naam)!;
  const kopregel = (naam: string) => {
    const { leeftijd, regio, beschikbaarheid, salaris, type } = kandidaat(naam);
    return [leeftijd, regio, beschikbaarheid, salaris, type];
  };

  test("profielregels: elk deel komt volledig in het juiste veld", () => {
    assert.deepEqual(gelezen.kandidaten.map((k) => k.neepnaam), ["Anna", "Bram", "Carla", "Dirk", "Els"]);
    assert.deepEqual(kopregel("Anna"), ["56", "regio Oost", "op aanvraag", "op aanvraag", "RH"]);
    assert.deepEqual(kopregel("Bram"), ["42", "Borne", "", "huidig salaris circa € 95.000 bruto per jaar + auto, bespreekbaar", "IN"]);
    assert.deepEqual(kopregel("Carla"), ["", "Azië", "op afstand, uren in overleg", "€ 100 per uur excl. btw", "MB"]);
    assert.deepEqual(kopregel("Dirk"), ["26", "Almelo", "16–20 uur, per direct", "circa € 85.000 bruto per jaar", "MB"]);
    assert.deepEqual(kopregel("Els"), ["37", "Hengelo", "32 uur", "in overleg", "RH"]);
  });

  test("inhoud onder de kopjes, in beide schrijfwijzen", () => {
    assert.deepEqual(kandidaat("Anna").functies, ["Functie A", "Functie B"]);
    assert.deepEqual(kandidaat("Anna").werkervaring, ["Manager | leiding aan 5 mensen", "Adviseur – zorg"]);
    assert.deepEqual(kandidaat("Bram").functies, ["Functie A", "Functie B"]);
    assert.deepEqual(kandidaat("Bram").werkervaring, ["Ervaring A", "Ervaring B"]);
    assert.deepEqual(kandidaat("Bram").opleidingen, ["Bedrijfskunde – Saxion (HBO)"]);
    assert.equal(kandidaat("Bram").bijzonderheden, "Eerste zin. Tweede zin & slot.");
    assert.deepEqual(kandidaat("Dirk").functies, ["Sales Manager", "Account Manager"]);
  });

  test("rubrieken komen uit het document; een tussenkopje is geen rubriek", () => {
    assert.deepEqual(gelezen.kandidaten.map((k) => k.categorie), [
      "Finance en ERP", "Finance en ERP", "Finance en ERP", "Nieuwe rubriek", "Nieuwe rubriek",
    ]);
  });

  test("introductietekst met regeleinden, zonder titel en inhoudsopgave", () => {
    assert.equal(
      gelezen.introTekst,
      "Fijn nieuwjaar in 2027.\n\nHartelijke groet,\nMascha & Team YPD\n\nEen selectie van professionals.\n\nKlik op een categorie om direct naar de profielen te gaan:\n\nOp zoek naar versterking?"
    );
  });

  test("afwijkend aantal, ontbrekend veld en losse tekst worden gemeld", () => {
    assert.deepEqual(gelezen.waarschuwingen, [
      "Nieuwe rubriek: het document noemt 3 professionals, maar bevat er 2.",
      "Bram: niet in het document vermeld: beschikbaarheid.",
      'Niet overgenomen, hoort bij geen profiel: "Tussenkopje"',
    ]);
  });

  test("zonder inhoudsopgave gelden de Word-koppen als rubriek", () => {
    const html = p("Titel", "Intro.") + "<h1>IT</h1>" + compact("Anna – 30 jaar – Oost – 32 uur – € 4.000 bruto per maand (NN)");
    assert.equal(leesDocument(html)!.kandidaten[0].categorie, "IT");
  });

  test("andere opbouw of een niet-herkende profielregel: null, zodat de AI-route het overneemt", () => {
    assert.equal(leesDocument(p("Zomaar een document", "Jan is controller.")), null);
    assert.equal(leesDocument(document().replace(" (IN)", "")), null);
  });
});
