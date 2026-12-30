import { NextResponse } from "next/server";
import type { LaatsteMailing } from "@/lib/types";

export const dynamic = "force-dynamic";

interface MailchimpCampagne {
  status: "sent" | "sending";
  send_time?: string;
  emails_sent?: number;
  settings?: { subject_line?: string };
}

/**
 * De laatste mailing die echt naar de lijst is gegaan, volgens Mailchimp. Alleen lezen.
 * Testmails blijven in Mailchimp een concept (status "save") en tellen dus niet mee.
 */
export async function GET() {
  try {
    const apiKey = process.env.MAILCHIMP_API_KEY;
    const server = process.env.MAILCHIMP_SERVER_PREFIX;
    const audienceId = process.env.MAILCHIMP_AUDIENCE_ID;
    if (!apiKey || !server || !audienceId) throw new Error("Mailchimp is niet volledig ingesteld");

    const nieuwste = async (status: MailchimpCampagne["status"]) => {
      const params = new URLSearchParams({
        status,
        list_id: audienceId,
        sort_field: status === "sent" ? "send_time" : "create_time",
        sort_dir: "DESC",
        count: "1",
        fields: "campaigns.status,campaigns.send_time,campaigns.emails_sent,campaigns.settings.subject_line",
      });
      const res = await fetch(`https://${server}.api.mailchimp.com/3.0/campaigns?${params}`, {
        headers: { Authorization: `apikey ${apiKey}` },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) throw new Error(`Mailchimp gaf HTTP ${res.status}`);
      return ((await res.json()).campaigns as MailchimpCampagne[])[0];
    };

    const [bezig, verstuurd] = await Promise.all([nieuwste("sending"), nieuwste("sent")]);
    const campagne = bezig ?? verstuurd;
    const mailing: LaatsteMailing | null = campagne
      ? {
          onderwerp: campagne.settings?.subject_line ?? "",
          bezig: campagne.status === "sending",
          tijdstip: campagne.send_time || null,
          aantal: campagne.emails_sent ?? 0,
        }
      : null;
    return NextResponse.json({ mailing });
  } catch (err) {
    console.error("laatste-mailing fout:", err);
    return NextResponse.json({ error: "Status van de laatste mailing ophalen mislukt" }, { status: 502 });
  }
}
