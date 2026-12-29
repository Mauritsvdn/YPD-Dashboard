"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Kandidaat } from "@/lib/types";
import NieuweKandidaat from "@/components/NieuweKandidaat";
import BulkImport from "@/components/BulkImport";
import HuidigeMailing from "@/components/HuidigeMailing";
import CvAanvragen from "@/components/CvAanvragen";
import Gebruikers from "@/components/Gebruikers";

type Tab = "kandidaat" | "mailing" | "aanvragen" | "beheer";
type KandidaatModus = "bulk" | "handmatig";

const STANDAARD_TITEL = "Selectie Beschikbare Professionals";
const STANDAARD_INTRO =
  "Een beknopte selectie van onlangs gesproken professionals van de afgelopen maand. Klik op een categorie om direct naar de profielen te gaan:";
const OPSLAG_SLEUTEL = "ypd-mailing-teksten";

export default function DashboardPage() {
  const [kandidaten, setKandidaten] = useState<Kandidaat[]>([]);
  const [laden, setLaden] = useState(true);
  const [actieveTab, setActieveTab] = useState<Tab>("kandidaat");
  const [kandidaatModus, setKandidaatModus] = useState<KandidaatModus>("bulk");
  const [bulkBezig, setBulkBezig] = useState(false);
  const [mailingTitel, setMailingTitel] = useState(STANDAARD_TITEL);
  const [introTekst, setIntroTekst] = useState(STANDAARD_INTRO);
  const [tekstenGeladen, setTekstenGeladen] = useState(false);
  const router = useRouter();

  useEffect(() => {
    async function laadKandidaten() {
      try {
        const res = await fetch("/api/kandidaten");
        if (!res.ok) throw new Error("Fout bij laden");
        const data = await res.json();
        setKandidaten(data);
      } catch {
        console.error("Kon kandidaten niet laden");
      } finally {
        setLaden(false);
      }
    }
    laadKandidaten();
  }, []);

  // Titel en intro bewaren in deze browser. Anders staan ze na verversen weer op de
  // standaardtekst en gaat de mailing ongemerkt met de verkeerde intro de deur uit.
  useEffect(() => {
    try {
      const bewaard = JSON.parse(localStorage.getItem(OPSLAG_SLEUTEL) ?? "null");
      if (typeof bewaard?.mailingTitel === "string") setMailingTitel(bewaard.mailingTitel);
      if (typeof bewaard?.introTekst === "string") setIntroTekst(bewaard.introTekst);
    } catch {
      console.warn("Bewaarde mailingteksten konden niet worden gelezen");
    }
    setTekstenGeladen(true);
  }, []);

  useEffect(() => {
    if (!tekstenGeladen) return;
    try {
      localStorage.setItem(OPSLAG_SLEUTEL, JSON.stringify({ mailingTitel, introTekst }));
    } catch {
      console.warn("Mailingteksten konden niet worden bewaard");
    }
  }, [tekstenGeladen, mailingTitel, introTekst]);

  async function voegToe(k: Kandidaat) {
    const res = await fetch("/api/kandidaten", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(k),
    });
    if (res.ok) {
      setKandidaten((prev) => [...prev, k]);
      setActieveTab("mailing");
    }
  }

  async function voegVeelToe(nieuweKandidaten: Kandidaat[], introUitDocument: string, vervang: boolean) {
    setBulkBezig(true);
    try {
      const res = await fetch(`/api/kandidaten${vervang ? "?vervang=1" : ""}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nieuweKandidaten),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "De kandidaten konden niet worden opgeslagen");
      }
      setKandidaten((prev) => (vervang ? nieuweKandidaten : [...prev, ...nieuweKandidaten]));
      if (introUitDocument) setIntroTekst(introUitDocument);
      setActieveTab("mailing");
    } finally {
      setBulkBezig(false);
    }
  }

  async function verwijder(id: string) {
    const res = await fetch(`/api/kandidaten/${id}`, { method: "DELETE" });
    if (res.ok) {
      setKandidaten((prev) => prev.filter((k) => k.id !== id));
    }
  }

  async function verwijderAlle() {
    const res = await fetch("/api/kandidaten", { method: "DELETE" });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || "Verwijderen mislukt");
    }
    setKandidaten([]);
  }

  function onVerstuurd() {
    setKandidaten([]);
    setMailingTitel(STANDAARD_TITEL);
    setIntroTekst(STANDAARD_INTRO);
  }

  async function uitloggen() {
    await fetch("/api/logout", { method: "POST" });
    router.push("/login");
  }

  const tabs: { id: Tab; label: string; badge?: number }[] = [
    { id: "kandidaat", label: "Nieuwe kandidaat" },
    { id: "mailing", label: "Huidige mailing", badge: kandidaten.length || undefined },
    { id: "aanvragen", label: "CV-aanvragen" },
    { id: "beheer", label: "Beheer" },
  ];

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white border-b border-gray-100 shadow-sm">
        <div className="max-w-5xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img src="/ypd-logo.png" alt="YPD" className="h-8" />
            <span className="font-semibold text-gray-700 text-sm hidden sm:block">Recruiter Dashboard</span>
          </div>
          <button
            onClick={uitloggen}
            className="text-sm text-gray-500 hover:text-gray-800 transition font-medium"
          >
            Uitloggen
          </button>
        </div>
      </header>

      {/* Gradient banner */}
      <div className="h-1 w-full" style={{ background: "linear-gradient(90deg, #7B3FA0, #E8547A, #E8823A, #F5A623)" }} />

      {/* Tabs */}
      <div className="bg-white border-b border-gray-100">
        <div className="max-w-5xl mx-auto px-4">
          <nav className="flex overflow-x-auto scrollbar-hide">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => !bulkBezig && setActieveTab(tab.id)}
                disabled={bulkBezig && tab.id !== "kandidaat"}
                className={`shrink-0 relative py-3.5 px-4 text-xs sm:text-sm font-semibold transition border-b-2 whitespace-nowrap ${
                  actieveTab === tab.id
                    ? "border-purple-600 text-purple-700"
                    : "border-transparent text-gray-500 hover:text-gray-700"
                }`}
              >
                {tab.label}
                {tab.badge !== undefined && tab.badge > 0 && (
                  <span className="ml-1.5 inline-flex items-center justify-center w-4 h-4 sm:w-5 sm:h-5 rounded-full text-xs text-white font-bold" style={{ background: "linear-gradient(90deg, #E8547A, #9B59B6)" }}>
                    {tab.badge}
                  </span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </div>

      {/* Inhoud */}
      <main className="max-w-5xl mx-auto px-3 sm:px-4 py-4 sm:py-8">
        {actieveTab === "kandidaat" && (
          <div className="space-y-4">
            {/* Modus toggle */}
            <div className="flex gap-2 p-1 bg-gray-100 rounded-xl w-full sm:w-fit">
              <button
                onClick={() => setKandidaatModus("bulk")}
                className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-sm font-semibold transition ${
                  kandidaatModus === "bulk"
                    ? "bg-white text-purple-700 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                📄 Maandelijks document
              </button>
              <button
                onClick={() => setKandidaatModus("handmatig")}
                className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-sm font-semibold transition ${
                  kandidaatModus === "handmatig"
                    ? "bg-white text-purple-700 shadow-sm"
                    : "text-gray-500 hover:text-gray-700"
                }`}
              >
                ➕ Handmatig
              </button>
            </div>

            {kandidaatModus === "bulk" ? (
              <BulkImport onToevoegen={voegVeelToe} bestaande={kandidaten} />
            ) : (
              <NieuweKandidaat onToevoegen={voegToe} />
            )}
          </div>
        )}
        {actieveTab === "mailing" && (
          <HuidigeMailing
            kandidaten={kandidaten}
            laden={laden}
            onVerwijder={verwijder}
            onVerwijderAlle={verwijderAlle}
            onBijwerken={(bijgewerkt) =>
              setKandidaten((prev) =>
                prev.map((k) => (k.id === bijgewerkt.id ? bijgewerkt : k))
              )
            }
            onVerstuurd={onVerstuurd}
            mailingTitel={mailingTitel}
            onMailingTitelChange={setMailingTitel}
            introTekst={introTekst}
            onIntroTekstChange={setIntroTekst}
          />
        )}
        {actieveTab === "aanvragen" && (
          <CvAanvragen />
        )}
        {actieveTab === "beheer" && (
          <Gebruikers />
        )}
      </main>
    </div>
  );
}
