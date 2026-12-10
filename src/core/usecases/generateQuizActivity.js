import { buildQuizPrompt } from '../prompts/quizPrompt';
import { safeJSONParse } from '../../utils/jsonUtils';

// Tokens por questão: statement + correct_answer + 4 distractors + difficulty + JSON overhead
const TOKENS_PER_QUESTION = 300;
const BASE_TOKENS = 1500;

// Mapeamento de variantes (português, maiúsculas, variações) → valor canônico
const DIFFICULTY_MAP = {
  easy: 'easy', facil: 'easy', fácil: 'easy', faceis: 'easy', fáceis: 'easy',
  simples: 'easy', basico: 'easy', básico: 'easy', basica: 'easy', básica: 'easy',
  medium: 'medium', medio: 'medium', médio: 'medium', media: 'medium', média: 'medium',
  intermediario: 'medium', intermediário: 'medium', moderado: 'medium',
  hard: 'hard', dificil: 'hard', difícil: 'hard', dificeis: 'hard', difíceis: 'hard',
  avancado: 'hard', avançado: 'hard', complexo: 'hard', advanced: 'hard',
};

export function normalizeDifficulty(raw) {
  if (!raw) return 'medium';
  const key = String(raw).toLowerCase().trim()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, ''); // remove acentos para lookup
  return DIFFICULTY_MAP[key] || DIFFICULTY_MAP[raw?.toLowerCase()?.trim()] || 'medium';
}

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || 'quiz');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Embaralha alternativas de forma determinística (mesmo seedKey => mesma ordem entre re-renderizações).
 */
export function buildDeterministicShuffledOptions(correctAnswer, distractors = [], seedKey = 'q') {
  const unique = [];
  const seen = new Set();
  const pushClean = (val) => {
    const clean = String(val ?? '').trim();
    if (!clean) return;
    const norm = clean.toLowerCase();
    if (!seen.has(norm)) {
      seen.add(norm);
      unique.push(clean);
    }
  };

  pushClean(correctAnswer);
  (Array.isArray(distractors) ? distractors : []).forEach(pushClean);

  const list = unique.slice(0, 5);
  let state = hashSeed(`${seedKey}|${correctAnswer}|${list.length}`) || 1;
  for (let i = list.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * Normaliza uma questão crua (da IA ou do chat) para o schema canônico do Estúdio de Quiz.
 */
export function normalizeQuizQuestion(raw, index = 0, seedPrefix = 'quiz') {
  const q = raw && typeof raw === 'object' ? raw : {};
  const statement = String(
    q.statement || q.enunciado || q.question || q.pergunta || `Questão ${index + 1}`
  )
    .replace(/^\d+[.)]\s*/, '')
    .trim();

  let correctAnswer = String(
    q.correct_answer ?? q.correctAnswer ?? q.resposta_correta ?? q.gabarito ?? q.answer ?? ''
  ).trim();

  let rawDistractors = [];
  if (Array.isArray(q.distractors)) {
    rawDistractors = q.distractors;
  } else if (Array.isArray(q.distratores)) {
    rawDistractors = q.distratores;
  } else if (Array.isArray(q.wrong_answers)) {
    rawDistractors = q.wrong_answers;
  } else if (Array.isArray(q.options || q.alternativas)) {
    const opts = (q.options || q.alternativas).map((o) =>
      typeof o === 'object' ? String(o.text ?? o.label ?? '').trim() : String(o ?? '').trim()
    );
    if (!correctAnswer && Array.isArray(q.options)) {
      const found = q.options.find((o) => o && typeof o === 'object' && o.isCorrect);
      if (found) correctAnswer = String(found.text ?? found.label ?? '').trim();
    }
    rawDistractors = opts.filter((o) => o && o.toLowerCase() !== correctAnswer.toLowerCase());
  }

  const cleanDistractors = [];
  const seen = new Set(correctAnswer ? [correctAnswer.toLowerCase()] : []);
  rawDistractors.forEach((d) => {
    const txt = String(d ?? '').trim();
    if (!txt) return;
    const key = txt.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleanDistractors.push(txt);
    }
  });

  if (!correctAnswer && cleanDistractors.length > 0) {
    correctAnswer = cleanDistractors.shift();
  }
  if (!correctAnswer) {
    correctAnswer = 'Alternativa correta';
  }

  // Garante pelo menos 3 distratores (4 alternativas no total) ou preserva até 4 distratores (5 alternativas)
  const targetDistractorCount = cleanDistractors.length >= 4 ? 4 : Math.max(3, cleanDistractors.length);
  while (cleanDistractors.length < targetDistractorCount) {
    cleanDistractors.push(`Opção ${String.fromCharCode(66 + cleanDistractors.length)}`);
  }

  const finalDistractors = cleanDistractors.slice(0, 4);

  // Usa ordered_options existente se for válido e contiver a resposta correta
  let orderedOptions = Array.isArray(q.ordered_options)
    ? q.ordered_options.map((o) => String(o ?? '').trim()).filter(Boolean).slice(0, 5)
    : [];

  const hasValidOrdered =
    orderedOptions.length >= 2 &&
    orderedOptions.some((o) => o === correctAnswer);

  if (!hasValidOrdered) {
    orderedOptions = buildDeterministicShuffledOptions(
      correctAnswer,
      finalDistractors,
      `${seedPrefix}-q${index}`
    );
  }

  const normalized = {
    statement,
    correct_answer: correctAnswer,
    distractors: finalDistractors,
    ordered_options: orderedOptions,
    difficulty: normalizeDifficulty(q.difficulty || q.dificuldade),
  };

  if (q.image_url) normalized.image_url = String(q.image_url).trim();
  if (q.image_bg_color && q.image_bg_color !== 'transparent') {
    normalized.image_bg_color = String(q.image_bg_color).trim();
  }
  if (q.explanation || q.explicacao) {
    normalized.explanation = String(q.explanation || q.explicacao).trim();
  }

  return normalized;
}

export function normalizeQuizQuestions(rawList = [], seedPrefix = 'quiz') {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((q, idx) => normalizeQuizQuestion(q, idx, seedPrefix));
}

export async function generateQuizActivity({
  topic, lessonDetails, difficulty, model, geminiService,
  questionCount = 10, difficultyDist = { easy: 40, medium: 40, hard: 20 }
}) {
  const levelLabel =
    difficulty === 'hard' || difficulty?.includes('Médio') ? 'Ensino Médio (15 a 17 anos) - linguagem aprofundada e formal' :
    difficulty?.includes('Infantil') ? 'Educação Infantil (4 a 5 anos) - linguagem lúdica, infantil e muito simples' :
    difficulty === 'easy' || difficulty?.includes('1º ao 3º') ? 'Ensino Fundamental I (6 a 8 anos) - linguagem simples e acessível' :
    difficulty?.includes('4º e 5º') ? 'Ensino Fundamental I (9 a 10 anos) - linguagem clara e direta' :
    'Ensino Fundamental II (11 a 14 anos) - linguagem escolar padrão';

  const prompt = buildQuizPrompt(topic, lessonDetails, levelLabel, questionCount, difficultyDist);
  const maxTokens = BASE_TOKENS + questionCount * TOKENS_PER_QUESTION;

  console.log('[generateQuizActivity] Gerando', questionCount, 'questoes | maxTokens:', maxTokens);

  let text = null;

  // ── Tentativa 1: com responseMimeType JSON (força JSON puro, sem markdown)
  try {
    text = await geminiService.generateText(prompt, {
      model,
      taskType: 'quiz',
      maxOutputTokens: maxTokens,
      temperature: 0.3,
      responseMimeType: 'application/json',
    });
  } catch (e) {
    console.warn('[generateQuizActivity] responseMimeType falhou:', e.message);
  }

  // ── Tentativa 2: sem responseMimeType
  if (!text || !text.trim()) {
    text = await geminiService.generateText(prompt, {
      model,
      taskType: 'quiz',
      maxOutputTokens: maxTokens,
      temperature: 0.3,
    });
  }

  if (!text || !text.trim()) {
    throw new Error('A API retornou uma resposta vazia. Tente novamente em instantes.');
  }

  console.log('[generateQuizActivity] Resposta bruta (primeiros 1000 chars):', text.slice(0, 1000));

  const parsedData = safeJSONParse(text);

  if (!parsedData) {
    console.error('[generateQuizActivity] JSON parse falhou. Resposta completa:', text);
    throw new Error('Nao foi possivel processar a resposta (JSON invalido). Tente reduzir a quantidade de perguntas.');
  }

  if (!parsedData.questions || !Array.isArray(parsedData.questions) || parsedData.questions.length === 0) {
    console.error('[generateQuizActivity] Estrutura invalida:', parsedData);
    throw new Error('A resposta gerada nao contem questoes validas. Tente novamente.');
  }

  // ── Normaliza e valida cada questão ──────────────────────────────────────
  parsedData.questions = parsedData.questions.map((q, i) => {
    const distractors = Array.isArray(q.distractors)
      ? q.distractors.filter(d => d && String(d).trim())
      : [];

    // Completa distractors faltando com placeholders
    while (distractors.length < 4) {
      distractors.push(`Opcao ${String.fromCharCode(66 + distractors.length)}`);
    }

    const diff = normalizeDifficulty(q.difficulty);
    console.log(`[generateQuizActivity] Q${i+1} difficulty raw="${q.difficulty}" → normalized="${diff}"`);

    const finalDistractors = distractors.slice(0, 4);
    const correctAnswer = q.correct_answer || '';

    return {
      statement:       q.statement || `Questao ${i + 1}`,
      correct_answer:  correctAnswer,
      distractors:     finalDistractors,
      ordered_options: buildDeterministicShuffledOptions(correctAnswer, finalDistractors, `${topic || 'quiz'}-${i}`),
      difficulty:      diff,
    };
  });

  // Log de distribuição final
  const dist = { easy: 0, medium: 0, hard: 0 };
  parsedData.questions.forEach(q => { dist[q.difficulty] = (dist[q.difficulty] || 0) + 1; });
  console.log('[generateQuizActivity] Distribuicao final:', dist, '| Total:', parsedData.questions.length);

  return parsedData;
}

/**
 * Converte o contexto recente de uma conversa no Chat do Drácker em um Quiz pedagógico completo
 * (5 a 20 questões), usando saída JSON estruturada com maxOutputTokens dinâmico.
 */
export async function generateQuizFromChat({
  geminiService,
  model,
  messages = [],
  questionCount = 10,
  difficultyDist = { easy: 40, medium: 40, hard: 20 },
  gradeLevel = 'Ensino Fundamental',
  fallbackTopic = '',
}) {
  if (!geminiService) {
    throw new Error('Serviço Gemini não inicializado. Verifique sua Chave de API.');
  }

  const safeCount = Math.max(3, Math.min(20, Number(questionCount) || 10));

  const recentTranscript = (messages || [])
    .slice(-14)
    .map((m) => {
      const speaker = m.role === 'user' ? 'Docente' : 'Drácker';
      const raw = String(m.parts?.[0]?.text || '')
        .replace(/\[\[CARD_CREATE\]\][\s\S]*?\[\[\/CARD_CREATE\]\]/gi, '')
        .replace(/\[\[QUIZ_CREATE\]\][\s\S]*?\[\[\/QUIZ_CREATE\]\]/gi, '')
        .replace(/\[\[ROULETTE_CREATE\]\][\s\S]*?\[\[\/ROULETTE_CREATE\]\]/gi, '')
        .replace(/\[\[ABRIR:[^\]]+\]\]/gi, '')
        .trim();
      if (!raw) return null;
      return `${speaker}: ${raw.slice(0, 800)}`;
    })
    .filter(Boolean)
    .join('\n\n');

  const baseContext = recentTranscript || `Tema principal da aula: ${fallbackTopic || 'Conteúdo Escolar'}`;

  // Distribuição exata de dificuldades
  const pEasy = Math.max(0, difficultyDist?.easy ?? 40);
  const pMedium = Math.max(0, difficultyDist?.medium ?? 40);
  const pHard = Math.max(0, difficultyDist?.hard ?? 20);
  const totalP = pEasy + pMedium + pHard || 100;

  let cEasy = Math.round((safeCount * pEasy) / totalP);
  let cMedium = Math.round((safeCount * pMedium) / totalP);
  let cHard = safeCount - cEasy - cMedium;
  if (cHard < 0) { cMedium += cHard; cHard = 0; }
  if (cEasy < 0) { cMedium += cEasy; cEasy = 0; }

  const seq = [];
  const buckets = [
    { label: 'easy', count: cEasy },
    { label: 'medium', count: cMedium },
    { label: 'hard', count: cHard },
  ];
  let changed = true;
  while (seq.length < safeCount && changed) {
    changed = false;
    for (const b of buckets) {
      if (b.count > 0 && seq.length < safeCount) {
        seq.push(b.label);
        b.count--;
        changed = true;
      }
    }
  }
  const diffLine = seq.map((d, i) => `Q${i + 1}=${d}`).join(' ');

  const prompt = `Você é o Drácker, especialista em avaliação pedagógica do Drácker Adapta.
Leia a conversa abaixo entre Docente e o Drácker e crie um QUIZ EDUCACIONAL completo em Português do Brasil baseado diretamente no tema, na faixa etária e nos conceitos trabalhados na conversa.

CONVERSA DE REFERÊNCIA:
${baseContext}

NÍVEL ESCOLAR DE REFERÊNCIA (use a turma citada na conversa se houver): ${gradeLevel}

RETORNE APENAS UM JSON VÁLIDO (sem markdown, sem comentários, sem texto antes ou depois):
{
  "title": "Título curto e claro do Quiz (máx 60 chars)",
  "intro_text": "Breve texto acolhedor de introdução para o cabeçalho da atividade (1 a 2 frases)",
  "questions": [
    {
      "statement": "Enunciado claro da questão (sem numeração inicial)",
      "correct_answer": "Texto da alternativa correta",
      "distractors": ["Distrator plausível 1", "Distrator plausível 2", "Distrator plausível 3"],
      "difficulty": "easy"
    }
  ]
}

REGRAS OBRIGATÓRIAS:
1. O array "questions" DEVE ter EXATAMENTE ${safeCount} questões distintas, sem repetir perguntas.
2. Cada questão DEVE ter: statement, correct_answer, distractors (array com 3 ou 4 strings distintas e plausíveis, nunca iguais à resposta correta) e difficulty.
3. difficulty DEVE ser exatamente um destes valores em inglês: easy, medium ou hard.
4. Siga exatamente esta sequência de dificuldades: ${diffLine}.
5. NÃO use aspas duplas (") dentro de textos; use aspas simples se precisar.
6. Em matemática, prefira texto limpo e legível (ex: 1/2, x², 3 × 4) evitando delimitadores LaTeX desnecessários.
7. Retorne SOMENTE o JSON.`;

  const maxTokens = BASE_TOKENS + safeCount * TOKENS_PER_QUESTION;

  let rawText = null;
  try {
    rawText = await geminiService.generateText(prompt, {
      model,
      taskType: 'quiz',
      maxOutputTokens: maxTokens,
      temperature: 0.35,
      responseMimeType: 'application/json',
    });
  } catch (e) {
    console.warn('[generateQuizFromChat] responseMimeType falhou:', e.message);
  }

  if (!rawText || !rawText.trim()) {
    rawText = await geminiService.generateText(prompt, {
      model,
      taskType: 'quiz',
      maxOutputTokens: maxTokens,
      temperature: 0.35,
    });
  }

  if (!rawText || !rawText.trim()) {
    throw new Error('A API retornou uma resposta vazia ao gerar o Quiz. Tente novamente.');
  }

  const parsed = safeJSONParse(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Não foi possível estruturar o Quiz a partir da conversa. Tente novamente.');
  }

  const rawQuestions = Array.isArray(parsed.questions)
    ? parsed.questions
    : Array.isArray(parsed.questoes)
      ? parsed.questoes
      : Array.isArray(parsed)
        ? parsed
        : [];

  if (rawQuestions.length === 0) {
    throw new Error('Nenhuma questão válida foi gerada a partir da conversa.');
  }

  const seedPrefix = `chat-quiz-${Date.now()}`;
  const questions = normalizeQuizQuestions(rawQuestions.slice(0, safeCount), seedPrefix);
  const title = String(parsed.title || parsed.titulo || fallbackTopic || 'Quiz do Drácker')
    .trim()
    .slice(0, 70);
  const introText = String(
    parsed.intro_text || parsed.introText || `Quiz pedagógico sobre ${title}.`
  ).trim();

  return {
    action: 'create_quiz',
    title,
    intro_text: introText,
    questions,
  };
}
