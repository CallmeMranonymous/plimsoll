import { Suspense } from "react";
import { Loading, View } from "@/components/View";

const DEFAULT_SLUG = "bonk-bonk-market";

export default function Home() {
  return (
    <Suspense fallback={<Loading />}>
      <View slug={DEFAULT_SLUG} />
    </Suspense>
  );
}
