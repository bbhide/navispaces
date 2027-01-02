import type { Metadata } from "next";
import { gate } from "../../_ui/gate";
import { NewArea } from "./NewArea";

export const metadata: Metadata = { title: "Add an area" };

export default async function NewAreaPage() {
  const { refused } = await gate("data");
  if (refused) return refused;
  return (
    <>
      <h1>Add an area</h1>
      <p>It starts off the public site and without an outline. The address cannot be changed later.</p>
      <NewArea />
    </>
  );
}
