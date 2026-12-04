const globals = require('globals');

const runtime = Object.fromEntries(
  [
    'VocabularyCatalog',
    'SentenceEngine',
    'VisualEngine',
    'FiveStageScheduler',
    'PersonalTeacher',
    'PersonalTeacherUI',
    'FiveStageStore',
    'FiveStageDatabase',
    'FiveStageSession',
    'FiveStageSpeaking',
    'FiveStageSpeakingUI',
    'FiveStageRecorder',
    'FiveStageAudio',
    'FiveStageUpdater',
    'GrammarContent',
    'GrammarCatalog',
    'GrammarScheduler',
    'GrammarSession',
    'GrammarLearning',
    'GrammarIntegration',
    'GrammarUI',
    'AppHtml',
    'VocabularyViewHelpers',
    'VocabularyPages',
    'VocabularyLibraryUI',
    'VocabularyStudyUI',
    'VocabularyDraft',
  ].map((name) => [name, 'readonly']),
);

module.exports = [
  { ignores: ['node_modules/**', 'sw.js', 'grammar/generated/**'] },
  {
    files: ['src/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, ...runtime, module: 'readonly' },
    },
    rules: {
      'no-unused-vars': [
        'error',
        { args: 'after-used', caughtErrors: 'none', ignoreRestSiblings: true },
      ],
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-debugger': 'error',
      'no-console': ['error', { allow: ['error', 'warn'] }],
    },
  },
];
