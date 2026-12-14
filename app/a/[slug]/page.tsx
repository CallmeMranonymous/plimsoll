import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Loading, View } from "@/components/View";
import { SNAPSHOT, marketBySlug, slugOf } from "@/lib/data";

export function generateStaticParams() {
  return SNAPSHOT.markets.map((m) => ({ slug: slugOf(m) }));
}

export async function generateMetadata({ params }: PageProps<"/a/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const m = marketBySlug(slug);
  return { title: m ? `${m.symbol} · ${m.market} — Plimsoll` : "Not found — Plimsoll" };
}

export default async function Page({ params }: PageProps<"/a/[slug]">) {
  // Resolve the slug before streaming starts, so an unknown asset gets a real 404 status.
  const { slug } = await params;
  if (!marketBySlug(slug)) notFound();
  return (
    <Suspense fallback={<Loading />}>
      <View slug={slug} />
    </Suspense>
  );
}
