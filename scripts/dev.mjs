import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";

if (existsSync(".env")) process.loadEnvFile(".env");
const python =
  process.env.PYTHON ||
  (process.platform === "win32" && existsSync(".venv/Scripts/python.exe")
    ? resolve(".venv/Scripts/python.exe")
    : existsSync(".venv/bin/python")
      ? resolve(".venv/bin/python")
      : "python");
const backend = new URL(
  process.env.API_INTERNAL_URL || "http://127.0.0.1:18080",
);
const web = new URL(process.env.WEB_ORIGIN || "http://localhost:3000");
const require = createRequire(import.meta.url);
const children = [];
let ending = false;
function stop(code) {
  if (ending) return;
  ending = true;
  for (const child of children) child.kill();
  process.exitCode = code;
}
function launch(executable, args, options = {}) {
  const child = spawn(executable, args, { stdio: "inherit", ...options });
  children.push(child);
  child.once("error", (failure) => {
    console.error(failure.message);
    stop(1);
  });
  child.once("exit", (code) => stop(code ?? 1));
}
process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
launch(python, [
  "-m",
  "uvicorn",
  "apps.api.main:app",
  "--host",
  backend.hostname,
  "--port",
  backend.port || "80",
  "--no-access-log",
]);
launch(
  process.execPath,
  [
    require.resolve("next/dist/bin/next"),
    "dev",
    "apps/web",
    "--port",
    web.port || "3000",
  ],
  {
    env: { ...process.env, API_INTERNAL_URL: backend.origin },
  },
);
