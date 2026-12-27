import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { JourneyMaintenance } from "@/app/(metro)/[network]/viagem/ui/JourneyMaintenance";
import { getNetworkBySlug } from "@/app/lib/metro/config";

export const metadata: Metadata = { title: "Viagem" };

export default async function JourneyPage({ params }: { params: Promise<{ network: string }> }) {
  const { network: networkSlug } = await params;
  const network = getNetworkBySlug(networkSlug);
  if (!network) notFound();
  // O planeador (JourneyPlanner) está em manutenção; o código mantém-se para ser reposto aqui.
  return <JourneyMaintenance networkSlug={network.slug} />;
}
