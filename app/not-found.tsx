import { Suspense } from "react";
import { NotFoundReason } from "./_site/not-found-reason";

export default function NotFound(): React.ReactNode {
  return (
    <main>
      <Suspense>
        <NotFoundReason />
      </Suspense>
    </main>
  );
}
