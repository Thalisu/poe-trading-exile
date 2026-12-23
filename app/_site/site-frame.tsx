"use client";

import { useTransition, type ReactNode } from "react";
import { Navbar } from "./navbar";
import "./site-frame.css";

/** The navbar and the page under it; the page reads as busy from the press on the Realm switch until the other Realm's page arrives. */
export function SiteFrame({ children }: { children: ReactNode }) {
  const [switching, startSwitch] = useTransition();
  return (
    <>
      <Navbar startSwitch={startSwitch} />
      <div className="site-page" aria-busy={switching}>
        {children}
      </div>
    </>
  );
}
