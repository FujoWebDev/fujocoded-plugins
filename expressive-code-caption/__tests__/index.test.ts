import { ExpressiveCodeEngine } from "@expressive-code/core";
import { toHtml } from "hast-util-to-html";
import { describe, expect, test } from "vitest";
import { pluginCodeCaption } from "../index.ts";

const render = async (code: string) => {
  const engine = new ExpressiveCodeEngine({ plugins: [pluginCodeCaption()] });
  return engine.render({ code, language: "bash" });
};

describe("Code caption", () => {
  test("turns the block into a figure with the caption as last child", async () => {
    const { renderedGroupAst } = await render(
      "pwd\n\n---\nPrints the *current* directory.\n---",
    );
    expect(renderedGroupAst.tagName).toBe("figure");
    expect(renderedGroupAst.children.at(-1)).toMatchObject({
      type: "element",
      tagName: "figcaption",
    });
    expect(toHtml(renderedGroupAst)).toContain(
      "<figcaption><p>Prints the <em>current</em> directory.</p></figcaption>",
    );
  });

  test("ignores a lone closing fence with no opening fence", async () => {
    const { renderedGroupAst, renderedGroupContents } =
      await render("pwd\n---");
    expect(toHtml(renderedGroupAst)).not.toContain("figcaption");
    expect(renderedGroupContents[0]?.codeBlock.code).toBe("pwd\n---");
  });
});
