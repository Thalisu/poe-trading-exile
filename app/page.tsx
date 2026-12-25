import { redirect } from "next/navigation";
import { realmPagePath } from "@/lib/site/realm-pages";

export default function Page(): never {
  redirect(realmPagePath({ realm: "poe1", page: "exchange" }));
}
