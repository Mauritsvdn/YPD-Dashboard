import { supabase } from "./supabase";

/**
 * Claimt kandidaten vóór verzending door `verstuurd_op` te zetten, uitsluitend waar dat nog
 * leeg is. Postgres voert dit atomair uit: van twee gelijktijdige of herhaalde verzoeken kan
 * er maar één een kandidaat claimen. Zo leidt een retry nooit tot een tweede mailing.
 */
export type Claim =
  | { status: "geclaimd"; tijdstip: string }
  | { status: "bezet"; vrijgegeven: boolean }
  | { status: "fout"; vrijgegeven: boolean };

/** Tijdstip met willekeurige microseconden, zodat het ook als herkenning van deze claim dient. */
function uniekTijdstip(): string {
  const micro = String(Math.floor(Math.random() * 1000)).padStart(3, "0");
  return new Date().toISOString().replace("Z", `${micro}Z`);
}

export async function claimKandidaten(ids: string[]): Promise<Claim> {
  const tijdstip = uniekTijdstip();
  const { data, error } = await supabase
    .from("kandidaten")
    .update({ verstuurd_op: tijdstip })
    .in("id", ids)
    .is("verstuurd_op", null)
    .select("id");

  if (error) {
    console.error("Kandidaten claimen mislukt:", error);
    // Het antwoord kan verloren zijn gegaan terwijl de claim wel is opgeslagen.
    return { status: "fout", vrijgegeven: await geefVrij(ids, tijdstip) };
  }
  if (data.length !== ids.length) {
    return { status: "bezet", vrijgegeven: data.length === 0 || (await geefVrij(ids, tijdstip)) };
  }
  return { status: "geclaimd", tijdstip };
}

/** Zet alleen de kandidaten van déze claim terug. Geeft false als dat niet is gelukt. */
export async function geefVrij(ids: string[], tijdstip: string): Promise<boolean> {
  const { error } = await supabase
    .from("kandidaten")
    .update({ verstuurd_op: null })
    .in("id", ids)
    .eq("verstuurd_op", tijdstip);
  if (error) console.error("Kandidaten vrijgeven mislukt:", error);
  return !error;
}
