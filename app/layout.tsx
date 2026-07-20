import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Autopilot Agent",
  description: "Release assurance workflow agent",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <nav className="bg-gray-900 text-white p-4 flex gap-6">
          <Link href="/" className="hover:text-gray-300 font-semibold transition-colors">
            🛒 Reference Shop
          </Link>
          <Link href="/assurance" className="hover:text-gray-300 font-semibold transition-colors">
            🛡️ Assurance Dashboard
          </Link>
        </nav>
        <main className="flex-1 flex flex-col">
          {children}
        </main>
      </body>
    </html>
  );
}
