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
