import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createRequire } from "node:module";

const core = import.meta.resolve("@m2c2kit/core");
const addons = import.meta.resolve("@m2c2kit/addons");
const require = createRequire(core);
const wasm = `canvaskit-${require("canvaskit-wasm/package.json").version}.wasm`;
const font = "LiberationSans-Bold.ttf";
const routes = new Map([
  ["/", [new URL("fixture.html", import.meta.url), "text/html"]],
  [
    "/fixture.mjs",
    [new URL("fixture.mjs", import.meta.url), "text/javascript"],
  ],
  ["/@m2c2kit/core/dist/index.js", [new URL(core), "text/javascript"]],
  ["/@m2c2kit/addons/dist/index.js", [new URL(addons), "text/javascript"]],
  [
    `/@m2c2kit/core/assets/${wasm}`,
    [new URL(`../assets/${wasm}`, core), "application/wasm"],
  ],
  [
    `/assets/button-fixture/${font}`,
    [new URL(`assets/${font}`, import.meta.url), "font/ttf"],
  ],
]);

createServer(async (request, response) => {
  const route = routes.get(request.url?.split("?")[0]);
  if (!route) {
    response.writeHead(404).end();
    return;
  }
  const [file, contentType] = route;
  try {
    const content = await readFile(file);
    response.writeHead(200, { "Content-Type": contentType }).end(content);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
}).listen(Number(process.argv[2]), "127.0.0.1");
