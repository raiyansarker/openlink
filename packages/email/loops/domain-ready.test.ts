import { expect, test } from "bun:test";
import { render } from "@react-email/render";
import { createElement } from "react";
import DomainReadyEmail from "../emails/domain-ready";
import { domainReadyLmx } from "./domain-ready.lmx";

test("the domain email has all Loops fields and a working account footer", async () => {
  const props = DomainReadyEmail.PreviewProps;
  for (const [, field] of domainReadyLmx.matchAll(/\{data\.(\w+)\}/g)) {
    expect(props).toHaveProperty(field);
  }
  const html = await render(createElement(DomainReadyEmail, props));
  expect(html).toContain(props.hostname);
  expect(html).toContain(props.workspaceUrl);
  expect(html).toContain(props.baseUrl + "/settings");
  for (const content of [html, domainReadyLmx]) {
    expect(content).toContain("You received this email from OpenLink because");
    expect(content).not.toContain("HTTPS is active");
  }
});
