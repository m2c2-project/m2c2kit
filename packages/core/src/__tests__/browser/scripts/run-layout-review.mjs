import { spawn } from "node:child_process";
import { once } from "node:events";

export default async function runLayoutReview() {
  const review = spawn("npm run review-layout", {
    cwd: new URL("../../../../", import.meta.url),
    shell: true,
    stdio: "inherit",
  });
  const [code, signal] = await once(review, "close");
  if (code !== 0) {
    throw new Error(
      `npm run review-layout failed (${signal ?? `exit code ${code}`})`,
    );
  }
}
