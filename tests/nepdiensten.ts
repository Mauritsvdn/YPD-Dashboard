// Nagebootste Supabase, Mailchimp en Resend met eigen status. Een onbekende URL gooit een
// fout én wordt vastgelegd, zodat een test nooit ongemerkt een echte dienst kan aanroepen.

type Antwoord = { status: number; body?: unknown };
type Ingreep = () => Antwoord | "netwerkfout" | undefined;

export interface Campagne {
  id: string;
  status: "save" | "sending" | "sent";
  html?: string;
  list_id?: string;
  send_time?: string;
  emails_sent?: number;
  settings?: { subject_line: string };
}

export class Nepdiensten {
  /** kandidaat-id → verstuurd_op (null = staat klaar in de mailing) */
  kandidaten = new Map<string, string | null>();
  cvAanvragen: Record<string, unknown>[] = [];
  campagnes = new Map<string, Campagne>();
  mails: { to: string; subject: string; html: string }[] = [];
  verzendingen: string[] = [];
  onbekend: string[] = [];

  /** Verstoringen per stap; een ingreep die undefined teruggeeft laat de stap normaal verlopen. */
  bij: Partial<
    Record<"claim" | "vrijgave" | "cvInsert" | "aanmaken" | "inhoud" | "verzenden" | "status" | "lijst" | "mail", Ingreep>
  > = {};

  private echteFetch = globalThis.fetch;
  private env = { ...process.env };

  start() {
    Object.assign(process.env, {
      MAILCHIMP_API_KEY: "test-key",
      MAILCHIMP_SERVER_PREFIX: "us1",
      MAILCHIMP_AUDIENCE_ID: "audience-test",
      NEXT_PUBLIC_BASE_URL: "https://ypd-dashboard.vercel.app",
      NEXT_PUBLIC_SUPABASE_URL: "https://supabase.invalid",
      SUPABASE_SERVICE_ROLE_KEY: "test",
      RESEND_API_KEY: "re_test",
    });
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => this.fetch(input, init)) as typeof fetch;
  }

  stop() {
    globalThis.fetch = this.echteFetch;
    process.env = { ...this.env };
  }

  private async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" && init.body ? JSON.parse(init.body) : undefined;
    // Laat gelijktijdige verzoeken echt door elkaar lopen.
    await new Promise((r) => setTimeout(r, 1));

    const stap = (naam: keyof Nepdiensten["bij"], normaal: () => Antwoord): Response => {
      const ingreep = this.bij[naam]?.();
      if (ingreep === "netwerkfout") throw new TypeError("fetch failed");
      const { status, body: antwoord } = ingreep ?? normaal();
      return new Response(status === 204 ? null : JSON.stringify(antwoord ?? {}), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    };

    if (url.host === "supabase.invalid" && url.pathname === "/rest/v1/kandidaten" && method === "PATCH") {
      const nieuw = body.verstuurd_op as string | null;
      return stap(nieuw ? "claim" : "vrijgave", () => ({ status: 200, body: this.werkKandidatenBij(url, nieuw) }));
    }
    if (url.host === "supabase.invalid" && url.pathname === "/rest/v1/cv_requests" && method === "POST") {
      return stap("cvInsert", () => {
        this.cvAanvragen.push(body);
        return { status: 201 };
      });
    }
    if (url.host === "api.resend.com" && url.pathname === "/emails" && method === "POST") {
      return stap("mail", () => {
        this.mails.push(body);
        return { status: 200, body: { id: `mail-${this.mails.length}` } };
      });
    }
    if (url.host === "us1.api.mailchimp.com") {
      const [, id, actie] = url.pathname.match(/^\/3\.0\/campaigns(?:\/([^/]+)(\/.*)?)?$/) ?? [];
      if (!id && method === "POST") {
        return stap("aanmaken", () => {
          const campagne: Campagne = { id: `camp-${this.campagnes.size + 1}`, status: "save" };
          this.campagnes.set(campagne.id, campagne);
          return { status: 200, body: campagne };
        });
      }
      if (!id && method === "GET") {
        return stap("lijst", () => {
          const zoek = url.searchParams;
          const campaigns = [...this.campagnes.values()]
            .filter((c) => c.status === zoek.get("status") && c.list_id === zoek.get("list_id"))
            .sort((a, b) => (b.send_time ?? "").localeCompare(a.send_time ?? ""))
            .slice(0, Number(zoek.get("count")));
          return { status: 200, body: { campaigns } };
        });
      }
      const campagne = this.campagnes.get(id ?? "");
      if (campagne && method === "PUT" && actie === "/content") {
        return stap("inhoud", () => {
          campagne.html = body.html;
          return { status: 200 };
        });
      }
      if (campagne && method === "POST" && actie === "/actions/send") {
        this.verzendingen.push(campagne.id);
        return stap("verzenden", () => {
          campagne.status = "sending";
          return { status: 204 };
        });
      }
      if (campagne && method === "GET" && !actie) return stap("status", () => ({ status: 200, body: campagne }));
      if (campagne && method === "DELETE" && !actie) {
        this.campagnes.delete(campagne.id);
        return new Response(null, { status: 204 });
      }
    }
    this.onbekend.push(`${method} ${url}`);
    throw new Error(`Onverwachte aanroep in test: ${method} ${url}`);
  }

  /** Past de PostgREST-filters toe die de route gebruikt: id=in.(…), verstuurd_op=is.null / eq.<tijd>. */
  private werkKandidatenBij(url: URL, nieuw: string | null) {
    const ids = url.searchParams.get("id")!.replace(/^in\.\(|\)$/g, "").split(",").map((i) => i.replace(/"/g, ""));
    const filter = url.searchParams.get("verstuurd_op");
    const geraakt = ids.filter((id) => {
      if (!this.kandidaten.has(id)) return false;
      const huidig = this.kandidaten.get(id)!;
      if (filter === "is.null") return huidig === null;
      if (filter?.startsWith("eq.")) return huidig === filter.slice(3);
      return true;
    });
    for (const id of geraakt) this.kandidaten.set(id, nieuw);
    return geraakt.map((id) => ({ id }));
  }
}

export function postVerzoek(body: unknown) {
  return new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body) });
}
