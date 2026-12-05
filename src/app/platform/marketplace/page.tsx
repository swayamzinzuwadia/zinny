import { redirect } from "next/navigation";

/** Marketplace on the Zinny team panel opens on Sellers until its overview exists. */
export default function PlatformMarketplace() {
  redirect("/platform/marketplace/sellers");
}
