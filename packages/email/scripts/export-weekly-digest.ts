import { render } from "@react-email/render";
import { digestImport } from "../emails/weekly-analytics-digest";

const html = await render(digestImport());
const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/)?.[1];
if (!body) throw new Error("Missing weekly digest body");

console.log(`<mjml>
  <mj-head><mj-title>Weekly analytics</mj-title><mj-style>table, td { border-collapse: separate; } img[height="40"] { height: 40px; }</mj-style></mj-head>
  <mj-body width="560px" background-color="#ffffff">
    <mj-raw>
${body.replace(/<!--[^>]*-->/g, "").replaceAll("<tr", "\n<tr")}
    </mj-raw>
  </mj-body>
</mjml>`);
