import { Suspense } from "react";
import type { Metadata } from "next";
import { Loading, View } from "@/components/View";
import { SNAPSHOT, marketBySlug, slugOf } from "@/lib/data";

export function generateStaticParams() {
  return SNAPSHOT.markets.map((m) => ({ slug: slugOf(m) }));
}

export async function generateMetadata({ params }: PageProps<"/a/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const m = marketBySlug(slug);
  return { title: m ? `${m.symbol} · ${m.market} — Plimsoll` : "Plimsoll" };
}

async function Asset({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return <View slug={slug} />;
}

export default function Page({ params }: PageProps<"/a/[slug]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Asset params={params} />
    </Suspense>
  );
}
