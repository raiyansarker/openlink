import { expect, test } from "bun:test";
import { weeklyDigestLmx as lmx } from "./weekly-analytics-digest.lmx";
import WeeklyAnalyticsDigestEmail, { digestVariables } from "../emails/weekly-analytics-digest";

test("the weekly digest supplies every variable used by the Loops editor", () => {
  const variables = digestVariables(WeeklyAnalyticsDigestEmail.PreviewProps);
  for (const [placeholder, name, field] of lmx.matchAll(/\{data\.(\w+)(?:\[\]\.(\w+))?\}/g)) {
    expect(variables, placeholder).toHaveProperty(name);
    if (field) {
      expect(name).toBe("topLinks");
      for (const link of variables.topLinks) expect(link, placeholder).toHaveProperty(field);
    }
  }
});

test("the digest groups all three links in its footer", () => {
  const footer = lmx.slice(lmx.lastIndexOf("<Paragraph"));
  expect(footer.match(/<Link href="([^"]+)"/g)).toEqual([
    '<Link href="{data.baseUrl}"',
    '<Link href="{data.baseUrl}/settings"',
    '<Link href="{data.settingsUrl}"',
  ]);
  expect(lmx.match(/Manage digest settings/g)).toHaveLength(1);
});
