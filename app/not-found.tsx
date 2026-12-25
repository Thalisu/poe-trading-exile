import type { Metadata } from "next";
import { Suspense } from "react";
import { NotFoundReason } from "./_site/not-found-reason";
import "./_ranking/ranking-screen.css";
import "./page.css";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound(): React.ReactNode {
  return (
    <div className="shell">
      <main className="screen">
        <div className="empty">
          <Suspense>
            <NotFoundReason />
          </Suspense>
        </div>
      </main>
    </div>
  );
}
