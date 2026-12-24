import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppearanceSettings } from "@/app/(metro)/[network]/definicoes/ui/AppearanceSettings";
import { NotificationSettings } from "@/app/(metro)/[network]/definicoes/ui/NotificationSettings";
import { getNetworkBySlug } from "@/app/lib/metro/config";
import "@/app/(metro)/[network]/definicoes/page.css";

export const metadata: Metadata = { title: "Definições" };

export default async function SettingsPage({ params }: { params: Promise<{ network: string }> }) {
  const { network: networkSlug } = await params;
  const network = getNetworkBySlug(networkSlug);
  if (!network) notFound();

  return (
    <section id="settingsView" className="view active">
      <section className="results visible settings-results">
        <div className="section-heading">
          <p className="eyebrow">Preferências deste browser</p>
          <h1>Definições</h1>
        </div>

        <AppearanceSettings />
        <NotificationSettings network={network} />
      </section>
    </section>
  );
}
