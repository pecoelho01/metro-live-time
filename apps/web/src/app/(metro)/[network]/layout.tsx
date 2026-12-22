import { notFound } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { MainNavigation } from "@/app/(metro)/[network]/ui/MainNavigation";
import { NetworkSwitchLink } from "@/app/(metro)/[network]/ui/NetworkSwitchLink";
import { NetworkStatusProvider } from "@/app/(metro)/[network]/ui/NetworkStatusProvider";
import { SettingsLink } from "@/app/(metro)/[network]/ui/SettingsLink";
import { WebPushProvider } from "@/app/(metro)/[network]/ui/WebPushProvider";
import { getNetworkBySlug, getNetworks } from "@/app/lib/metro/config";

export const dynamicParams = false;

export function generateStaticParams() {
  return getNetworks().map((network) => ({ network: network.slug }));
}

export default async function MetroLayout({ children, params }: {
  children: ReactNode;
  params: Promise<{ network: string }>;
}) {
  const { network: networkSlug } = await params;
  const network = getNetworkBySlug(networkSlug);
  if (!network) notFound();

  return (
    <NetworkStatusProvider network={network}>
      <WebPushProvider network={network}>
        <main id="appShell" className="shell" data-network={network.slug}>
          <header className="mobile-app-header">
            <Link
              className="mobile-app-header__brand"
              href={`/${network.slug}`}
              aria-label={`MetroLiveTime — ${network.shortLabel}`}
              title={`MetroLiveTime — ${network.shortLabel}`}
            >
              <Image
                className="mobile-app-header__logo"
                src="/assets/favicon.svg"
                alt=""
                width={38}
                height={38}
                priority
              />
            </Link>
            <div>
              <NetworkSwitchLink network={network} />
              <span className="mobile-app-header__live">
                <span aria-hidden="true" />
                Ao vivo
              </span>
              <SettingsLink network={network} />
            </div>
          </header>
          <MainNavigation network={network} />
          {children}
        </main>
      </WebPushProvider>
    </NetworkStatusProvider>
  );
}
