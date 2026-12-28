import { NextResponse } from "next/server";
import { bouwMailing, grootteWaarschuwing } from "@/lib/mailing";
import { claimKandidaten, geefVrij } from "@/lib/mailing-claim";
import type { Kandidaat } from "@/lib/types";

// Ruimer dan alle Mailchimp-timeouts hieronder samen, zodat de functie niet midden in een
// verzending wordt afgebroken.
export const maxDuration = 120;

const fout = (error: string, status: number) => NextResponse.json({ error }, { status });

const NIET_VRIJGEGEVEN =
  " Let op: de professionals staan mogelijk als gearchiveerd in de database, terwijl er niets is verstuurd. Laat dit herstellen voordat je opnieuw verstuurt.";

/** Foutdetail van Mailchimp, of de HTTP-status als het antwoord geen leesbare JSON is. */
async function mailchimpDetail(res: Response): Promise<string> {
  const data = await res.json().catch(() => null);
  return data?.detail || data?.title || `HTTP ${res.status}`;
}

export async function POST(request: Request) {
  try {
    const { kandidaten, maandJaar, mailingTitel, introTekst } = (await request.json()) as {
      kandidaten: Kandidaat[];
      maandJaar?: string;
      mailingTitel?: string;
      introTekst?: string;
    };

    if (!kandidaten || kandidaten.length === 0) {
      return fout("Geen kandidaten in de mailing", 400);
    }
    const ids = kandidaten.map((k) => k.id);
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) {
      return fout("De mailing bevat een professional zonder id of een dubbele professional. Ververs de pagina.", 400);
    }

    const apiKey = process.env.MAILCHIMP_API_KEY;
    const server = process.env.MAILCHIMP_SERVER_PREFIX;
    const audienceId = process.env.MAILCHIMP_AUDIENCE_ID;
    if (!apiKey || !server || !audienceId) {
      return fout("Mailchimp is niet volledig ingesteld. Er is niets verstuurd.", 500);
    }

    // Exact dezelfde HTML-opbouw als de testmail (zie lib/mailing.ts).
    const mailing = bouwMailing({ kandidaten, maandJaar, mailingTitel, introTekst });
    const { html, onderwerp } = mailing;

    // Voorkom dat Gmail de echte mailing afknipt: dan zijn onderste kandidaten en de
    // uitschrijflink onzichtbaar. Liever niet versturen dan een kapotte mail.
    const waarschuwing = grootteWaarschuwing(mailing);
    if (waarschuwing) return fout(waarschuwing, 413);

    const mailchimp = (pad: string, method: string, seconden: number, body?: unknown) =>
      fetch(`https://${server}.api.mailchimp.com/3.0/campaigns${pad}`, {
        method,
        headers: { Authorization: `apikey ${apiKey}`, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(seconden * 1000),
      });

    // Eerst archiveren, dan pas versturen. Lukt het archiveren niet, dan gaat er niets uit.
    const claim = await claimKandidaten(ids);
    if (claim.status === "fout") {
      return fout(
        "De mailing is niet verstuurd: de database is niet bereikbaar. Probeer het later opnieuw." +
          (claim.vrijgegeven ? "" : NIET_VRIJGEGEVEN),
        500
      );
    }
    if (claim.status === "bezet") {
      return fout(
        "Er is niets verstuurd: een of meer professionals zijn al verstuurd, worden nu verstuurd of zijn verwijderd. Ververs de pagina en controleer Mailchimp." +
          (claim.vrijgegeven ? "" : NIET_VRIJGEGEVEN),
        409
      );
    }

    let campaignId: string | undefined;

    /** Alleen gebruiken als vaststaat dat er niets is verstuurd: maakt een nieuwe poging mogelijk. */
    const nietVerstuurd = async (reden: string) => {
      if (campaignId) {
        // Concept opruimen, zodat niemand het later alsnog naast de nieuwe poging verstuurt.
        await mailchimp(`/${campaignId}`, "DELETE", 10).catch((err) =>
          console.warn("Conceptcampagne opruimen mislukt:", err)
        );
      }
      const vrij = await geefVrij(ids, claim.tijdstip);
      return fout(`De mailing is niet verstuurd: ${reden}.${vrij ? "" : NIET_VRIJGEGEVEN}`, 500);
    };

    try {
      const campaignRes = await mailchimp("", "POST", 20, {
        type: "regular",
        recipients: { list_id: audienceId },
        settings: {
          subject_line: onderwerp,
          from_name: "YPD",
          reply_to: "info@ypd.nl",
          from_email: "info@ypd.nl",
        },
      });
      if (!campaignRes.ok) {
        return await nietVerstuurd(`campagne aanmaken mislukt (${await mailchimpDetail(campaignRes)})`);
      }
      campaignId = (await campaignRes.json()).id;

      const contentRes = await mailchimp(`/${campaignId}/content`, "PUT", 20, { html });
      if (!contentRes.ok) {
        return await nietVerstuurd(`inhoud instellen mislukt (${await mailchimpDetail(contentRes)})`);
      }
    } catch (err) {
      console.error("Mailchimp-campagne voorbereiden mislukt:", err);
      return await nietVerstuurd("Mailchimp is niet bereikbaar");
    }

    // Vanaf hier kan de mailing de deur uit zijn, ook als het antwoord een fout is of uitblijft.
    let geweigerd: string | null = null;
    let verstuurd = false;
    try {
      const sendRes = await mailchimp(`/${campaignId}/actions/send`, "POST", 30);
      verstuurd = sendRes.ok;
      if (sendRes.status >= 400 && sendRes.status < 500) geweigerd = await mailchimpDetail(sendRes);
      else if (!sendRes.ok) console.error("Mailchimp-verzending gaf HTTP", sendRes.status);
    } catch (err) {
      console.error("Geen antwoord op Mailchimp-verzending:", err);
    }

    if (!verstuurd) {
      const status = await mailchimp(`/${campaignId}`, "GET", 10)
        .then(async (res) => (res.ok ? ((await res.json()).status as string) : null))
        .catch(() => null);
      if (status === "sending" || status === "sent") {
        verstuurd = true;
      } else if (geweigerd !== null && status === "save") {
        return await nietVerstuurd(`Mailchimp weigerde de verzending (${geweigerd})`);
      }
    }

    if (!verstuurd) {
      // Onzeker: de claim blijft staan, zodat een nieuwe poging nooit een dubbele mailing geeft.
      return fout(
        `Het is onzeker of de mailing is verstuurd. Verstuur hem niet opnieuw vanuit het dashboard, maar controleer campagne "${onderwerp}" (${campaignId}) in Mailchimp. Staat hij daar nog als concept, dan kun je hem daar versturen.`,
        502
      );
    }

    return NextResponse.json({ ok: true, campaignId, onderwerp, htmlHash: mailing.htmlHash });
  } catch (err) {
    console.error("send-mailchimp fout:", err);
    return fout("Onverwachte fout. Controleer in Mailchimp of de mailing is verstuurd voordat je het opnieuw probeert.", 500);
  }
}
