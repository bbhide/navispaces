import type { Metadata } from "next";
import { Desk } from "@/components/Desk";

export const metadata: Metadata = { title: "Sales desk", robots: { index: false, follow: false } };

export default function DeskPage() {
  return <Desk />;
}
