import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Northline Mutual — claims desk",
  description: "Homeowners first notice of loss for the Agents of Risk hackathon. Synthetic policies only.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <Link className="brand" href="/">
            <span className="brand-mark">NL</span>
            <span>
              <strong>Northline Mutual</strong>
              <small>Claims desk</small>
            </span>
          </Link>
          <nav>
            <Link href="/">Report a loss</Link>
            <Link href="/adjuster">Adjuster desk</Link>
          </nav>
        </header>
        {children}
      </body>
    </html>
  );
}
