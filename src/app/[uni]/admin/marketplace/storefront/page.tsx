import { ActionForm, SubmitButton } from "@/components/forms";
import { formatDate } from "@/components/format";
import { KeyValue } from "@/components/key-value";
import { Section } from "@/components/section";
import { ActionLink, ButtonLink, Card, Field, Input, PageHeader } from "@/components/ui";
import { reach } from "@/server/core";
import { spaceContext } from "@/server/context";
import { hrefs } from "@/server/site/context";
import { removeStorefrontLogoAction, storefrontLogoAction, storefrontWebsiteAction } from "@/modules/marketplace/actions";
import { LockedAreaPage, MarketplaceAreaNav } from "@/modules/marketplace/components/area";
import { StorefrontSheet } from "@/modules/marketplace/components/listing-sheets";
import { MarketplaceNoAccess } from "@/modules/marketplace/components/no-access";
import { nullIfForbidden, sellerGate } from "@/modules/marketplace/gate";
import { getStorefront } from "@/modules/marketplace/storefront";
import { marketplaceLinks } from "@/modules/marketplace/public-links";

export const metadata = { title: "Storefront" };

const SUBTITLE = "How your institute appears on the marketplace. Your website's profile shows wherever you leave this empty.";

/**
 * Marketplace › Storefront (admin redesign 4.8): the storefront's name, about and logo with a
 * preview, and "Show my recordings on my website" (on by default). Changing it needs
 * marketplace.manage across the institute; others read it.
 */
export default async function Storefront({ params }: { params: Promise<{ uni: string }> }) {
  const { uni } = await params;
  const { actor, university } = await spaceContext(uni);
  const gate = await sellerGate(actor).catch(nullIfForbidden);
  if (!gate) return <MarketplaceNoAccess title="Storefront" />;
  if (gate.locked) return <LockedAreaPage uni={uni} active="storefront" title="Storefront" subtitle={SUBTITLE} gate={gate} />;
  const here = await hrefs(uni);
  const market = await marketplaceLinks();
  const s = await getStorefront(actor);
  const edits = reach(actor, "marketplace.manage", university.id).all;
  const page = here.app("/admin/marketplace/storefront");

  return (
    <>
      <MarketplaceAreaNav uni={uni} active="storefront" />
      <PageHeader
        title="Storefront"
        subtitle={SUBTITLE}
        width="narrow"
        actions={
          <>
            {!gate.paused && (
              <ActionLink href={market(`/marketplace/institutes/${university.slug}`)} icon="open" size="md">
                Open storefront
              </ActionLink>
            )}
            {edits && (
              <ButtonLink href={`${page}?sheet=storefront`} icon="edit" variant="secondary">
                Edit storefront
              </ButtonLink>
            )}
          </>
        }
      />
      <div className="max-w-narrow space-y-8">
        <Section title="Preview" description="What buyers see at the top of your page on the marketplace.">
          <Card>
            <div className="flex items-start gap-4">
              {s.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.logoUrl} alt="" className="size-14 shrink-0 rounded-control border border-line bg-surface object-contain" />
              ) : (
                <span aria-hidden className="flex size-14 shrink-0 items-center justify-center rounded-control bg-brand-soft text-heading font-semibold text-brand-strong">
                  {s.name.slice(0, 1).toUpperCase()}
                </span>
              )}
              <div className="min-w-0">
                <p className="truncate text-lead font-medium text-ink">{s.name}</p>
                <p className="text-meta text-muted">zinny.app/marketplace/institutes/{university.slug}</p>
                <p className="mt-2 max-w-[72ch] text-body whitespace-pre-line text-ink">{s.about || "No words about your institute yet: your website's profile shows instead."}</p>
              </div>
            </div>
          </Card>
        </Section>

        <Section title="Details">
          <Card>
            <KeyValue
              layout="inline"
              items={[
                { label: "Storefront name", value: s.name },
                { label: "About", value: s.about ? `${[...s.about].length} characters` : "" },
                { label: "Logo", value: s.logoKey ? "Your own logo" : "Your website's logo" },
                { label: "Last changed", value: s.updatedAt ? formatDate(s.updatedAt, { timeZone: university.timezone }) : s.saved ? "" : "Made from your application" },
              ]}
            />
            {edits && (
              <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-line pt-5">
                <ActionForm action={storefrontLogoAction} className="flex flex-wrap items-end gap-3">
                  <input type="hidden" name="uni" value={uni} />
                  <Field label="Logo" hint="A square PNG or JPEG, up to 512 KB.">
                    <Input type="file" name="logo" accept="image/png,image/jpeg" required />
                  </Field>
                  <SubmitButton variant="secondary" icon="upload" pendingText="Uploading…">
                    Upload logo
                  </SubmitButton>
                </ActionForm>
                {s.logoKey && (
                  <ActionForm action={removeStorefrontLogoAction} resetOnSuccess={false}>
                    <input type="hidden" name="uni" value={uni} />
                    <SubmitButton variant="quiet" icon="delete" pendingText="Removing…">
                      Remove logo
                    </SubmitButton>
                  </ActionForm>
                )}
              </div>
            )}
          </Card>
        </Section>

        <Section title="Your website">
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 max-w-[60ch]">
                <p className="text-body font-medium text-ink">Show my recordings on my website</p>
                <p className="text-meta text-muted">
                  {s.showRecordingsOnWebsite
                    ? "On: your website's home page shows your recorded courses from the marketplace, and visitors buy them here."
                    : "Off: your website doesn't show your recordings. They stay on sale on the marketplace."}
                </p>
              </div>
              {edits ? (
                <ActionForm action={storefrontWebsiteAction} resetOnSuccess={false}>
                  <input type="hidden" name="uni" value={uni} />
                  <input type="hidden" name="show" value={s.showRecordingsOnWebsite ? "off" : "on"} />
                  <SubmitButton variant="secondary" icon={s.showRecordingsOnWebsite ? "hide" : "view"} pendingText="Saving…">
                    {s.showRecordingsOnWebsite ? "Stop showing them" : "Show them again"}
                  </SubmitButton>
                </ActionForm>
              ) : (
                <span className="text-body text-muted">{s.showRecordingsOnWebsite ? "On" : "Off"}</span>
              )}
            </div>
          </Card>
        </Section>
      </div>
      {edits && <StorefrontSheet uni={uni} name={s.name} about={s.about} />}
    </>
  );
}
