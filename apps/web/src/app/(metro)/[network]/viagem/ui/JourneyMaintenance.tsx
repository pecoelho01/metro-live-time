"use client";

import { useEffect } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import type { NetworkSlug } from "@/app/lib/metro/types";

const REDIRECT_DELAY_SECONDS = 5;

export function JourneyMaintenance({ networkSlug }: { networkSlug: NetworkSlug }) {
  const router = useRouter();

  useEffect(() => {
    // `replace`, para o botão de voltar atrás do browser não trazer a pessoa de novo a este ecrã.
    const redirectTimer = window.setTimeout(
      () => router.replace(`/${networkSlug}` as Route),
      REDIRECT_DELAY_SECONDS * 1000,
    );
    return () => window.clearTimeout(redirectTimer);
  }, [networkSlug, router]);

  return (
    <section className="view active">
      <section className="results visible">
        <div className="section-heading">
          <p className="eyebrow">Viagem</p>
          <h2>Em manutenção</h2>
        </div>
        <p>
          O planeador de viagens está temporariamente indisponível. Voltas ao início
          dentro de {REDIRECT_DELAY_SECONDS} segundos.
        </p>
      </section>
    </section>
  );
}
