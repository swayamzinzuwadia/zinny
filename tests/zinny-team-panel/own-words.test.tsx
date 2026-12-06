// @vitest-environment jsdom
/**
 * Support mode's start form (admin redesign part 9): words typed in "In my own words" without
 * clicking that choice first are the reason that is saved, never the quick reason picked before.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act } from "react";
import { OwnWordsField } from "@/modules/zinny-team-panel/components/own-words-field";
import { OWN_REASON, SUPPORT_REASONS, reasonFrom } from "@/modules/zinny-team-panel/lib/support-links";
import { $, cleanup, render, type } from "../components/harness";

afterEach(() => cleanup());

function Form() {
  return (
    <form>
      {SUPPORT_REASONS.map((r, i) => (
        <input key={r} type="radio" name="reason" value={r} defaultChecked={i === 0} />
      ))}
      <input type="radio" id="own" name="reason" value={OWN_REASON} />
      <OwnWordsField radioId="own">
        <input name="ownReason" />
      </OwnWordsField>
    </form>
  );
}

/** The reason the server would save from this form as it stands. */
const saved = () => {
  const data = new FormData($<HTMLFormElement>("form")!);
  return reasonFrom(String(data.get("reason") ?? ""), String(data.get("ownReason") ?? ""));
};

describe("In my own words", () => {
  it("saves words typed without clicking the choice first", () => {
    render(<Form />);
    expect(saved()).toBe(SUPPORT_REASONS[0]);
    type($<HTMLInputElement>('input[name="ownReason"]')!, "Ticket 4512: help with batches");
    expect($<HTMLInputElement>("#own")!.checked).toBe(true);
    expect(saved()).toBe("Ticket 4512: help with batches");
  });

  it("picks the choice as soon as the box is focused", () => {
    render(<Form />);
    act(() => $<HTMLInputElement>('input[name="ownReason"]')!.focus());
    expect($<HTMLInputElement>("#own")!.checked).toBe(true);
  });

  it("keeps a quick reason picked after typing, and own words win only with their choice", () => {
    expect(reasonFrom(SUPPORT_REASONS[2], "Ticket 4512")).toBe(SUPPORT_REASONS[2]);
    expect(reasonFrom(OWN_REASON, "  Ticket 4512  ")).toBe("Ticket 4512");
    expect(reasonFrom("", "Ticket 4512")).toBe("Ticket 4512");
  });
});
