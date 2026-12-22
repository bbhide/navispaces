import { Footer } from "@/components/Footer";
import { Search } from "@/components/Search";
import { allCards } from "@/lib/catalog";
import { NO_FILTER } from "@/lib/filters";

export default function Home() {
  return (
    <>
      <main>
        <Search cards={allCards()} initial={NO_FILTER} heading="New flats in Panvel, Kharghar and Ulwe" />
      </main>
      <Footer />
    </>
  );
}
