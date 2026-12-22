import { ImageResponse } from "next/og";
import { SITE } from "@/lib/site";

export const SHARE_SIZE = { width: 1200, height: 630 };

/** The picture shown when a page is shared. Only one font weight is available here, so size and colour do the work. */
export function shareImage({ title, line, strong, foot }: { title: string; line: string; strong?: string; foot?: string }) {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 72, background: "#10261f", color: "#fff" }}>
        <div style={{ display: "flex", alignItems: "center", fontSize: 34 }}>
          <div style={{ display: "flex", width: 36, height: 36, borderRadius: 18, background: "#f4c430", marginRight: 16 }} />
          {SITE.name}
        </div>
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontSize: title.length > 34 ? 64 : 84, lineHeight: 1.1 }}>{title.length > 80 ? `${title.slice(0, 77).trim()}...` : title}</div>
          <div style={{ display: "flex", fontSize: 38, color: "#d6e2dc", marginTop: 18 }}>{line}</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 36, minHeight: 72 }}>
          {strong && <div style={{ display: "flex", background: "#f4c430", color: "#10261f", padding: "12px 24px", borderRadius: 8, fontSize: 44 }}>{strong}</div>}
          {foot && <div style={{ display: "flex" }}>{foot}</div>}
        </div>
      </div>
    ),
    SHARE_SIZE,
  );
}
