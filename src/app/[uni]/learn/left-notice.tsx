import { Logo, buttonClass, ButtonLabel } from "@/components/ui";

/**
 * What a student sees once the institute has marked them as left: a plain notice in place of
 * the portal, not an error page. Their records are kept; the institute can bring them back.
 */
export function LeftNotice({ institute, name, logout }: { institute: string; name: string; logout: () => Promise<void> }) {
  const first = name.trim().split(/\s+/)[0] || name;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <Logo height={28} />
      <h1 className="mt-8 text-[26px] font-semibold leading-tight">You are no longer a student at {institute}</h1>
      <p className="mt-4 text-[15.5px] leading-relaxed text-muted">
        {first}, {institute} has marked you as having left, so its classes, tests and courses are closed to you here. Nothing has been deleted: your attendance, marks, certificates and invoices are kept by the institute.
      </p>
      <p className="mt-3 text-[15.5px] leading-relaxed text-muted">If this is a mistake, speak to {institute}. They can bring you back, and everything will be as you left it.</p>
      <form action={logout} className="mt-8">
        <button type="submit" className={buttonClass("secondary")}>
          <ButtonLabel icon="back">Sign out</ButtonLabel>
        </button>
      </form>
    </main>
  );
}
