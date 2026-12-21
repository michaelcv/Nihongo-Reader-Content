import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function readJsonFiles(folder) {
  const dir = path.join(rootDir, folder);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .sort()
    .map((file) => {
      const fullPath = path.join(dir, file);
      const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const stat = fs.statSync(fullPath);
      return { file, data, mtimeMs: Math.round(stat.mtimeMs) };
    });
}

function assertImageExists(imgPath, context) {
  if (!imgPath || /^https?:\/\//i.test(imgPath)) return;
  const rel = imgPath.replace(/^\/+/, '');
  if (!fs.existsSync(path.join(rootDir, rel))) {
    throw new Error(`Missing image "${rel}" referenced in ${context}`);
  }
}

function validateLineTranslations(text, translationsFr, translationsEn, context) {
  const lines = String(text || '').split('\n');
  if (Array.isArray(translationsFr) && translationsFr.length !== lines.length) {
    throw new Error(`FR line mismatch in ${context}: text=${lines.length}, fr=${translationsFr.length}`);
  }
  if (Array.isArray(translationsEn) && translationsEn.length !== lines.length) {
    throw new Error(`EN line mismatch in ${context}: text=${lines.length}, en=${translationsEn.length}`);
  }
}

const DISPLAY_JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];
const DISPLAY_JLPT_SET = new Set(DISPLAY_JLPT_LEVELS);

function normalizeDisplayByJlpt(raw, word, sourceLabel) {
  if (raw === undefined) return undefined;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error(`Invalid "displayByJlpt" for "${word}" in ${sourceLabel}: expected object`);
  }
  const out = {};
  for (const [level, value] of Object.entries(raw)) {
    if (!DISPLAY_JLPT_SET.has(level)) {
      throw new Error(`Invalid "displayByJlpt" key "${level}" for "${word}" in ${sourceLabel} (expected N5..N1)`);
    }
    if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`Invalid "displayByJlpt.${level}" for "${word}" in ${sourceLabel}: expected non-empty string`);
    }
    const trimmed = value.trim();
    if (/\{[^|{}]*\|[^|{}]*\}|[{}|]/.test(trimmed)) {
      throw new Error(`Invalid "displayByJlpt.${level}" for "${word}" in ${sourceLabel}: furigana braces are not allowed`);
    }
    out[level] = trimmed;
  }
  const ordered = {};
  for (const level of DISPLAY_JLPT_LEVELS) {
    if (Object.prototype.hasOwnProperty.call(out, level)) {
      ordered[level] = out[level];
    }
  }
  return Object.keys(ordered).length > 0 ? ordered : undefined;
}

function validateLocalVocabulary(vocab, context) {
  if (!Array.isArray(vocab)) return;
  for (const entry of vocab) {
    const word = typeof entry?.word === 'string' ? entry.word.trim() : '<unknown>';
    if (entry?.displayByJlpt !== undefined) {
      normalizeDisplayByJlpt(entry.displayByJlpt, word, context);
    }
  }
}

function validateContentLevel(level, context) {
  if (!DISPLAY_JLPT_SET.has(level)) {
    throw new Error(`Invalid or missing content "level" "${level}" in ${context} (expected N5..N1)`);
  }
}

const texts = readJsonFiles('texts').map(({ data, mtimeMs }) => {
  validateContentLevel(data.level, `texts/${data.id}`);
  assertImageExists(data.imageUrl, `texts/${data.id}`);
  validateLineTranslations(data.text, data.translationsFr, data.translationsEn, `texts/${data.id}`);
  validateLocalVocabulary(data.vocabulary, `texts/${data.id}`);
  return {
    id: data.id,
    titleJa: data.titleJa,
    titleFr: data.titleFr,
    titleEn: data.titleEn,
    level: data.level,
    author: data.author,
    authorEn: data.authorEn,
    category: data.category,
    categoryEn: data.categoryEn,
    tags: data.tags,
    tagsEn: data.tagsEn,
    descriptionFr: data.descriptionFr,
    descriptionEn: data.descriptionEn,
    imageUrl: data.imageUrl,
    text: data.text,
    preview: (data.text || '').slice(0, 140),
    charCount: (data.text || '').replace(/\s/g, '').length,
    updatedAt: data.updatedAt || mtimeMs,
  };
});

const books = readJsonFiles('books').map(({ data, mtimeMs }) => {
  validateContentLevel(data.level, `books/${data.id}`);
  assertImageExists(data.coverImage, `books/${data.id}`);
  validateLocalVocabulary(data.vocabulary, `books/${data.id}`);
  for (const ch of data.chapters || []) {
    assertImageExists(ch.imageUrl, `books/${data.id}/${ch.id}`);
    validateLineTranslations(ch.text, ch.translationsFr, ch.translationsEn, `books/${data.id}/${ch.id}`);
  }
  return {
    id: data.id,
    format: 'book',
    titleJa: data.titleJa,
    titleFr: data.titleFr,
    titleEn: data.titleEn,
    level: data.level,
    author: data.author,
    authorEn: data.authorEn,
    category: data.category,
    categoryEn: data.categoryEn,
    tags: data.tags,
    tagsEn: data.tagsEn,
    descriptionFr: data.descriptionFr,
    descriptionEn: data.descriptionEn,
    coverImage: data.coverImage,
    chaptersCount: (data.chapters || []).length,
    chaptersSummary: (data.chapters || []).map((ch) => ({
      id: ch.id,
      chapterNumber: ch.chapterNumber,
      titleJa: ch.titleJa,
      titleFr: ch.titleFr,
      titleEn: ch.titleEn,
      summaryFr: ch.summaryFr,
      summaryEn: ch.summaryEn,
      charCount: (ch.text || '').replace(/\s/g, '').length,
    })),
    updatedAt: data.updatedAt || mtimeMs,
  };
});

const gamebooks = readJsonFiles('gamebooks').map(({ data, mtimeMs }) => {
  validateContentLevel(data.level, `gamebooks/${data.id}`);
  assertImageExists(data.coverImage, `gamebooks/${data.id}`);
  validateLocalVocabulary(data.vocabulary, `gamebooks/${data.id}`);
  const chapters = data.chapters || {};
  if (!chapters[data.startChapterId]) {
    throw new Error(`Missing startChapterId "${data.startChapterId}" in gamebooks/${data.id}`);
  }
  for (const [id, ch] of Object.entries(chapters)) {
    assertImageExists(ch.imageUrl, `gamebooks/${data.id}/${id}`);
    validateLineTranslations(ch.text, ch.translationsFr, ch.translationsEn, `gamebooks/${data.id}/${id}`);
    for (const choice of ch.choices || []) {
      if (!chapters[choice.targetChapterId]) {
        throw new Error(`Broken choice target "${choice.targetChapterId}" in gamebooks/${data.id}/${id}`);
      }
    }
  }
  return {
    id: data.id,
    format: 'gamebook',
    titleJa: data.titleJa,
    titleFr: data.titleFr,
    titleEn: data.titleEn,
    level: data.level,
    author: data.author,
    authorEn: data.authorEn,
    category: data.category,
    categoryEn: data.categoryEn,
    tags: data.tags,
    tagsEn: data.tagsEn,
    synopsisFr: data.synopsisFr,
    synopsisEn: data.synopsisEn,
    coverImage: data.coverImage,
    startChapterId: data.startChapterId,
    scenesCount: Object.keys(chapters).length,
    updatedAt: data.updatedAt || mtimeMs,
  };
});

const rpgGamebooks = readJsonFiles('rpg-gamebooks').map(({ data, mtimeMs }) => {
  validateContentLevel(data.level, `rpg-gamebooks/${data.id}`);
  assertImageExists(data.coverImage, `rpg-gamebooks/${data.id}`);
  validateLocalVocabulary(data.vocabulary, `rpg-gamebooks/${data.id}`);
  const chapters = data.chapters || {};
  if (!chapters[data.startChapterId]) {
    throw new Error(`Missing startChapterId "${data.startChapterId}" in rpg-gamebooks/${data.id}`);
  }
  for (const [id, ch] of Object.entries(chapters)) {
    assertImageExists(ch.imageUrl, `rpg-gamebooks/${data.id}/${id}`);
    validateLineTranslations(ch.text, ch.translationsFr, ch.translationsEn, `rpg-gamebooks/${data.id}/${id}`);
  }
  return {
    id: data.id,
    format: 'rpg-gamebook',
    titleJa: data.titleJa,
    titleFr: data.titleFr,
    titleEn: data.titleEn,
    level: data.level,
    author: data.author,
    authorEn: data.authorEn,
    category: data.category,
    categoryEn: data.categoryEn,
    tags: data.tags,
    tagsEn: data.tagsEn,
    synopsisFr: data.synopsisFr,
    synopsisEn: data.synopsisEn,
    coverImage: data.coverImage,
    initialCharacter: data.initialCharacter,
    startChapterId: data.startChapterId,
    scenesCount: Object.keys(chapters).length,
    updatedAt: data.updatedAt || mtimeMs,
  };
});

const ALLOWED_POS = new Set([
  'Nom',
  'Nom, Verbe suru',
  'Verbe Godan',
  'Verbe Ichidan',
  'Verbe irrégulier',
  'Verbe',
  'Adjectif en -i',
  'Adjectif en -na',
  'Adverbe',
  'Particule',
  'Conjonction',
  'Pronom',
  'Copule',
  'Expression',
]);

const ALLOWED_JLPT = new Set(['N5', 'N4', 'N3', 'N2', 'N1', 'Autre']);
const JLPT_ORDER = { N5: 1, N4: 2, N3: 3, N2: 4, N1: 5, Autre: 6 };

function normalizeVocabularyEntry(raw, sourceLabel) {
  if (!raw || typeof raw !== 'object') {
    throw new Error(`Invalid vocabulary entry in ${sourceLabel}: expected object`);
  }
  const word = typeof raw.word === 'string' ? raw.word.trim() : '';
  const reading = typeof raw.reading === 'string' ? raw.reading.trim() : '';
  const pos = typeof raw.pos === 'string' ? raw.pos.trim() : '';
  const jlpt = typeof raw.jlpt === 'string' ? raw.jlpt.trim() : '';

  if (!word) throw new Error(`Missing "word" in ${sourceLabel}`);
  if (!reading) throw new Error(`Missing "reading" for "${word}" in ${sourceLabel}`);
  if (!ALLOWED_POS.has(pos)) {
    throw new Error(`Invalid "pos" "${pos}" for "${word}" in ${sourceLabel}`);
  }
  if (!ALLOWED_JLPT.has(jlpt)) {
    throw new Error(`Invalid "jlpt" "${jlpt}" for "${word}" in ${sourceLabel}`);
  }

  const meaningFr = Array.isArray(raw.meaningFr)
    ? raw.meaningFr.map((m) => String(m).trim()).filter(Boolean)
    : [];
  const meaningEn = Array.isArray(raw.meaningEn)
    ? raw.meaningEn.map((m) => String(m).trim()).filter(Boolean)
    : [];
  if (meaningFr.length === 0) {
    throw new Error(`Missing non-empty "meaningFr" array for "${word}" in ${sourceLabel}`);
  }
  if (meaningEn.length === 0) {
    throw new Error(`Missing non-empty "meaningEn" array for "${word}" in ${sourceLabel}`);
  }

  const entry = {
    word,
    basicForm: typeof raw.basicForm === 'string' && raw.basicForm.trim() ? raw.basicForm.trim() : word,
  };
  if (typeof raw.kanji === 'string' && raw.kanji.trim()) {
    entry.kanji = raw.kanji.trim();
  }
  entry.reading = reading;
  if (typeof raw.romaji === 'string' && raw.romaji.trim()) {
    entry.romaji = raw.romaji.trim();
  }
  if (Array.isArray(raw.aliases)) {
    const cleanedAliases = [...new Set(raw.aliases.map((a) => String(a).trim()).filter((a) => a && a !== word))];
    if (cleanedAliases.length > 0) {
      entry.aliases = cleanedAliases;
    }
  }
  entry.pos = pos;
  entry.jlpt = jlpt;
  entry.meaningFr = meaningFr;
  entry.meaningEn = meaningEn;
  const displayByJlpt = normalizeDisplayByJlpt(raw.displayByJlpt, word, sourceLabel);
  if (displayByJlpt) {
    entry.displayByJlpt = displayByJlpt;
  }
  if (typeof raw.notes === 'string' && raw.notes.trim()) {
    entry.notes = raw.notes.trim();
  }
  return entry;
}

function buildVocabulary() {
  const vocabDir = path.join(rootDir, 'vocabulary');
  const rootVocabPath = path.join(rootDir, 'vocabulary.json');
  const vocabFiles = fs.existsSync(vocabDir)
    ? fs.readdirSync(vocabDir).filter((f) => f.endsWith('.json')).sort()
    : [];

  let version = 1;
  if (fs.existsSync(rootVocabPath)) {
    try {
      const existingRoot = JSON.parse(fs.readFileSync(rootVocabPath, 'utf8'));
      if (Number.isInteger(existingRoot?.version) && existingRoot.version >= 1) {
        version = existingRoot.version;
      }
    } catch (err) {
      if (vocabFiles.length === 0) {
        throw new Error(`Invalid JSON in vocabulary.json: ${err.message}`);
      }
    }
  }

  const byWord = new Map();
  const addEntries = (list, sourceLabel) => {
    for (const raw of list) {
      const normalized = normalizeVocabularyEntry(raw, sourceLabel);
      if (byWord.has(normalized.word)) {
        const existing = byWord.get(normalized.word);
        if (normalized.aliases?.length) {
          const mergedAliases = [...new Set([...(existing.aliases || []), ...normalized.aliases])].filter(
            (a) => a !== existing.word
          );
          if (mergedAliases.length > 0) existing.aliases = mergedAliases;
        }
        if (normalized.displayByJlpt) {
          existing.displayByJlpt = normalizeDisplayByJlpt(
            { ...(existing.displayByJlpt || {}), ...normalized.displayByJlpt },
            existing.word,
            sourceLabel
          );
        }
        console.warn(`[Vocabulary] Deduplicated "${normalized.word}" from ${sourceLabel}`);
      } else {
        byWord.set(normalized.word, normalized);
      }
    }
  };

  if (vocabFiles.length > 0) {
    for (const file of vocabFiles) {
      const fullPath = path.join(vocabDir, file);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const list = Array.isArray(parsed) ? parsed : parsed?.words;
      if (!Array.isArray(list)) {
        throw new Error(`Invalid vocabulary file vocabulary/${file}: expected { words: [...] } or array`);
      }
      if (Number.isInteger(parsed?.version) && parsed.version > version) {
        version = parsed.version;
      }
      addEntries(list, `vocabulary/${file}`);
    }
  } else if (fs.existsSync(rootVocabPath)) {
    const parsed = JSON.parse(fs.readFileSync(rootVocabPath, 'utf8'));
    if (!Array.isArray(parsed?.words)) {
      throw new Error('Invalid vocabulary.json: expected { version, words: [...] }');
    }
    addEntries(parsed.words, 'vocabulary.json');
  } else {
    throw new Error('Missing vocabulary.json and vocabulary/*.json');
  }

  const words = [...byWord.values()].sort((a, b) => {
    const levelDiff = (JLPT_ORDER[a.jlpt] || 99) - (JLPT_ORDER[b.jlpt] || 99);
    if (levelDiff !== 0) return levelDiff;
    const readingDiff = a.reading.localeCompare(b.reading, 'ja');
    if (readingDiff !== 0) return readingDiff;
    return a.word.localeCompare(b.word, 'ja');
  });

  const payload = { version, words };
  const serialized = JSON.stringify(payload, null, 2) + '\n';
  if (vocabFiles.length > 0 || !fs.existsSync(rootVocabPath) || fs.readFileSync(rootVocabPath, 'utf8') !== serialized) {
    fs.writeFileSync(rootVocabPath, serialized, 'utf8');
  }
  return payload;
}

const vocabulary = buildVocabulary();

const manifest = {
  version: Date.now(),
  generatedAt: new Date().toISOString(),
  vocabularyVersion: vocabulary.version,
  vocabularyCount: vocabulary.words.length,
  texts,
  books,
  gamebooks,
  rpgGamebooks,
};

fs.writeFileSync(path.join(rootDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(
  `[Manifest] Built manifest.json: ${texts.length} texts, ${books.length} books, ${gamebooks.length} gamebooks, ${rpgGamebooks.length} rpg-gamebooks, ${vocabulary.words.length} vocabulary words (v${vocabulary.version}).`
);
