import { SubmitButton } from "@/components/forms";

/**
 * What an institute's own address shows someone who is signed in but holds no role there. It
 * names only this institute, and offers a way out (signing out) rather than a redirect that
 * could lead back here. A plain page: nothing on it belongs to anyone but the institute.
 */
export function NoAccessHere({ institute, email, signOut }: { institute: string; email: string; signOut: () => Promise<void> }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-6 py-12">
      <p className="text-[15px] font-medium text-muted">{institute}</p>
      <h1 className="mt-2 text-[26px] font-semibold tracking-tight">This account has no access here</h1>
      <div className="mt-6 rounded-2xl border border-line bg-surface px-4 py-3 text-[14px]">
        <div className="text-muted">You&apos;re signed in as</div>
        <div className="font-medium break-all">{email}</div>
      </div>
      <p className="mt-5 text-[15px] leading-relaxed text-muted">
        This account has no place in {institute}. If the institute gave you a different account, sign out and sign in with that one. Otherwise, ask the institute to add you.
      </p>
      <form action={signOut} className="mt-6">
        <SubmitButton variant="secondary" pendingText="Signing out…">
          Sign out
        </SubmitButton>
      </form>
    </main>
  );
}
