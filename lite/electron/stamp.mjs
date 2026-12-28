// Writes the workspace version (Cargo.toml) into this package before it is built.
import { readFileSync, writeFileSync } from "node:fs";

const at = (p) => new URL(p, import.meta.url);
const version = /\[workspace\.package\][^[]*?\nversion = "([^"]+)"/.exec(readFileSync(at("../../Cargo.toml"), "utf8"))[1];
for (const name of ["package.json", "package-lock.json"]) {
  const data = JSON.parse(readFileSync(at(name), "utf8"));
  data.version = version;
  if (data.packages) data.packages[""].version = version;
  writeFileSync(at(name), JSON.stringify(data, null, 2) + "\n");
}
