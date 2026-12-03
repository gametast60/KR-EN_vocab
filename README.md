# 5 Stage MVP 6.1

Grammar MVP is available from the subject switch. See [the grammar content guide](grammar/README.md) for the 12 pilot objectives, separate lesson/question JSON files, source inventory, SRS policy, game adapter, and update workflow. Grammar progress is stored and backed up alongside vocabulary under a separately versioned `grammar` field. Run `node tools/build-grammar.cjs --check` when verifying source changes.

Mobile-first static application for Korean and English vocabulary. The four tabs are Today, Library, Progress and Settings. The original six vocabulary files and VocabularyStudio remain the source content; images are optional.

## Run and verify

Serve the project over HTTP rather than opening `index.html` as a file:

```sh
npm ci
npm run lint
npm run check:format
node tools/serve.cjs
node --test tests/*.test.cjs
node tools/check-vocabulary.cjs
```

Before every static deployment, run `node tools/build-service-worker.cjs`, then
`node tools/build-service-worker.cjs --check`. Deploy the generated `sw.js` together
with the assets. The check fails if any cached code, content, icon or worker template
changed after generation. Local preview regenerates it when the server starts;
restart the server after edits. There is no automatic hosting deployment in this repo.
Edit worker behavior in `tools/service-worker.template.js`, not generated `sw.js`.
The revision is a build-time SHA-256 over the cached assets and worker template;
installed clients no longer parse the vocabulary merely to calculate a revision.
Required assets must finish caching before activation. Optional vocabulary images
may fail without preventing installation. The maskable SVG icon keeps its mark
within the central safe area; the original PNG remains available as a fallback.
The builder reads runtime scripts and stylesheets from `index.html`; there is no
second runtime asset list to maintain. Keep those local paths explicit in the entry page.

Local preview: `http://127.0.0.1:8787`. For an installed mobile app, deploy the static files to the existing HTTPS origin so its browser storage is retained. This change does not publish a site or add a backend. Offline operation becomes available after the service worker finishes its first installation; speech availability depends on installed device voices.

Browser integration tests use Playwright and Microsoft Edge with an isolated temporary profile:

```sh
node tests/mobile-browser.cjs
node tests/grammar-browser.cjs
```

Install/provide Playwright outside the application or put its package directory on `NODE_PATH`. Set `BROWSER_CHANNEL=chrome` to use Chrome. Test screenshots/backups go to the system temporary `five-stage-mobile-qa` directory (override with `FIVE_STAGE_TEST_OUTPUT`). No browser testing dependency ships to users.

## Structure

- `src/app/`: boot, routing, application workflows, and resumable input drafts.
- `src/features/vocabulary/`: catalog, card/sentence engines, SRS, queue, and vocabulary views.
- `src/features/grammar/`: grammar catalog validation, SRS, sessions, learning, and UI.
- `src/features/speaking/`: speaking queue and UI.
- `src/storage/`: validation, legacy backup compatibility, IndexedDB, and durable pending writes.
- `src/platform/`: native speech, microphone recording, and PWA update lifecycle.
- `src/shared/`: shared HTML escaping; `src/styles/`: application CSS.
- `grammar/`: original JSON sources, manifest, and generated browser content.
- `flashcard*.js`, `visual/images/`, `VocabularyStudio/`: stable content and authoring/recovery paths.
- `tools/`, `tests/`, `docs/`: build/check tools, regression tests, and documentation.

See [the refactoring record](docs/refactoring.md) for every moved file, extracted
module, deletion, and verification result. Browser globals and classic script load
order are retained; this project does not require a frontend framework or bundler.
JavaScript runtime files use kebab-case; existing Python files retain snake_case.

Run `npm run format` to format runtime code and build tools, then regenerate and
check the service worker. Vocabulary data and generated files are outside the
formatter command. Lint rejects unused local bindings, undefined names, debugger
statements, and debug logs in `src/`; operational warnings/errors remain allowed.
Development tooling requires Node 20.19+, 22.13+, or 24+ (tested with Node 24).

VocabularyStudio tests use Python with Pillow and Tkinter:

```sh
python -m unittest discover -s VocabularyStudio/tests -v
```

The folder-migration regression also tests an actual installed old service worker:

```sh
node tests/runtime-upgrade-browser.cjs
```

It requires Git history containing baseline `887dc4fb006ec6d268fc6bf8d5b0fe45c526b827`
and the same Playwright setup as the browser tests. `RUNTIME_BASELINE_REF` can select
another baseline deliberately. This historical test expects unchanged vocabulary
image files; revisit the baseline when content changes. It uses an isolated browser
profile and a loopback server, never a personal browser profile.

## MVP review policy

### The Personal teacher

Today offers one recommendation from local learning history: resume an unfinished round, review due words across levels, mix ready reviews with a small number of new words, or explicitly try an untouched level. Manual review, new learning and practice remain under **เลือกเรียนเอง**, with all-level, language and single-level scopes. Dictionary browsing never supplies learning evidence. Teacher settings default to all levels, up to 20 distinct words per round and five newly started words per local day; manual learning counts toward that recommendation budget but is not blocked by it. Tomorrow's review burden can reduce new-word suggestions further. These are conservative product defaults, not proficiency estimates.

Overdue eligible reviews precede new words. Equal-priority selections rotate languages and levels rather than letting the largest source dominate. An unfamiliar level is offered as an explicit trial of up to three words, can be deferred for the day, and is not added to routine new-word suggestions until successful assessed reviews exist on two different days. The existing adaptive study path, exposure rules, SRS scores and append-to-tail repairs remain unchanged. Selection is stable while the underlying recommendation evidence is unchanged; after starting, the complete cards and queue are saved.

Legacy single-level sessions remain valid. New sessions optionally carry a level list and mixed sessions carry a per-card due/new intent, including after backup/restore. First-learning timestamps are additive metadata; original histories and recovery storage are retained. Recommendations refresh on returning to Today and once per minute while Today is visible and its choices are closed. No external AI service or push-notification permission is required.

An independent first typed response earns 60 points. A previous qualifying correct recall on a different day adds 20. At least 24 hours since the latest answer exposure adds 10; at least seven days adds 20 instead. Scores 60–79 advance one box, 80–99 two, and 100 three (maximum box 5). Destination intervals are 1, 3, 7, 14 and 30 local-calendar days. Wrong/revealed assessed answers return to box 1. Unknown legacy history receives no invented bonus.

The 24-hour gate uses elapsed timestamps, not crossing midnight. A recent exposure, same-day repetition, skipped question, invalidated question, early practice or listening exercise cannot fast-track a word. Initially learned words may enter box 1. Dictionary browsing and details do not count as exposure. Learning feedback and summaries do. Due words waiting for that spacing are explained on Today rather than repeatedly offered as fresh assessments.

Stage 5 uses shuffled sentence tiles. All tiles must be selected before checking; tapping a selected tile returns it. Tile order and selections survive pause/reload. Seeing the bank records exposure, so ordering results are practice rather than independent recall evidence. Existing SRS scores, box jumps and intervals are unchanged. Retries append to the existing queue. Both correct and incorrect results offer speaking practice using the correct source sentence; recording an incorrect result preserves its failure and repair queue. Feedback stays open and optionally offers sentence recording (20 seconds, listen/record/compare, no pronunciation score). Saving records sentence practice only and preserves any separate speaking session; audio is discarded on leaving the question.

These are experimental product rules, not validated predictions of retention. Progress shows subsequent cold-recall outcomes grouped by the previous box jump. Long-term usefulness still needs real usage covering the 30-day schedule.

## Data and recovery

Application state uses IndexedDB `five-stage-v2` in the current origin. Vocabulary items and individual history events have separate records; settings, grammar and the resumable session are metadata. Migration validates the result and leaves original localStorage bytes unchanged. A small localStorage write-ahead journal protects accepted actions until the atomic IndexedDB transaction completes; failures retain pending actions for replay after reload and stop further mutations. Revision checks reject stale-tab writes. Use one active learning tab; there is no cloud/multi-device synchronization.

Typed vocabulary drafts are stored separately in sessionStorage, without committing the full state per keystroke. Pause, navigation, backup and page-hide flush the draft to the durable store. Restore uses one IndexedDB transaction rather than a large localStorage journal entry. Raw backup includes the database and pending journal, while normal JSON backups retain the existing portable format.

## Reviewed answers

Word edits support `wordAcceptedAnswers` (approved target aliases, counted correct) and `wordAlternatives` (reviewed different words with valid meaning, neutral). Neutral results preserve box, due date and prior evidence, record exposure, and append the existing repair stages. Identical Thai meanings never imply automatic approval. A learner can dispute an incorrect Stage 3 result while feedback is open: only that result is rolled back, exposure remains, and the answer is added to Settings → คำตอบรอตรวจ. Reviewing/editing aliases and marking a report reviewed are explicit separate actions. No vocabulary aliases are invented by this implementation.

On first load, legacy `topik_srs_<level>_v1` boxes/dates, wrong-word lists and staged vocabulary edits migrate without deleting old keys. Future box-5 borrowing is retired. Invalid legacy entries are reported and their original storage remains available for raw backup. No personal browser data is touched by repository tests.

Backups contain settings, progress/history, pending exports, local vocabulary overrides and the resumable session/draft. Existing backup formats through version 3 are supported. Restore previews before replacement; optionally shift due dates relative to the backup date. A corrupt primary store offers raw backup and validated recovery instead of silently resetting progress. The format does not embed image binaries; custom image IDs must refer to images deployed with the app.

Local editing retains a stable word/sense ID even if spelling changes. It never merges words by stripped parentheses or shared image ID. New meanings that represent different senses should be added as new entries. Editing applies locally immediately; JSON exports are available by level or all levels, with original values for reviewing changes. Clearing the export queue does not erase the local overrides. Source sync refreshes derived content and reports orphaned histories without automatically deleting them. Users can select orphaned histories for removal after backup and a separate confirmation; invalid source rows are excluded from that cleanup.

## Content readiness

There are 7,652 source rows at this revision; all 7,652 valid unambiguous entries are playable. All 2,665 TOPIK 2 entries are accessible without images. Sentence exercises derive their tiles from the full `sentense` or `sentence` text (at least two tiles); `translate` supplies the prompt. Cloze answer, occurrence and accepted-answer fields are obsolete. Vocabulary Studio and the in-app editor export sentence text without those fields. Missing images/sentences never lower lexical scores. Old saved cloze sessions are upgraded when their underlying content is unchanged, preserving history and queue position.

## Mobile interaction

Bottom navigation is hidden during study; inputs retain drafts on pause/reload. Korean composition Enter does not submit an incomplete syllable. Correct feedback may advance after speech plus 1.5 seconds; incorrect feedback waits for the user. Audio and auto-advance can be disabled. Controls remain usable when native speech is missing. Dialogs use the native modal focus trap; layouts include safe-area padding and reduced-motion support.
