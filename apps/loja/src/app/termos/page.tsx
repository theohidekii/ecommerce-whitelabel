import { legalPages } from "@skale/core";
import type { Metadata } from "next";
import { LegalPage } from "@/components/legal-page";

export const metadata: Metadata = { title: legalPages.terms.title };

export default function Page() {
  return <LegalPage kind="terms" />;
}
