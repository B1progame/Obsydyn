for (const p of process.argv.slice(2)) { const r = await fetch("http://localhost:8787" + p); console.log(p, r.status, r.headers.get("content-type")); }
