/**
 * Delete and Remove are red in every variant of SubmitButton (section 6.8 of
 * docs/v2/admin-redesign.md); before the redesign only the quiet variant turned red.
 */
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SubmitButton, submitVariant } from "@/components/forms";
import { buttonClass, destructiveVariant, type ButtonVariant } from "@/components/ui";

const VARIANTS: ButtonVariant[] = ["primary", "secondary", "ghost", "quiet", "danger", "gold", "onDark", "quietDanger", "secondaryDanger"];

/** The class attribute of the one button in the markup. */
const classOf = (node: ReactNode) => {
  const html = renderToStaticMarkup(<form>{node}</form>);
  return /<button[^>]*class="([^"]*)"/.exec(html)?.[1] ?? "";
};
const classes = (c: string) => new Set(c.split(/\s+/));
/** Red: a solid danger button, or danger text. */
const isRed = (c: string) => classes(c).has("bg-danger") || classes(c).has("text-danger");

describe("SubmitButton", () => {
  it.each(VARIANTS)("is red for Delete in the %s variant", (variant) => {
    const c = classOf(<SubmitButton variant={variant}>Delete batch</SubmitButton>);
    expect(isRed(c), c).toBe(true);
    expect(c).toBe(buttonClass(destructiveVariant(variant)));
  });

  it.each(VARIANTS)("is red for Remove in the %s variant, at both sizes", (variant) => {
    expect(isRed(classOf(<SubmitButton variant={variant}>Remove student</SubmitButton>))).toBe(true);
    expect(isRed(classOf(<SubmitButton variant={variant} size="sm">Remove</SubmitButton>))).toBe(true);
  });

  it("keeps the variant's own shape: solid stays solid, outlined stays outlined, quiet stays quiet", () => {
    expect(submitVariant("primary", "Delete course")).toBe("danger");
    expect(submitVariant("gold", "Delete course")).toBe("danger");
    expect(submitVariant("onDark", "Delete course")).toBe("danger");
    expect(submitVariant("danger", "Delete course")).toBe("danger");
    expect(submitVariant("secondary", "Delete course")).toBe("secondaryDanger");
    expect(submitVariant("quiet", "Remove")).toBe("quietDanger");
    expect(submitVariant("ghost", "Remove")).toBe("quietDanger");
    // Revoke and Discard destroy something too.
    expect(submitVariant("secondary", "Revoke certificate")).toBe("secondaryDanger");
    expect(submitVariant("primary", "Discard draft")).toBe("danger");
  });

  it.each(VARIANTS.filter((v) => v !== "danger" && v !== "quietDanger" && v !== "secondaryDanger"))("leaves other labels in the %s variant alone", (variant) => {
    const c = classOf(<SubmitButton variant={variant}>Save changes</SubmitButton>);
    expect(c).toBe(buttonClass(variant));
    expect(isRed(c)).toBe(false);
  });

  it("only reads the first word: a red word later in the label isn't enough", () => {
    expect(submitVariant("primary", "Undo delete")).toBe("primary");
    expect(submitVariant("primary", "Save and remove later")).toBe("primary");
    expect(submitVariant("primary", " delete everything ")).toBe("danger");
  });

  it("shows the label with its icon and submits the form", () => {
    const html = renderToStaticMarkup(<SubmitButton variant="secondary">Delete batch</SubmitButton>);
    expect(html).toMatch(/^<button type="submit"/);
    expect(html).toContain("<svg");
    expect(html).toContain("Delete batch");
    // Not disabled while nothing is pending (the class names mention disabled: states only).
    expect(html).not.toMatch(/\sdisabled(=|\s|>)/);
  });
});
