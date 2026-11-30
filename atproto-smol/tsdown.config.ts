import { defineConfig } from "tsdown";

export default defineConfig([
  {
    name: "atproto-smol",
    dts: true,
    clean: true,
    unbundle: true,
    entry: ["src/index.ts"],
  },
]);
