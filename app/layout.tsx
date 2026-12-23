import type { Metadata } from "next";
import type { ReactNode } from "react";
import { SiteFrame } from "./_site/site-frame";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Trading Exile", template: "%s · Trading Exile" },
  description:
    "Which Path of Exile items rose or fell fastest from a league's Day 0, lined up across leagues.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <SiteFrame>{children}</SiteFrame>
      </body>
    </html>
  );
}
