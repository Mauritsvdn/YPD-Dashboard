import { NextResponse } from "next/server";
import { supabase } from "@/lib/supabase";
import type { Kandidaat } from "@/lib/types";

// Haal alle actieve kandidaten op (nog niet verstuurd)
export async function GET() {
  const { data, error } = await supabase
    .from("kandidaten")
    .select("*")
    .is("verstuurd_op", null)
    .order("created_at", { ascending: true });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const kandidaten: Kandidaat[] = (data ?? []).map((k) => ({
    id: k.id,
    neepnaam: k.neepnaam,
    leeftijd: k.leeftijd ?? "",
    regio: k.regio,
    beschikbaarheid: k.beschikbaarheid,
    salaris: k.salaris,
    type: k.type,
    functies: k.functies ?? [],
    werkervaring: k.werkervaring ?? [],
    opleidingen: k.opleidingen ?? [],
    bijzonderheden: k.bijzonderheden,
    categorie: k.categorie,
    pitchTekst: k.pitch_tekst,
  }));

  return NextResponse.json(kandidaten);
}

// Verwijder alle actieve kandidaten (die nu in de mailing staan).
// Reeds verstuurde/gearchiveerde kandidaten blijven ongemoeid.
export async function DELETE() {
  const { error } = await supabase
    .from("kandidaten")
    .delete()
    .is("verstuurd_op", null);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

// Voeg één kandidaat of een hele lijst toe. Een lijst gaat in één insert: alles of niets.
// Met ?vervang=1 komt de lijst in de plaats van alles wat nu in de mailing staat.
export async function POST(request: Request) {
  const body: Kandidaat | Kandidaat[] = await request.json();
  const kandidaten = Array.isArray(body) ? body : [body];
  const nu = Date.now();
  const vervang = new URL(request.url).searchParams.get("vervang") === "1";
  if (vervang && kandidaten.length === 0) {
    return NextResponse.json({ error: "Geen kandidaten om de mailing mee te vervangen" }, { status: 400 });
  }

  const { error } = await supabase.from("kandidaten").insert(
    kandidaten.map((kandidaat, i) => ({
      id: kandidaat.id,
      neepnaam: kandidaat.neepnaam,
      leeftijd: kandidaat.leeftijd ?? "",
      regio: kandidaat.regio,
      beschikbaarheid: kandidaat.beschikbaarheid,
      salaris: kandidaat.salaris,
      type: kandidaat.type,
      functies: kandidaat.functies,
      werkervaring: kandidaat.werkervaring,
      opleidingen: kandidaat.opleidingen,
      bijzonderheden: kandidaat.bijzonderheden,
      categorie: kandidaat.categorie,
      pitch_tekst: kandidaat.pitchTekst,
      // GET sorteert op created_at; oplopend houdt de volgorde van het document vast.
      created_at: new Date(nu + i).toISOString(),
    }))
  );

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (vervang) {
    const probleem = await verwijderOude(kandidaten.map((k) => k.id));
    if (probleem) return NextResponse.json({ error: probleem }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}

/**
 * Verwijdert alle actieve kandidaten behalve de zojuist opgeslagen lijst. Pas ná het opslaan,
 * zodat de mailing nooit leeg achterblijft. Geeft een foutmelding terug, of null als het lukte.
 */
async function verwijderOude(nieuweIds: string[]): Promise<string | null> {
  const nieuw = `(${nieuweIds.map((id) => `"${id}"`).join(",")})`;
  const { error } = await supabase
    .from("kandidaten")
    .delete()
    .is("verstuurd_op", null)
    .not("id", "in", nieuw);
  if (!error) return null;
  console.error("Oude kandidaten verwijderen mislukt:", error);

  // Het antwoord kan verloren zijn gegaan terwijl het verwijderen wel lukte. Haal de nieuwe
  // lijst daarom alleen weg als vaststaat dat de oude er nog is.
  const { data: oude, error: leesFout } = await supabase
    .from("kandidaten")
    .select("id")
    .is("verstuurd_op", null)
    .not("id", "in", nieuw);
  if (!leesFout && oude.length === 0) return null;
  if (!leesFout) {
    const { error: herstelFout } = await supabase.from("kandidaten").delete().in("id", nieuweIds);
    if (!herstelFout) return "Vervangen is mislukt. De oude mailing staat er nog; probeer het opnieuw.";
  }
  return "Vervangen is maar deels gelukt: de oude en nieuwe kandidaten staan mogelijk allebei in de mailing. Ververs de pagina en controleer de lijst voordat je verstuurt.";
}
