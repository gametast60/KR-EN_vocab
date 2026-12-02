/* Sentence text is the answer source. */
(function (root) {
  'use strict';
  const readSentence = (item) =>
    [item?.sentense, item?.sentence].find((v) => typeof v === 'string' && v.trim()) || '';
  const normalizeAnswer = (value, language) => {
    const text = String(value ?? '')
      .normalize('NFC')
      .trim();
    return language === 'en' ? text.toLowerCase() : text;
  };
  const tokens = (sentence) =>
    String(sentence || '')
      .normalize('NFC')
      .trim()
      .split(/\s+/)
      .map((word) => word.replace(/^[.,!?;:…。！？“”"«»]+|[.,!?;:…。！？“”"«»]+$/gu, ''))
      .filter(Boolean);
  const unavailable = (reason) => ({ status: 'unavailable', reason });
  function createExercise(levelId, word, vocabulary) {
    if (!Array.isArray(vocabulary)) return unavailable('missing_vocabulary');
    const matches = vocabulary.filter((row) => row?.word === word);
    if (matches.length !== 1)
      return unavailable(matches.length ? 'ambiguous_word' : 'missing_word');
    const item = matches[0],
      validWord = typeof item.word === 'string' && item.word.trim(),
      validMeaning = typeof item.meaning === 'string' && item.meaning.trim(),
      sentence = readSentence(item);
    if (!validWord || !validMeaning) return unavailable('invalid_vocabulary');
    if (!sentence) return unavailable('missing_sentence');
    const words = tokens(sentence);
    if (words.length < 2) return unavailable('too_few_words');
    return {
      status: 'ready',
      kind: 'ordering',
      levelId,
      word,
      language: levelId.startsWith('english_') ? 'en' : 'ko',
      meaning: item.meaning,
      sentence,
      translation: item.translate || '',
      tokens: words,
    };
  }
  function checkAnswer(exercise, answer) {
    if (exercise?.status !== 'ready') return unavailable('exercise_not_ready');
    const given = Array.isArray(answer) ? answer : tokens(answer);
    const expected = exercise.tokens || tokens(exercise.sentence);
    if (!given.length) return { status: 'empty', correct: false };
    const correct =
      given.length === expected.length && given.every((v, i) => v.normalize('NFC') === expected[i]);
    return { status: correct ? 'correct' : 'incorrect', correct };
  }
  function makeOrder(exercise, random = Math.random) {
    const words = exercise.tokens || tokens(exercise.sentence);
    const order = words.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    if (order.every((id, i) => words[id] === words[i])) {
      const different = words.findIndex((word) => word !== words[0]);
      if (different > 0) [order[0], order[different]] = [order[different], order[0]];
    }
    return { order, selected: [] };
  }
  root.SentenceEngine = Object.freeze({
    readSentence,
    normalizeAnswer,
    tokens,
    createExercise,
    checkAnswer,
    makeOrder,
  });
})(typeof window !== 'undefined' ? window : globalThis);
