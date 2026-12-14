import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Source_Serif_4 } from "next/font/google";
import "./globals.css";

// Headline serif. Exposed as --font-source-serif; globals.css maps the Tailwind token --font-serif to it.
const sourceSerif = Source_Serif_4({ variable: "--font-source-serif", subsets: ["latin"], weight: ["500", "600"], display: "swap" });
const plexSans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600"] });
const plexMono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Plimsoll — manipulation load lines for Solana lending",
  description:
    "Plimsoll estimates whether current Solana collateral market parameters make a Mango-style price-manipulation attack economically profitable.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sourceSerif.variable} ${plexSans.variable} ${plexMono.variable} antialiased`}>
      <body className="min-h-screen bg-paper text-ink">{children}</body>
    </html>
  );
}
