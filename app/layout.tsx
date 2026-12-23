import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Navbar } from "./_site/navbar";
import "./globals.css";

export const metadata: Metadata = {
  title: "Trading Exile",
  description:
    "Which Path of Exile items rose or fell fastest from a league's Day 0, lined up across leagues.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Navbar />
        {children}
      </body>
    </html>
  );
}
