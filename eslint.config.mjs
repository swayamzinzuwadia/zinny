import { dirname } from "path";
import { fileURLToPath } from "url";
import { FlatCompat } from "@eslint/eslintrc";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const compat = new FlatCompat({
  baseDirectory: __dirname,
});

/*
 * Zinny's design rules (section 6.13 of docs/v2/admin-redesign.md): pages use only the tokens
 * in src/app/globals.css, the formatters in src/components/format.ts and the kit's own
 * controls. Warnings for now, with a count per rule in tests/ui/lint-baseline.json that may
 * only go down (tests/ui/lint-baseline.test.ts checks it); errors in part 16.
 */

/** Reports each match inside a string or template literal, at the place it stands. */
function literalRule(description, pattern, message) {
  return {
    meta: { type: "suggestion", docs: { description }, schema: [], messages: { found: message } },
    create(context) {
      const source = context.sourceCode;
      const check = (node) => {
        const text = source.getText(node);
        for (const m of text.matchAll(pattern)) {
          context.report({
            node,
            loc: { start: source.getLocFromIndex(node.range[0] + m.index), end: source.getLocFromIndex(node.range[0] + m.index + m[0].length) },
            messageId: "found",
            data: { match: m[0] },
          });
        }
      };
      return {
        Literal(node) {
          if (typeof node.value === "string") check(node);
        },
        TemplateElement: check,
      };
    },
  };
}

const zinny = {
  rules: {
    // A size or colour from the tokens (text-caption … text-display, text-muted), never
    // text-[13px] or any other text-[…]. Every one counts, an institute website's
    // text-[var(--site-…)] too, so the baseline holds them all and none can be added unseen.
    "no-arbitrary-text": literalRule(
      "Text sizes and colours come from the tokens, not text-[…]",
      /(?<![\w-])text-\[[^\]\s"'`]*\]?/g,
      "{{match}}: use a token (text-caption, text-meta, text-body, text-lead, text-heading, text-title, text-display, or a colour) instead of an arbitrary value.",
    ),
    "no-arbitrary-radius": literalRule(
      "Radii come from the four tokens, not rounded-[…]",
      /(?<![\w-])rounded(?:-[a-z]{1,2})?-\[[^\]\s"'`]*\]?/g,
      "{{match}}: use rounded-chip, rounded-control, rounded-card or rounded-board.",
    ),
    "no-raw-hex": literalRule(
      "Colours come from the tokens, not raw hex",
      /(?<![&\w#])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])/g,
      "{{match}}: use a colour token from src/app/globals.css (brand, ink, muted, line-strong, danger, cat-1 to cat-6…).",
    ),
    "no-button-class": {
      meta: {
        type: "suggestion",
        docs: { description: "Buttons are the kit's ButtonLink, ActionLink or SubmitButton" },
        schema: [],
        messages: { found: "buttonClass() outside the kit: use ButtonLink, ActionLink or SubmitButton." },
      },
      create(context) {
        return {
          CallExpression(node) {
            const c = node.callee;
            if ((c.type === "Identifier" && c.name === "buttonClass") || (c.type === "MemberExpression" && !c.computed && c.property.name === "buttonClass")) {
              context.report({ node, messageId: "found" });
            }
          },
        };
      },
    },
    "no-native-date": {
      meta: {
        type: "suggestion",
        docs: { description: "Dates are picked with the kit's DateField" },
        schema: [],
        messages: { found: 'type="date": use DateField from @/components/ui, which reads "7 Dec 2026".' },
      },
      create(context) {
        return {
          JSXAttribute(node) {
            if (node.name.name !== "type" || !node.value) return;
            const v = node.value.type === "JSXExpressionContainer" ? node.value.expression : node.value;
            if (v.type === "Literal" && v.value === "date") context.report({ node, messageId: "found" });
          },
        };
      },
    },
    "no-to-locale-date-string": {
      meta: {
        type: "suggestion",
        docs: { description: "Dates are written by formatDate() in src/components/format.ts" },
        schema: [],
        messages: { found: "toLocaleDateString: use formatDate() from @/components/format." },
      },
      create(context) {
        return {
          MemberExpression(node) {
            if (!node.computed && node.property.name === "toLocaleDateString") context.report({ node: node.property, messageId: "found" });
          },
        };
      },
    },
  },
};

const eslintConfig = [
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    ignores: [
      "node_modules/**",
      ".next/**",
      "out/**",
      "build/**",
      "next-env.d.ts",
      "src/generated/**",
      ".claude/**",
      "graphify-out/**",
    ],
  },
  { plugins: { zinny } },
  {
    files: ["src/app/**/*.{ts,tsx}", "src/modules/**/components/**/*.{ts,tsx}"],
    rules: {
      "zinny/no-arbitrary-text": "warn",
      "zinny/no-arbitrary-radius": "warn",
      "zinny/no-raw-hex": "warn",
    },
  },
  {
    // Everywhere outside the kit (src/components), which defines these.
    files: ["src/app/**/*.{ts,tsx}", "src/modules/**/*.{ts,tsx}"],
    rules: {
      "zinny/no-button-class": "warn",
      "zinny/no-native-date": "warn",
      "zinny/no-to-locale-date-string": "warn",
    },
  },
  {
    // The kit's own showcase page (development only) shows buttonClass itself.
    files: ["src/app/dev/**/*.{ts,tsx}"],
    rules: { "zinny/no-button-class": "off" },
  },
];

export default eslintConfig;
