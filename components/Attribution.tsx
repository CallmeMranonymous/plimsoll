export const COINGECKO_API_URL = "https://www.coingecko.com/en/api";

/** Required attribution wherever CoinGecko data is shown. The label text is fixed. */
export function CoinGeckoAttribution({ className = "" }: { className?: string }) {
  return (
    <a href={COINGECKO_API_URL} target="_blank" rel="noreferrer" className={`underline underline-offset-2 ${className}`}>
      Data by Coingecko API
    </a>
  );
}
