(function (root) {
  'use strict';
  function getCards(levelId, vocabulary, images, records) {
    const cards = [];
    const counts = new Map(),
      pictures = new Map();
    for (const item of vocabulary || []) counts.set(item.word, (counts.get(item.word) || 0) + 1);
    for (const image of images || [])
      for (const binding of image.bindings) {
        if (binding.levelId === levelId) pictures.set(binding.word, { image, binding });
      }
    for (const item of vocabulary || []) {
      if (
        typeof item.word !== 'string' ||
        !item.word.trim() ||
        typeof item.meaning !== 'string' ||
        !item.meaning.trim() ||
        counts.get(item.word) !== 1
      )
        continue;
      const picture = pictures.get(item.word);
      const validImage = picture && picture.binding.sourceMeaning === item.meaning;
      // Use the stored name on screen, but pronounce and accept the bare English word.
      const taggedHeadword = levelId.startsWith('english_')
        ? item.word.match(/^(.*?)\s+\((?:A1|A2|B1|B2)\)/)?.[1]
        : null;
      cards.push({
        id: item._id || `${levelId}|${encodeURIComponent(item.word)}`,
        imageId: validImage ? picture.image.id : null,
        file: validImage ? picture.image.file : null,
        wordAcceptedAnswers: item.wordAcceptedAnswers || [],
        wordAlternatives: item.wordAlternatives || [],
        meaning: item.meaning,
        word: item.word,
        displayWord: taggedHeadword ? item.word : item.displayWord || item.word,
        headword: item.displayWord || taggedHeadword || item.word,
        levelId,
        language: levelId.startsWith('english_') ? 'en' : 'ko',
        exercise: root.SentenceEngine.createExercise(levelId, item.word, vocabulary, records),
      });
    }
    return cards;
  }
  // Parenthetical notes are context, not part of a five-stage answer.
  function withoutNotes(value) {
    let text = String(value ?? '');
    let previous;
    do {
      previous = text;
      text = text.replace(/\([^()]*\)|（[^（）]*）/g, ' ');
    } while (text !== previous);
    return text.replace(/\s+/g, ' ').trim();
  }
  function checkWord(card, answer) {
    const normalized = root.SentenceEngine.normalizeAnswer(withoutNotes(answer), card.language);
    if (!normalized) return { status: 'empty' };
    const matches = (value) =>
      normalized === root.SentenceEngine.normalizeAnswer(withoutNotes(value), card.language);
    if ([card.headword || card.displayWord, ...(card.wordAcceptedAnswers || [])].some(matches))
      return { status: 'correct' };
    if ((card.wordAlternatives || []).some(matches)) return { status: 'alternative' };
    return { status: 'incorrect' };
  }
  function checkSentence(exercise, answer) {
    return root.SentenceEngine.checkAnswer(exercise, answer);
  }
  root.VisualEngine = Object.freeze({ getCards, checkWord, checkSentence });
})(typeof window !== 'undefined' ? window : globalThis);
