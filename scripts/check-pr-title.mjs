// Fails when PR_TITLE is not a Conventional Commit with a type and length that
// .commitlintrc.json allows. The squash merge uses the title as its commit.
import { readFileSync } from "node:fs";

const { rules } = JSON.parse(
  readFileSync(new URL("../.commitlintrc.json", import.meta.url), "utf8"),
);
const types = rules["type-enum"][2];
const maxLength = rules["header-max-length"][2];
const title = process.env.PR_TITLE ?? "";

const pattern = new RegExp(`^(${types.join("|")})(\\([\\w./-]+\\))?!?: \\S`);

if (!pattern.test(title) || title.length > maxLength) {
  console.error(
    `The pull request title must look like "fix(search): keep filters" and have at most ${maxLength} characters.\nTypes: ${types.join(", ")}`,
  );
  process.exit(1);
}
