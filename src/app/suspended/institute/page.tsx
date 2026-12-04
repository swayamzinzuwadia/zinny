import { Logo } from "@/components/ui";

export const metadata = { title: "Space paused" };

/**
 * /suspended on an institute's own address (the proxy rewrites it here: src/server/site/paths.ts).
 * There is no other institute to sign in to, and nothing of Zinny's to name. Like Zinny's own
 * /suspended it reads nothing of the request, so it is prerendered.
 */
export default function SuspendedHere() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
      <Logo height={30} />
      <h1 className="mt-8 text-[26px] font-semibold tracking-tight">This space is paused</h1>
      <p className="mt-3 text-muted">
        Your institute&apos;s space is suspended, so nobody can sign in to it for now. Your work is kept. Ask your institute&apos;s administrator when it will be back.
      </p>
    </main>
  );
}
