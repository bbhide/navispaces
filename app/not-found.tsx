import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page">
      <h1>That page does not exist</h1>
      <p style={{ marginTop: "1rem" }}>The project may have been removed, or the address may be mistyped.</p>
      <Link className="btn" href="/">Go to the map</Link>
    </main>
  );
}
