"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef } from "react";
import { isStaffPath } from "./SiteLink";

/**
 * Google tag (Google Analytics) and Microsoft Clarity.
 * Left out on staff pages: they show buyers' phone numbers, and Clarity records the screen.
 * A script cannot be unloaded, so arriving on a staff page with them running loads that page afresh. Links there
 * already do that (SiteLink); this catches the browser's back button and any link that was missed.
 */
export function Analytics({ googleTag, clarity }: { googleTag: string; clarity: string }) {
  const path = usePathname();
  const staff = isStaffPath(path);
  const loaded = useRef(false);
  useLayoutEffect(() => {
    if (!staff) loaded.current = true;
    else if (loaded.current) window.location.reload();
  }, [staff]);
  if (staff) return null;
  return (
    <>
      <Script id="gtag-init">
        {`window.dataLayer=window.dataLayer||[];window.gtag=function(){dataLayer.push(arguments);};gtag('js',new Date());`}
      </Script>
      <Script src={`https://www.googletagmanager.com/gtm.js?id=${googleTag}`} />
      <Script id="clarity-init">
        {`(function(c,l,a,r,i,t,y){c[a]=c[a]||function(){(c[a].q=c[a].q||[]).push(arguments)};t=l.createElement(r);t.async=1;t.src="https://www.clarity.ms/tag/"+i;y=l.getElementsByTagName(r)[0];y.parentNode.insertBefore(t,y);})(window,document,"clarity","script","${clarity}");`}
      </Script>
    </>
  );
}
