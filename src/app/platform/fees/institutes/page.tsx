import { redirect } from "next/navigation";

/** The fees page's "Open its fee rules" form lands here with the chosen institute. */
export default async function ChooseInstitute({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  redirect(id && /^[0-9a-f-]{36}$/i.test(id) ? `/platform/fees/institutes/${id}` : "/platform/fees");
}
