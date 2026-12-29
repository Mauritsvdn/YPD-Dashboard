import { NAVIGATIE_ZIN } from "./email-template";
// Leest het maandelijkse Word-document letterlijk uit, zonder AI. Het document heeft een vaste
// opbouw: rubriekkop, dan per professional een profielregel ("Naam – 56 jaar – regio – … (RH)")
// met vier vaste kopjes. Wijkt een document daarvan af, dan geeft de lezer null terug.

export interface GelezenKandidaat {
  neepnaam: string;
  leeftijd: string;
  regio: string;
  beschikbaarheid: string;
  salaris: string;
  type: string;
  functies: string[];
  werkervaring: string[];
  opleidingen: string[];
  bijzonderheden: string;
  categorie: string;
}

export interface GelezenDocument {
  kandidaten: GelezenKandidaat[];
  introTekst: string;
  waarschuwingen: string[];
}


const PROFIELREGEL = /^(\S[^–—]{0,60}?)\s+[–—-]\s+(.+?)\s*\(([A-Za-z]{2,4})\)$/;
const KOPJE = /^(Gewenste functie(?:\(s\)|s)?|Relevante werkervaring|Relevante opleiding(?:\(en\)|en)?|Bijzonderheden)(?:\s*:\s*|\s+(?=\S)|$)/i;
const TELREGEL = /^(.*\p{L}.*?)\s+(\d{1,3})$/u;
const SALARIS = /€|salaris|tarief|\bbruto\b|\d,-|^\d+\s?K$/i;
const SALARIS_LABEL = /^(?:salarisindicatie|tariefindicatie|salaris|tarief)\s*:?\s+/i;
const GECOMBINEERD =
  /^(?:beschikbaarheid en (?:salaris|tarief)(?:indicatie)?|(?:salaris|tarief)(?:indicatie)? en beschikbaarheid)\s*:?\s+/i;

const KOP = "\u0001"; // markeert regels die in Word een echte kopstijl hebben

/** Zet de HTML van mammoth om naar regels; alinea's worden gescheiden door een lege regel. */
function naarRegels(html: string): string[] {
  return html
    .replace(/<h[1-6][^>]*>/g, `\n\n${KOP}`)
    .replace(/<br\s*\/?>/g, "\n")
    .replace(/<li[^>]*>/g, "\n")
    .replace(/<\/(?:p|h[1-6]|ul|ol|tr|table)>/g, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((regel) => regel.replace(/\s+/g, " ").trim());
}

function leesProfielregel(regel: string) {
  const match = regel.match(PROFIELREGEL);
  if (!match) return null;
  const delen = match[2].split(/\s+[–—-]\s+/).map((deel) => deel.trim());

  let leeftijd = "";
  const leeftijdMatch = delen[0].match(/^(\d{2}) jaar$/i);
  if (leeftijdMatch) {
    leeftijd = leeftijdMatch[1];
    delen.shift();
  }

  const regio = delen.shift() ?? "";
  const beschikbaarheid: string[] = [];
  const salaris: string[] = [];
  for (const deel of delen) {
    if (GECOMBINEERD.test(deel)) {
      const waarde = deel.replace(GECOMBINEERD, "");
      beschikbaarheid.push(waarde);
      salaris.push(waarde);
    } else if (SALARIS.test(deel)) {
      salaris.push(deel.replace(SALARIS_LABEL, ""));
    } else {
      beschikbaarheid.push(deel);
    }
  }

  return {
    neepnaam: match[1],
    leeftijd,
    regio,
    beschikbaarheid: beschikbaarheid.join(", "),
    salaris: salaris.join(" – "),
    type: match[3],
  };
}

type Veld = "functies" | "werkervaring" | "opleidingen" | "bijzonderheden";

function veldVanKopje(kopje: string): Veld {
  if (/^gewenste/i.test(kopje)) return "functies";
  if (/werkervaring$/i.test(kopje)) return "werkervaring";
  if (/^relevante/i.test(kopje)) return "opleidingen";
  return "bijzonderheden";
}

function leesPunten(tekst: string, veld: Veld): string[] {
  // "|" scheidt alleen functies; bij werkervaring hoort het bij de omschrijving.
  return tekst
    .split(veld === "functies" ? /\s*•\s*|\s+\|\s+/ : /\s*•\s*/)
    .map((punt) => punt.trim())
    .filter(Boolean);
}

export function leesDocument(html: string): GelezenDocument | null {
  const gemarkeerd = naarRegels(html);
  const regels = gemarkeerd.map((regel) => regel.replace(KOP, ""));
  // Een profielregel wordt altijd direct gevolgd door "Gewenste functie(s)". Zonder die eis zou
  // bijvoorbeeld een opleiding als "Bedrijfskunde – Saxion (HBO)" ook als profiel tellen.
  const isProfiel = regels.map((regel, i) => {
    const volgende = regels.slice(i + 1).find(Boolean) ?? "";
    return PROFIELREGEL.test(regel) && /^gewenste functie/i.test(volgende);
  });
  const eersteProfiel = isProfiel.indexOf(true);
  if (eersteProfiel === -1) return null;

  // De inhoudsopgave ("Finance en ERP 5") noemt de rubrieken en hun aantallen. Een regel telt
  // alleen mee als dezelfde naam verderop als losse kop terugkomt.
  const aantallen = new Map<string, number>();
  for (const regel of regels.slice(0, eersteProfiel)) {
    const telling = regel.match(TELREGEL);
    if (telling && regels.includes(telling[1])) aantallen.set(telling[1], Number(telling[2]));
  }
  // Zonder inhoudsopgave gelden de Word-koppen (behalve de titel) als rubriek.
  const isRubriek = (i: number) =>
    aantallen.size > 0
      ? aantallen.has(regels[i])
      : i > regels.findIndex(Boolean) && gemarkeerd[i].startsWith(KOP) && !isProfiel[i] && !KOPJE.test(regels[i]);

  const begin = regels.findIndex((_, i) => isRubriek(i));
  if (begin === -1 || begin > eersteProfiel) return null;

  const kandidaten: GelezenKandidaat[] = [];
  const nietGeplaatst: string[] = [];
  let categorie = "";
  let kandidaat: GelezenKandidaat | null = null;
  let veld: Veld | null = null;
  let aantalFunctieKopjes = 0;

  for (let i = begin; i < regels.length; i++) {
    let regel = regels[i];
    if (!regel) continue;
    if (isRubriek(i)) {
      categorie = regel;
      kandidaat = null;
      veld = null;
      continue;
    }

    const profiel = isProfiel[i] ? leesProfielregel(regel) : null;
    if (profiel) {
      kandidaat = { ...profiel, functies: [], werkervaring: [], opleidingen: [], bijzonderheden: "", categorie };
      kandidaten.push(kandidaat);
      veld = null;
      continue;
    }

    // Een andere Word-kop, zoals een tussenkopje, hoort niet bij het vorige profiel.
    const kopje = regel.match(KOPJE);
    if (!kopje && gemarkeerd[i].startsWith(KOP)) {
      kandidaat = null;
      veld = null;
    }
    if (kopje) {
      veld = veldVanKopje(kopje[1]);
      if (veld === "functies") aantalFunctieKopjes++;
      regel = regel.slice(kopje[0].length).trim();
      if (!regel) continue;
    }

    if (!kandidaat || !veld) nietGeplaatst.push(regel);
    else if (veld === "bijzonderheden") kandidaat.bijzonderheden = `${kandidaat.bijzonderheden} ${regel}`.trim();
    else kandidaat[veld].push(...leesPunten(regel, veld));
  }

  // Meer (of minder) kopjes dan profielregels: er is een profiel niet herkend.
  if (aantalFunctieKopjes !== kandidaten.length) return null;

  return {
    kandidaten,
    introTekst: introMetNavigatie(regels.slice(0, begin), aantallen),
    waarschuwingen: controleer(kandidaten, aantallen, nietGeplaatst),
  };
}

/**
 * Alles boven de eerste rubriek, zonder documenttitel. Op de plek van de inhoudsopgave komt de
 * navigatiezin; de mail zet daar de rubrieklinks neer.
 */
function introMetNavigatie(regels: string[], aantallen: Map<string, number>): string {
  const isTelregel = (regel: string) => aantallen.has(regel.match(TELREGEL)?.[1] ?? "");
  const inhoud = regels.slice(regels.findIndex(Boolean) + 1);
  const eerste = inhoud.findIndex(isTelregel);
  const plek = eerste === -1 ? inhoud.length : eerste;
  const tekst = (deel: string[]) =>
    deel
      .filter((regel) => !isTelregel(regel))
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  const boven = tekst(inhoud.slice(0, plek));
  const onder = tekst(inhoud.slice(plek));
  return boven || onder ? [boven, NAVIGATIE_ZIN, onder].filter(Boolean).join("\n\n") : "";
}

function controleer(
  kandidaten: GelezenKandidaat[],
  aantallen: Map<string, number>,
  nietGeplaatst: string[]
): string[] {
  const meldingen: string[] = [];
  for (const [rubriek, verwacht] of aantallen) {
    const gevonden = kandidaten.filter((k) => k.categorie === rubriek).length;
    if (gevonden !== verwacht) {
      meldingen.push(`${rubriek}: het document noemt ${verwacht} professionals, maar bevat er ${gevonden}.`);
    }
  }
  for (const k of kandidaten) {
    const leeg = (
      [
        ["regio", k.regio],
        ["beschikbaarheid", k.beschikbaarheid],
        ["salaris/tarief", k.salaris],
        ["gewenste functie(s)", k.functies.length],
        ["werkervaring", k.werkervaring.length],
        ["opleidingen", k.opleidingen.length],
        ["bijzonderheden", k.bijzonderheden],
      ] as const
    )
      .filter(([, waarde]) => !waarde)
      .map(([naam]) => naam);
    if (leeg.length) meldingen.push(`${k.neepnaam}: niet in het document vermeld: ${leeg.join(", ")}.`);
  }
  for (const regel of nietGeplaatst) {
    meldingen.push(`Niet overgenomen, hoort bij geen profiel: "${regel}"`);
  }
  return meldingen;
}
