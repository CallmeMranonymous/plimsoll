import { notFound } from "next/navigation";
import { SNAPSHOT, getLedger, getPools, marketBySlug } from "@/lib/data";
import { Terminal } from "./Terminal";

export async function View({ slug }: { slug: string }) {
  const market = marketBySlug(slug);
  if (!market) notFound();
  const [ledger, pools] = await Promise.all([getLedger(), getPools(market.mint)]);
  return (
    <Terminal ledger={ledger.rows} current={slug} market={market} pools={pools}
      snapshot={{ slot: SNAPSHOT.slot, capturedAt: SNAPSHOT.capturedAt }} />
  );
}

export function Loading() {
  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
      <header className="border-b border-ink py-3 text-[13px] font-semibold tracking-[0.2em]">PLIMSOLL</header>
      <p className="py-10 text-ink-2">Surveying pools on CoinGecko… <span className="num">—</span></p>
    </div>
  );
}
