import { MobileHome } from "@/components/mobile/home";
import { resolveRef } from "@/server/corpus";
import { citeBn, refHref } from "@/lib/citation";

// Built once into the app; the daily passage is chosen on the phone each day.
export default function HomePage() {
  const EPIGRAPH = "q:73:19";
  const ep = resolveRef(EPIGRAPH);
  const epigraph =
    ep?.kind === "quran" ? { ar: ep.ayahs[0].ar, bn: ep.ayahs[0].bn_zakaria, citation: citeBn(EPIGRAPH), href: refHref(EPIGRAPH) } : null;
  return (
    <>
      {/* On the phone every extension-less path is answered with this page. If the WebView ever
          reloads a deeper route, restart at "/" and let the app shell navigate back client-side. */}
      <script
        dangerouslySetInnerHTML={{
          __html: `if(location.pathname!=="/"){try{sessionStorage.setItem("tz:resume",location.pathname+location.search+location.hash)}catch(e){}location.replace("/")}`,
        }}
      />
      <MobileHome epigraph={epigraph} />
    </>
  );
}
