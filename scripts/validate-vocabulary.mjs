import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const args = new Set(process.argv.slice(2));
const quietInfo = args.has('--quiet-info');
const jsonOutput = args.has('--json');
const strictMode = args.has('--strict');

const CORPUS_DIRS = ['texts', 'books', 'gamebooks', 'rpg-gamebooks'];
const DISPLAY_JLPT_LEVELS = ['N5', 'N4', 'N3', 'N2', 'N1'];
const DISPLAY_JLPT_SET = new Set(DISPLAY_JLPT_LEVELS);
const ALLOWED_ALIAS_CHAR_RE = /^[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}ー々ヶ ]+$/u;
const FURIGANA_RE = /\{[^|{}]*\|[^|{}]*\}|[{}|]/;
const ROMAJI_RE = /[A-Za-z]/;
const KANA_ONLY_RE = /^[\u3041-\u3096\u30A1-\u30F6ー]+$/;
const CONJUGATION_SUFFIXES = [
  'って', 'った', 'いて', 'いた', 'して', 'した', 'んで', 'んだ',
  'ません', 'ました', 'ます', 'ない', 'よう', 'えば', 'れる', 'られる',
  'せる', 'させる', 'かった', 'くて', 'て', 'で', 'た', 'だ',
];

// Mots grammaticaux, morphèmes, pronoms ou homophones fréquents de 2 kana
const HIGH_RISK_2KANA = new Set([
  'いう', 'あう', 'ある', 'いる', 'する', 'なる', 'いく', 'くる', 'みる', 'でる',
  'こと', 'もの', 'ひと', 'なか', 'まえ', 'あと', 'うえ', 'した', 'そと', 'ため',
  'よう', 'から', 'まで', 'だけ', 'ほど', 'より', 'なに', 'なん', 'だれ', 'いつ',
  'どこ', 'ここ', 'そこ', 'うち', 'そば', 'はし', 'かぜ', 'あめ', 'かみ', 'はな',
  'きく', 'きる', 'ふく', 'まつ', 'とる', 'かう', 'かく', 'かす', 'かつ', 'なく',
  'やく', 'むく', 'ふる', 'すむ', 'しる', 'よい', 'こい', 'かれ', 'ぼく', 'しろ',
  'あし', 'くに', 'けさ', 'みず', 'みち', 'もち', 'すき', 'ひま', 'てら',
  'おゆ', 'もん', 'もり', 'しま',
]);

function stripFurigana(str) {
  return String(str || '').replace(/\{([^|{}]+)\|([^|{}]+)\}/g, '$1');
}

function toHiragana(str) {
  return String(str || '').replace(/[\u30A1-\u30F6]/g, (ch) =>
    String.fromCharCode(ch.charCodeAt(0) - 0x60)
  );
}

function stripHonorificPrefix(str) {
  return str.replace(/^[おご御]/, '');
}

function isSimpleVariant(entry, alias) {
  const normA = toHiragana(alias.replace(/\s+/g, ''));
  const normW = toHiragana(entry.word);
  const normR = toHiragana(entry.reading);
  if (normA === normR || normA === normW) return true;
  if (stripHonorificPrefix(normA) === normR || stripHonorificPrefix(normA) === normW) return true;
  if (normA === stripHonorificPrefix(normR) || normA === stripHonorificPrefix(normW)) return true;
  // Variante okurigana courante (ex: 朝ご飯 <-> 朝ごはん, 入口 <-> 入り口, 友達 <-> 友だち, 子供 <-> 子ども)
  if (normW.length >= 2 && normA.length >= 2 && normW[0] === normA[0] && normW[normW.length - 1] === normA[normA.length - 1]) {
    return true;
  }
  // Variante kanji alternative de la même lecture (ex: 暖かい/温かい, できる/出来る, すべて/全て, そば/蕎麦)
  if (normA !== normW && !KANA_ONLY_RE.test(alias) && KANA_ONLY_RE.test(entry.reading)) {
    return true;
  }
  return false;
}

function loadCorpus() {
  const docs = [];
  for (const dir of CORPUS_DIRS) {
    const fullDir = path.join(rootDir, dir);
    if (!fs.existsSync(fullDir)) continue;
    for (const file of fs.readdirSync(fullDir).sort()) {
      if (!file.endsWith('.json')) continue;
      const rel = `${dir}/${file}`;
      const data = JSON.parse(fs.readFileSync(path.join(fullDir, file), 'utf8'));
      const chunks = [];
      if (typeof data.text === 'string') chunks.push(stripFurigana(data.text));
      if (typeof data.titleJa === 'string') chunks.push(stripFurigana(data.titleJa));
      if (Array.isArray(data.chapters)) {
        for (const ch of data.chapters) {
          if (typeof ch.text === 'string') chunks.push(stripFurigana(ch.text));
          if (typeof ch.titleJa === 'string') chunks.push(stripFurigana(ch.titleJa));
        }
      } else if (data.chapters && typeof data.chapters === 'object') {
        for (const ch of Object.values(data.chapters)) {
          if (typeof ch.text === 'string') chunks.push(stripFurigana(ch.text));
          if (typeof ch.titleJa === 'string') chunks.push(stripFurigana(ch.titleJa));
          if (Array.isArray(ch.choices)) {
            for (const c of ch.choices) {
              if (typeof c.textJa === 'string') chunks.push(stripFurigana(c.textJa));
            }
          }
        }
      }
      const raw = chunks.join('\n');
      docs.push({ rel, raw, compact: raw.replace(/[\s\u3000]+/g, '') });
    }
  }
  return docs;
}

function run() {
  const rootVocabPath = path.join(rootDir, 'vocabulary.json');
  if (!fs.existsSync(rootVocabPath)) {
    console.error('ERREUR: vocabulary.json introuvable.');
    process.exit(1);
  }
  const rootVocab = JSON.parse(fs.readFileSync(rootVocabPath, 'utf8'));
  const words = Array.isArray(rootVocab?.words) ? rootVocab.words : [];

  const errors = [];
  const warnings = [];
  const infos = [];

  const addIssue = (bucket, code, word, alias, reason, source = 'vocabulary.json') => {
    bucket.push({ code, source, word, alias, reason });
  };

  // --- 0. Contrôle d'hygiène sur les fichiers sources vocabulary/*.json (avant fusion build-manifest) ---
  const vocabDir = path.join(rootDir, 'vocabulary');
  const srcWordsSeen = new Map();
  if (fs.existsSync(vocabDir)) {
    for (const file of fs.readdirSync(vocabDir).filter((f) => f.endsWith('.json')).sort()) {
      const source = `vocabulary/${file}`;
      const parsed = JSON.parse(fs.readFileSync(path.join(vocabDir, file), 'utf8'));
      const list = Array.isArray(parsed) ? parsed : parsed?.words;
      if (!Array.isArray(list)) {
        addIssue(errors, 'SCHEMA', '<file>', '', 'Structure invalide (tableau attendu)', source);
        continue;
      }
      for (const raw of list) {
        const rawWord = typeof raw?.word === 'string' ? raw.word : '';
        const word = rawWord.trim();
        if (!word) {
          addIssue(errors, 'EMPTY_WORD', '<vide>', '', 'Champ "word" vide ou manquant', source);
          continue;
        }
        if (rawWord !== word) {
          addIssue(errors, 'WORD_WHITESPACE', word, rawWord, 'Espaces superflus en début/fin de "word"', source);
        }
        if (srcWordsSeen.has(word)) {
          addIssue(
            errors,
            'DUP_WORD_SOURCE',
            word,
            '',
            `Mot dupliqué entre ${srcWordsSeen.get(word)} et ${source}`,
            source
          );
        } else {
          srcWordsSeen.set(word, source);
        }
        if (raw.aliases !== undefined && !Array.isArray(raw.aliases)) {
          addIssue(errors, 'INVALID_ALIASES', word, String(raw.aliases), '"aliases" doit être un tableau', source);
          continue;
        }
        const seenAliases = new Set();
        for (const a of raw.aliases || []) {
          if (typeof a !== 'string') {
            addIssue(errors, 'NON_STRING_ALIAS', word, String(a), 'Alias non textuel', source);
            continue;
          }
          const trimmed = a.trim();
          if (!trimmed) {
            addIssue(errors, 'EMPTY_ALIAS', word, JSON.stringify(a), 'Alias vide ou composé uniquement d\'espaces', source);
            continue;
          }
          if (a !== trimmed) {
            addIssue(errors, 'ALIAS_WHITESPACE', word, JSON.stringify(a), 'Espaces superflus en début/fin', source);
          }
          if (trimmed === word) {
            addIssue(errors, 'ALIAS_EQUALS_WORD', word, trimmed, 'Alias strictement identique à "word" (redondant)', source);
          }
          if (seenAliases.has(trimmed)) {
            addIssue(errors, 'DUP_ALIAS', word, trimmed, 'Doublon à l\'intérieur du même tableau "aliases"', source);
          }
          seenAliases.add(trimmed);
          if (FURIGANA_RE.test(trimmed)) {
            addIssue(errors, 'ALIAS_FURIGANA', word, trimmed, 'Contient une balise furigana ou des accolades/pipe', source);
          } else if (ROMAJI_RE.test(trimmed)) {
            addIssue(errors, 'ALIAS_ROMAJI', word, trimmed, 'Contient des caractères latins (romaji)', source);
          } else if (!ALLOWED_ALIAS_CHAR_RE.test(trimmed)) {
            addIssue(errors, 'ALIAS_PARASITE', word, trimmed, 'Contient de la ponctuation ou des caractères parasites', source);
          }
        }
        if (raw.displayByJlpt !== undefined) {
          if (!raw.displayByJlpt || typeof raw.displayByJlpt !== 'object' || Array.isArray(raw.displayByJlpt)) {
            addIssue(errors, 'INVALID_DISPLAY_BY_JLPT', word, '', '"displayByJlpt" doit être un objet { N5..N1: string }', source);
          } else {
            const entries = Object.entries(raw.displayByJlpt);
            if (entries.length === 0) {
              addIssue(warnings, 'EMPTY_DISPLAY_BY_JLPT', word, '', '"displayByJlpt" est vide (supprimer la clé optionnelle)', source);
            }
            for (const [lvl, val] of entries) {
              if (!DISPLAY_JLPT_SET.has(lvl)) {
                addIssue(errors, 'DISPLAY_INVALID_LEVEL', word, lvl, `Clé JLPT invalide dans "displayByJlpt" : "${lvl}" (attendu : N5..N1)`, source);
              } else if (typeof val !== 'string' || !val.trim()) {
                addIssue(errors, 'DISPLAY_EMPTY_VALUE', word, lvl, `Valeur vide ou non textuelle pour displayByJlpt.${lvl}`, source);
              } else {
                const t = val.trim();
                if (val !== t) {
                  addIssue(errors, 'DISPLAY_WHITESPACE', word, `${lvl}:${JSON.stringify(val)}`, `Espaces superflus en début/fin dans displayByJlpt.${lvl}`, source);
                }
                if (FURIGANA_RE.test(t)) {
                  addIssue(errors, 'DISPLAY_FURIGANA', word, `${lvl}:${t}`, `displayByJlpt.${lvl} contient des balises furigana ou accolades/pipe`, source);
                } else if (ROMAJI_RE.test(t)) {
                  addIssue(errors, 'DISPLAY_ROMAJI', word, `${lvl}:${t}`, `displayByJlpt.${lvl} contient du romaji`, source);
                }
              }
            }
          }
        }
      }
    }
  }

  // --- 1. Hygiène sur vocabulary.json compilé ---
  const byWord = new Map();
  const byPrimary = new Map(); // word / kanji / basicForm -> Entry[]
  const byAlias = new Map();   // alias -> Entry[]
  const byReading = new Map(); // reading -> Entry[]
  const allIndexed = new Set();

  const pushMap = (map, key, entry) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(entry);
  };

  let totalAliases = 0;
  let entriesWithAliases = 0;
  let entriesWithDisplayByJlpt = 0;

  for (const entry of words) {
    const rawWord = typeof entry?.word === 'string' ? entry.word : '';
    const word = rawWord.trim();
    if (!word) {
      addIssue(errors, 'EMPTY_WORD', '<vide>', '', 'Champ "word" vide ou manquant');
      continue;
    }
    if (rawWord !== word) {
      addIssue(errors, 'WORD_WHITESPACE', word, JSON.stringify(rawWord), 'Espaces superflus en début/fin de "word"');
    }
    pushMap(byWord, word, entry);
    pushMap(byReading, entry.reading, entry);

    const primaries = new Set([entry.word, entry.kanji, entry.basicForm].filter(Boolean));
    for (const p of primaries) {
      pushMap(byPrimary, p, entry);
      allIndexed.add(p);
    }

    if (entry.aliases !== undefined && !Array.isArray(entry.aliases)) {
      addIssue(errors, 'INVALID_ALIASES', word, String(entry.aliases), '"aliases" doit être un tableau');
      continue;
    }
    if (Array.isArray(entry.aliases) && entry.aliases.length > 0) {
      entriesWithAliases++;
      const seen = new Set();
      for (const a of entry.aliases) {
        totalAliases++;
        if (typeof a !== 'string' || !a.trim()) {
          addIssue(errors, 'EMPTY_ALIAS', word, JSON.stringify(a), 'Alias vide ou non textuel');
          continue;
        }
        const trimmed = a.trim();
        if (a !== trimmed) {
          addIssue(errors, 'ALIAS_WHITESPACE', word, JSON.stringify(a), 'Espaces superflus en début/fin');
        }
        if (trimmed === word) {
          addIssue(errors, 'ALIAS_EQUALS_WORD', word, trimmed, 'Alias strictement identique à "word"');
        }
        if (seen.has(trimmed)) {
          addIssue(errors, 'DUP_ALIAS', word, trimmed, 'Doublon dans le même tableau "aliases"');
        }
        seen.add(trimmed);
        if (FURIGANA_RE.test(trimmed)) {
          addIssue(errors, 'ALIAS_FURIGANA', word, trimmed, 'Contient une balise furigana ou des accolades/pipe');
        } else if (ROMAJI_RE.test(trimmed)) {
          addIssue(errors, 'ALIAS_ROMAJI', word, trimmed, 'Contient des caractères latins (romaji)');
        } else if (!ALLOWED_ALIAS_CHAR_RE.test(trimmed)) {
          addIssue(errors, 'ALIAS_PARASITE', word, trimmed, 'Contient de la ponctuation ou des caractères parasites');
        }
        pushMap(byAlias, trimmed, entry);
        allIndexed.add(trimmed);
      }
    }

    if (entry.displayByJlpt !== undefined) {
      entriesWithDisplayByJlpt++;
      if (!entry.displayByJlpt || typeof entry.displayByJlpt !== 'object' || Array.isArray(entry.displayByJlpt)) {
        addIssue(errors, 'INVALID_DISPLAY_BY_JLPT', word, '', '"displayByJlpt" doit être un objet { N5..N1: string }');
      } else {
        const presentLevels = DISPLAY_JLPT_LEVELS.filter((lvl) =>
          Object.prototype.hasOwnProperty.call(entry.displayByJlpt, lvl)
        );
        for (const lvl of Object.keys(entry.displayByJlpt)) {
          if (!DISPLAY_JLPT_SET.has(lvl)) {
            addIssue(errors, 'DISPLAY_INVALID_LEVEL', word, lvl, `Clé JLPT invalide dans "displayByJlpt" : "${lvl}"`);
          }
        }
        for (const lvl of presentLevels) {
          const val = entry.displayByJlpt[lvl];
          if (typeof val !== 'string' || !val.trim()) {
            addIssue(errors, 'DISPLAY_EMPTY_VALUE', word, lvl, `Valeur vide ou non textuelle pour displayByJlpt.${lvl}`);
            continue;
          }
          const t = val.trim();
          if (val !== t) {
            addIssue(errors, 'DISPLAY_WHITESPACE', word, `${lvl}:${JSON.stringify(val)}`, `Espaces superflus dans displayByJlpt.${lvl}`);
          }
          if (FURIGANA_RE.test(t)) {
            addIssue(errors, 'DISPLAY_FURIGANA', word, `${lvl}:${t}`, `displayByJlpt.${lvl} contient des balises furigana ou accolades/pipe`);
          } else if (ROMAJI_RE.test(t)) {
            addIssue(errors, 'DISPLAY_ROMAJI', word, `${lvl}:${t}`, `displayByJlpt.${lvl} contient du romaji`);
          }
          if (t === word) {
            addIssue(warnings, 'DISPLAY_EQUALS_WORD', word, `${lvl}:${t}`, `displayByJlpt.${lvl} est identique à la forme canonique "word" (redondant)`);
          }
        }
        // Détection d'héritage descendant redondant (ex: N5 et N4 avec exactement la même chaîne)
        for (let i = 0; i < presentLevels.length - 1; i++) {
          const lower = presentLevels[i];
          const higher = presentLevels[i + 1];
          if (
            typeof entry.displayByJlpt[lower] === 'string' &&
            entry.displayByJlpt[lower].trim() === entry.displayByJlpt[higher]?.trim?.()
          ) {
            addIssue(
              warnings,
              'DISPLAY_REDUNDANT_INHERIT',
              word,
              `${lower}=${higher}:${entry.displayByJlpt[lower]}`,
              `Héritage descendant redondant : "${lower}" répète "${higher}" (conserver uniquement "${higher}")`
            );
          }
        }
      }
    }
  }

  // --- 2. Collisions et écrasements silencieux (ERREURS BLOQUANTES) ---
  for (const [w, arr] of byWord) {
    if (arr.length > 1) {
      addIssue(
        errors,
        'DUP_WORD',
        w,
        '',
        `${arr.length} entrées partagent le même "word" après trim() (${arr.map((e) => `${e.reading}/${e.jlpt}`).join(', ')})`
      );
    }
  }

  for (const [alias, owners] of byAlias) {
    const uniqueOwners = [...new Set(owners)];
    if (uniqueOwners.length > 1) {
      const desc = uniqueOwners.map((e) => `${e.word} [${e.reading}, ${e.pos}, ${e.jlpt}]`).join(' | ');
      addIssue(
        errors,
        'COLLISION_ALIAS_ALIAS',
        uniqueOwners.map((e) => e.word).join(' / '),
        alias,
        `Même alias déclaré dans ${uniqueOwners.length} entrées distinctes (écrasement silencieux dans byAlias) : ${desc}`
      );
    }
    const primaryOwners = (byPrimary.get(alias) || []).filter((e) => !uniqueOwners.includes(e));
    if (primaryOwners.length > 0) {
      const pDesc = primaryOwners.map((e) => `${e.word} [${e.reading}, ${e.pos}, ${e.jlpt}]`).join(' | ');
      addIssue(
        errors,
        'COLLISION_ALIAS_PRIMARY',
        uniqueOwners.map((e) => e.word).join(' / '),
        alias,
        `Alias entre en collision avec word/kanji/basicForm d'une autre entrée : ${pDesc}`
      );
    }
  }

  for (const [prim, owners] of byPrimary) {
    const uniqueOwners = [...new Set(owners)];
    if (uniqueOwners.length > 1) {
      const desc = uniqueOwners.map((e) => `${e.word} [kanji=${e.kanji || '-'}, basic=${e.basicForm || '-'}, ${e.jlpt}]`).join(' | ');
      addIssue(
        errors,
        'COLLISION_PRIMARY_PRIMARY',
        uniqueOwners.map((e) => e.word).join(' / '),
        prim,
        `Clé primaire (word/kanji/basicForm) partagée par plusieurs entrées : ${desc}`
      );
    }
  }

  // --- 3. Risques de faux positifs (AVERTISSEMENTS) ---
  for (const entry of words) {
    for (const alias of entry.aliases || []) {
      const charLen = [...alias].length;
      if (charLen === 1) {
        addIssue(
          warnings,
          'SHORT_1CHAR',
          entry.word,
          alias,
          `Alias d'1 caractère (${entry.pos}, ${entry.jlpt}) : risque élevé de faux positif en matching/statut connu`
        );
      } else if (alias.includes(' ')) {
        addIssue(
          warnings,
          'INTERNAL_SPACE',
          entry.word,
          alias,
          'Alias contenant des espaces internes (à vérifier selon la fusion multi-tokens)'
        );
      } else if (KANA_ONLY_RE.test(alias) && charLen === 2) {
        const isHomophone = (byReading.get(alias) || []).length > 1;
        const isHighRisk = HIGH_RISK_2KANA.has(alias) || isHomophone;
        if (isHighRisk) {
          const extra = isHomophone
            ? `homophone de ${(byReading.get(alias) || []).filter((e) => e !== entry).map((e) => e.word).join(', ')}`
            : 'morphème ou mot court très fréquent';
          addIssue(warnings, 'SHORT_2KANA', entry.word, alias, `Alias court de 2 kana (${extra})`);
        }
      }

      // Homophone silencieux (lecture partagée avec une autre entrée qui n'a pas l'alias)
      const sameReadingEntries = (byReading.get(alias) || []).filter((e) => e !== entry);
      if (alias === entry.reading && sameReadingEntries.length > 0 && charLen >= 2) {
        const alreadyAliasCollision = (byAlias.get(alias) || []).length > 1 || (byPrimary.get(alias) || []).some((e) => e !== entry);
        if (!alreadyAliasCollision) {
          addIssue(
            warnings,
            'HOMOPHONE_CAPTURE',
            entry.word,
            alias,
            `Alias égal à la lecture d'une autre entrée homophone sans alias (${sameReadingEntries.map((e) => `${e.word} [${e.jlpt}]`).join(', ')}) : risque de capture sémantique`
          );
        }
      }

      // Alias proche d'une forme conjuguée
      if (alias !== entry.reading && !alias.includes(' ')) {
        const matchedSuffix = CONJUGATION_SUFFIXES.find(
          (suf) => alias.length > suf.length && alias.endsWith(suf)
        );
        if (matchedSuffix) {
          addIssue(
            warnings,
            'CONJUGATION_LIKE',
            entry.word,
            alias,
            `Se termine par "${matchedSuffix}" (à vérifier : forme fléchie ou expression lexicalisée ?)`
          );
        }
      }

      // Alias potentiellement distinct lexicalement de word/reading
      if (!alias.includes(' ') && charLen > 1 && !isSimpleVariant(entry, alias)) {
        addIssue(
          warnings,
          'DISTINCT_VARIANT',
          entry.word,
          alias,
          `S'écarte sensiblement de word="${entry.word}" / reading="${entry.reading}" (vérifier s'il s'agit d'une variante ou d'une entrée distincte)`
        );
      }
    }
  }

  // --- 4. Cohérence avec le corpus (INFOS) ---
  const docs = loadCorpus();
  const unusedAliases = [];
  const compactOnlyAliases = [];

  for (const entry of words) {
    for (const alias of entry.aliases || []) {
      const compactAlias = alias.replace(/[\s\u3000]+/g, '');
      let rawHits = 0;
      let compactHits = 0;
      const compactFiles = [];
      for (const doc of docs) {
        if (doc.raw.includes(alias)) rawHits++;
        if (doc.compact.includes(compactAlias)) {
          compactHits++;
          compactFiles.push(doc.rel);
        }
      }
      if (compactHits === 0) {
        unusedAliases.push({ word: entry.word, jlpt: entry.jlpt, alias });
      } else if (rawHits === 0) {
        compactOnlyAliases.push({ word: entry.word, jlpt: entry.jlpt, alias, files: compactFiles });
      }
    }
  }

  for (const item of unusedAliases) {
    addIssue(
      infos,
      'UNUSED_ALIAS',
      item.word,
      item.alias,
      `Absent des ${docs.length} fichiers du corpus (${item.jlpt}) — à conserver ou revoir manuellement`
    );
  }
  for (const item of compactOnlyAliases) {
    addIssue(
      infos,
      'COMPACT_ONLY_ALIAS',
      item.word,
      item.alias,
      `Trouvé uniquement sans espaces dans : ${item.files.join(', ')}`
    );
  }

  const allRawCorpus = docs.map((d) => d.raw).join('\n');
  for (const entry of words) {
    // Variantes honorifiques お/ご + word présentes dans le corpus
    if (entry.pos.startsWith('Nom')) {
      for (const pref of ['お', 'ご']) {
        if (entry.word.startsWith(pref)) continue;
        const candidate = pref + entry.word;
        if (allIndexed.has(candidate)) continue;
        // Ignorer les sous-chaînes suivies de さん/さま (ex: お父 dans お父さん)
        const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`${escaped}(?!さん|さま)`);
        if (re.test(allRawCorpus)) {
          addIssue(
            infos,
            'CORPUS_HONORIFIC_VARIANT',
            entry.word,
            candidate,
            'Variante avec préfixe honorifique détectée dans le corpus (absente de vocabulary.json)'
          );
        }
      }
    }

    // Lecture tout en kana (>= 3 caractères) présente comme mot isolé dans le corpus sans alias
    if (
      entry.word !== entry.reading &&
      !(entry.aliases || []).includes(entry.reading) &&
      [...entry.reading].length >= 3
    ) {
      const escaped = entry.reading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const re = new RegExp(`(?:^|[\\s、。！？「」『』（）])${escaped}(?:[\\s、。！？「」『』（）はがをにでへとものやからまで]|$)`, 'm');
      if (re.test(allRawCorpus)) {
        const isHomophone = (byReading.get(entry.reading) || []).length > 1;
        addIssue(
          infos,
          'CORPUS_KANA_VARIANT',
          entry.word,
          entry.reading,
          isHomophone
            ? 'Écriture kana présente dans le corpus (attention : homophone, alias déconseillé)'
            : 'Écriture tout en kana présente dans le corpus mais absente de "aliases"'
        );
      }
    }
  }

  const summary = {
    vocabularyVersion: rootVocab.version,
    totalEntries: words.length,
    entriesWithAliases,
    totalAliases,
    entriesWithDisplayByJlpt,
    corpusFiles: docs.length,
    errorsCount: errors.length,
    warningsCount: warnings.length,
    infosCount: infos.length,
    unusedAliasesCount: unusedAliases.length,
  };

  if (jsonOutput) {
    console.log(JSON.stringify({ summary, errors, warnings, infos: quietInfo ? [] : infos }, null, 2));
  } else {
    console.log('=== VALIDATION DES ALIASES (vocabulary.json) ===');
    console.log(
      `Version: v${summary.vocabularyVersion} | Entrées: ${summary.totalEntries} (${summary.entriesWithAliases} avec aliases, ${summary.entriesWithDisplayByJlpt} avec displayByJlpt) | ` +
      `Aliases analysés: ${summary.totalAliases} | Corpus: ${summary.corpusFiles} fichiers`
    );
    console.log(
      `Résultat: ${summary.errorsCount} erreur(s) bloquante(s), ${summary.warningsCount} avertissement(s), ${summary.infosCount} info(s)\n`
    );

    const printSection = (title, items) => {
      console.log(`--- ${title} (${items.length}) ---`);
      if (items.length === 0) {
        console.log('  (aucun)\n');
        return;
      }
      for (const it of items) {
        const aliasPart = it.alias ? ` | alias="${it.alias}"` : '';
        console.log(`  [${it.code}] ${it.word}${aliasPart} (${it.source}) — ${it.reason}`);
      }
      console.log('');
    };

    printSection('ERREURS BLOQUANTES', errors);
    printSection('AVERTISSEMENTS (revue manuelle)', warnings);
    if (!quietInfo) {
      printSection('INFORMATIONS (cohérence corpus)', infos);
    } else {
      console.log(`(Section INFORMATIONS masquée : ${infos.length} éléments — relancer sans --quiet-info pour tout voir.)`);
    }
  }

  if (errors.length > 0 || (strictMode && warnings.length > 0)) {
    process.exitCode = 1;
  }
}

run();
