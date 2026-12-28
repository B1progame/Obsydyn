const base = process.argv[2] ?? "http://localhost:8787";
try {
  const r = await fetch(base + "/api/health");
  console.log(r.status, await r.text());
  for (const h of ["content-security-policy", "x-content-type-options", "access-control-allow-origin"]) console.log(h, "=", r.headers.get(h));
  const i = await fetch(base + "/");
  console.log("index", i.status, i.headers.get("content-type"));
} catch (e) { console.log("ERR", e.message); }
