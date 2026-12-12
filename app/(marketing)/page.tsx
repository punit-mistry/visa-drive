import type { Metadata } from "next";

import { LaunchVideo } from "@/components/marketing/launch-video";
import { DestinationEditorial } from "@/components/marketing/destination-editorial";
import { Hero } from "@/components/marketing/hero";
import {
  HomeCta,
  HomeFaq,
  HomeWhy,
} from "@/components/marketing/home-sections";
import { SITE } from "@/lib/constants/site";

export const metadata: Metadata = {
  title: `${SITE.name} — ${SITE.tagline}`,
  description: SITE.heroSubline,
  alternates: { canonical: "/" },
};

/**
 * Homepage: quiet sections on white and warm white, so the whole page
 * reads at a glance. The footer is the only dark band.
 *
 *   hero · launch film · destinations · why VisaDrive · questions · closing
 */
export default function HomePage() {
  return (
    <>
      <Hero />
      <LaunchVideo />
      <DestinationEditorial />
      <HomeWhy />
      <HomeFaq />
      <HomeCta />
    </>
  );
}
