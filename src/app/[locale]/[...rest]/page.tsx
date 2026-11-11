import { notFound } from "next/navigation";

// Nieznane ścieżki w obrębie języka trafiają do [locale]/not-found.tsx.
export default function CatchAll() {
  notFound();
}
