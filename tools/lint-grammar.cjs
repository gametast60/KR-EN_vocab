// Advisory pedagogical checks; schema/build checks remain authoritative.
const fs = require('node:fs'),
  path = require('node:path');
const dir = path.resolve(__dirname, '../grammar');
let warnings = 0;
for (const file of fs.readdirSync(path.join(dir, 'lessons')).filter((f) => f.endsWith('.json'))) {
  const l = JSON.parse(fs.readFileSync(path.join(dir, 'lessons', file))),
    bank = JSON.parse(fs.readFileSync(path.join(dir, 'questions', file))).questions;
  const notes = [],
    guided = bank.filter((q) => q.pool === 'guided'),
    exam = bank.filter((q) => q.pool !== 'guided');
  if (!l.learningPath) notes.push('no step-by-step teaching path');
  if (guided.length < 6) notes.push('fewer than 6 guided exercises');
  if (exam.some((q) => !q.objective)) notes.push('assessment objectives not tagged');
  const repeated = guided.filter((g) =>
    exam.some((q) => q.prompt === g.prompt && q.sentence === g.sentence),
  );
  if (repeated.length) notes.push(repeated.length + ' guided prompts identical to assessment');
  if (bank.some((q) => q.type === 'choice' && !q.choiceExplanations))
    notes.push('some distractors lack explanations');
  warnings += notes.length;
  console.log(l.id + ': ' + (notes.join('; ') || 'course structural checks passed'));
}
console.log(`${warnings} advisory signals; language and ambiguity still require human review.`);
