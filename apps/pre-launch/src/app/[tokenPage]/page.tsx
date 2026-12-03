import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { TokenAction } from "@/components/token-action";
import { metadata as notFoundMetadata } from "../not-found";

type TokenPageProps = {
  params: Promise<{ tokenPage: string }>;
};

const headings = {
  verify: "Confirm your email",
  unsubscribe: "Unsubscribe from Meduzellar",
  "verify-deletion": "Confirm your deletion request",
} as const;

function isTokenPage(value: string): value is keyof typeof headings {
  return Object.hasOwn(headings, value);
}

export async function generateMetadata({ params }: TokenPageProps): Promise<Metadata> {
  const { tokenPage } = await params;
  return isTokenPage(tokenPage) ? {} : notFoundMetadata;
}

export default async function TokenPage({ params }: TokenPageProps) {
  const { tokenPage } = await params;
  if (!isTokenPage(tokenPage)) notFound();

  return (
    <main className="simple">
      <h1>{headings[tokenPage]}</h1>
      <p>Use the code included in your email to confirm this request.</p>
      <TokenAction action={tokenPage} />
      <Link href="/privacy">Waitlist privacy and support</Link>
    </main>
  );
}
