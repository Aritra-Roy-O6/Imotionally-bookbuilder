import path from "node:path";
import { validateBookPackage } from "../lib/validate.js";

const packageDirectory = process.argv[2];
if (!packageDirectory) {
  process.stderr.write("Usage: npm run validate -- <package-directory>\n");
  process.exitCode = 2;
} else {
  try {
    const issues = await validateBookPackage(path.resolve(packageDirectory));
    process.stdout.write(`${JSON.stringify(issues, null, 2)}\n`);
    if (issues.some((issue) => issue.severity === "error")) process.exitCode = 1;
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
