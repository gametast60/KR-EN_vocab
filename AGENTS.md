# Project instructions for every chat

Before delivering any code/content/asset change, the agent (not the user) must run:

```sh
node tools/build-service-worker.cjs
node tools/build-service-worker.cjs --check
```

Generate only after final asset edits; rerun after further edits. Run relevant tests.
Never edit generated `sw.js` directly; edit `tools/service-worker.template.js`.
Do not claim deployment or mobile verification unless actually performed.

Approved product constraints:
- Preserve SRS scoring, box jumps and intervals.
- Dictionary search, browsing and details do not affect SRS exposure.
- Seeing an answer during learning does count as exposure.
- Preserve the existing append-to-queue study order.
- Do not add/change vocabulary pictures or sentences unless requested.
- Approved aliases of the target count as correct. Reviewed alternative words with
  valid meaning are neutral: no box reward/penalty; showing the target is exposure
  and queues repair practice. Never infer approval from identical Thai meanings.
- Preserve all learning history when migrating storage. Keep original localStorage
  as recovery data; never silently reset on migration or persistence failure.

For grammar authoring, read `ไวยากรณ์1-4/AGENTS.md` first if the authoring folder is present.
