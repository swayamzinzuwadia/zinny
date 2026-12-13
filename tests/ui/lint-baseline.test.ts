import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

/*
 * The design lint rules (zinny/* in eslint.config.mjs, section 6.13 of the admin redesign) are
 * warnings until part 16. Their counts are recorded in lint-baseline.json and may only go down:
 * a change that adds a text-[13px], a rounded-[22px], a raw hex colour, a buttonClass() outside
 * the kit, a native date input or a toLocaleDateString fails here. When you remove some, lower
 * the number in lint-baseline.json in the same commit, so they can't come back.
 */

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BASELINE: Record<string, number> = JSON.parse(readFileSync(new URL("./lint-baseline.json", import.meta.url), "utf8"));

async function designWarnings() {
  const eslint = new ESLint({ cwd: ROOT, ruleFilter: ({ ruleId }) => ruleId.startsWith("zinny/") });
  const results = await eslint.lintFiles(["src"]);
  const counts: Record<string, number> = {};
  const files: Record<string, Record<string, number>> = {};
  for (const r of results) {
    for (const m of r.messages) {
      if (!m.ruleId?.startsWith("zinny/")) continue;
      counts[m.ruleId] = (counts[m.ruleId] ?? 0) + 1;
      const file = r.filePath.slice(ROOT.length);
      (files[m.ruleId] ??= {})[file] = (files[m.ruleId][file] ?? 0) + 1;
    }
  }
  return { counts, files, rules: Object.keys((await eslint.calculateConfigForFile(`${ROOT}src/app/page.tsx`)).rules ?? {}).filter((r) => r.startsWith("zinny/")) };
}

describe("design lint baselines", () => {
  it("no design rule has more warnings than its baseline", async () => {
    const { counts, files, rules } = await designWarnings();
    // Every design rule has a baseline, and every baseline a rule.
    expect(Object.keys(BASELINE).sort()).toEqual(rules.sort());
    for (const rule of Object.keys(BASELINE)) {
      const top = Object.entries(files[rule] ?? {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([f, n]) => `  ${n} ${f}`)
        .join("\n");
      expect(counts[rule] ?? 0, `${rule} went up from ${BASELINE[rule]} to ${counts[rule]}. Most are in:\n${top}`).toBeLessThanOrEqual(BASELINE[rule]);
    }
  }, 240_000);

  it("count every text-[…], an institute website's own colours too, so none is added unseen", async () => {
    const eslint = new ESLint({ cwd: ROOT, ruleFilter: ({ ruleId }) => ruleId === "zinny/no-arbitrary-text" });
    const code = 'export const a = "text-[13px] text-[var(--site-primary)] hover:text-[var(--site-deep)] text-body text-muted";\n';
    const [result] = await eslint.lintText(code, { filePath: `${ROOT}src/app/[uni]/admin/example.tsx` });
    expect(result.messages.map((m) => m.message.split(":")[0])).toEqual(["text-[13px]", "text-[var(--site-primary)]", "text-[var(--site-deep)]"]);
  }, 60_000);
});
