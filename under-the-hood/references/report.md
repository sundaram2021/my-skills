# Walkthrough contract

## Commands

Use an existing private directory outside the target checkout. Pass the variables as quoted paths. The renderer needs only Node 18+ and Git.

```sh
node "$SKILL/scripts/render.mjs" --repo "$REPO" "$OUT/report.json" "$OUT/walkthrough.html"
```

For a verified GitHub origin add `--github owner/repo` to generate commit-pinned line links. Never pass a credential-bearing URL. Without this flag, the reader gets a local path, lines and short revision. All views work offline. Only following a GitHub link opens the network.

## Input

Replace all example names, values and line numbers with evidence from the checkout. Use the full SHA from the helper as `revision`. An individual source may override it for the old side of a diff. Use `WORKTREE` for local edits. Working files get no remote links.

```json
{
  "title": "How does the service find an order?",
  "revision": "HEAD",
  "finding": "The existing index includes the shop ID. Looking up the order number alone could return another shop’s order.",
  "sources": [
    {"id":"Handler","path":"api/orders.ts","start":12,"end":19},
    {"id":"Index","path":"store/orders.ts","start":30,"end":38},
    {"id":"Isolation test","path":"store/orders.test.ts","start":7,"end":18}
  ],
  "views": [
    {"name":"Lookup","steps":["Read shop ID","Build key","Find order"],"result":"The lookup returns only this shop’s order.","tone":"reuse","sources":["Handler","Index"]},
    {"name":"Wrong shop","steps":["Build key","No match","Return 404"],"result":"A valid number from another shop still misses.","tone":"risk","sources":["Handler","Index","Isolation test"]}
  ],
  "tradeoff": "The index needs memory and an update whenever the order changes."
}
```

For concurrency replace a view's `steps` with `events` in time order. Simulate only feasible orderings. Explain any assumption that changes the outcome. Cite the real operations or test behind each example.

```json
{
  "name":"One possible schedule",
  "simulated":true,
  "events":[
    {"actor":"A","action":"Read 40"},
    {"actor":"B","action":"Read 40"},
    {"actor":"A","action":"Save 41"},
    {"actor":"B","action":"Save 41"}
  ],
  "result":"Both writes save 41. One update is lost.",
  "tone":"risk",
  "sources":["Read","Write"]
}
```

- Use 1–3 named views. Each needs 2–5 steps or 2–6 events across 2–3 actors. Keep labels short. Use `flow`, `risk` or `reuse` for tone. State the outcome in words too.
- Maximum characters per field: title 52, finding 120, name 22, outcome 90, step 26, actor 16, event action 24, trade-off 150. Prefer fewer. A source needs a unique ID, relative path and one-based start. End is inclusive. Cite 1–6 sources per view. Use short IDs (42 characters maximum). Use at most 18 sources overall. Source ranges are checked for existence, not meaning.
- Optional top-level `tradeoff` describes a real limit. For a requested knowledge check, add `"check":{"question":"What if the shop changes?","answer":"The old key must be removed."}`. Omit empty sections. Keep test status in the source label, such as “Test read”.
- Manually confirm the contrast, labels, path order and outcomes. With a browser, open the result offline and check narrow and wide layouts, keyboard controls, replay and source disclosures. Correct the input and use a fresh filename if necessary.

## Search limits

`find.mjs` searches common source extensions in tracked Git blobs. It groups literal matches by scope or changed path, other files and tests. Output is capped at 12 paths per group, three lines per term per file, 60 changed paths and 32 landmarks. Check totals. Search excluded languages, generated entry points and indirect calls manually where relevant. If a query is too broad, narrow the terms.

For repeated analysis add `--cache-dir "$CACHE"` with an existing private directory outside the repo. This optional local cache records blob IDs and match locations for the same terms. New blobs are scanned on the next run. Recheck cited lines on the selected revision. Never treat cached hits as verified behavior.
