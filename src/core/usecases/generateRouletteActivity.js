/**
 * generateRouletteActivity.js – Normalização e geração de perguntas da Roleta Pedagógica a partir do Chat
 *
 * Integra com o roteador inteligente:
 *  - taskType: 'roulette_questions' -> gemini-3.8-flash (com fallback 3.6 / Hydrogen / 3.5 Flash-Lite)
 */

import { safeJSONParse } from '../../utils/jsonUtils';
import { normalizeDifficultyToRoulette } from '../../services/questionTransitionService';
import { buildDeterministicShuffledOptions } from './generateQuizActivity';

/**
 * Formata números decimais no padrão brasileiro (ex: 1.5 -> 1,5) sem afetar URLs.
 */
function formatPtBrDecimals(text) {
  if (!text || typeof text !== 'string') return '';
  if (/https?:\/\//i.test(text)) return text;
  return text.replace(/(\d+)\.(\d+)/g, '$1,$2');
}

/**
 * Normaliza uma pergunta crua para o schema canônico de tab.questions da Roleta Pedagógica.
 */
export function normalizeRouletteQuestion(raw, index = 0, seedPrefix = 'roulette') {
  const q = typeof raw === 'string'
    ? { question: raw, answer: '', difficulty: 'Média' }
    : raw && typeof raw === 'object'
      ? raw
      : {};

  const rawQuestion = String(
    q.question || q.pergunta || q.statement || q.enunciado || q.text || `Pergunta ${index + 1}`
  )
    .replace(/^\d+[.)]\s*/, '')
    .trim();

  const rawAnswer = String(
    q.answer ?? q.resposta ?? q.correct_answer ?? q.correctAnswer ?? q.gabarito ?? ''
  ).trim();

  const question = formatPtBrDecimals(rawQuestion);
  const answer = formatPtBrDecimals(rawAnswer);
  const difficulty = normalizeDifficultyToRoulette(q.difficulty || q.dificuldade);

  // Alternativas opcionais (suportadas nativamente pelo RouletteCard)
  let options;
  const rawOptions = Array.isArray(q.options)
    ? q.options
    : Array.isArray(q.alternativas)
      ? q.alternativas
      : Array.isArray(q.ordered_options)
        ? q.ordered_options
        : null;

  const rawDistractors = Array.isArray(q.distractors)
    ? q.distractors
    : Array.isArray(q.distratores)
      ? q.distratores
      : null;

  if (rawOptions && rawOptions.length >= 2) {
    const cleaned = rawOptions
      .map((o) =>
        typeof o === 'object' && o !== null
          ? formatPtBrDecimals(String(o.text ?? o.label ?? '').trim())
          : formatPtBrDecimals(String(o ?? '').trim())
      )
      .filter(Boolean);

    if (cleaned.length >= 2) {
      const hasAnswer = answer && cleaned.some((o) => o.toLowerCase() === answer.toLowerCase());
      const baseList = hasAnswer || !answer ? cleaned : [answer, ...cleaned];
      options = buildDeterministicShuffledOptions(
        answer || baseList[0],
        baseList.filter((o) => o.toLowerCase() !== (answer || baseList[0]).toLowerCase()),
        `${seedPrefix}-r${index}`
      ).slice(0, 5);
    }
  } else if (rawDistractors && rawDistractors.length > 0 && answer) {
    const cleanedDist = rawDistractors
      .map((d) => formatPtBrDecimals(String(d ?? '').trim()))
      .filter(Boolean);
    if (cleanedDist.length > 0) {
      options = buildDeterministicShuffledOptions(
        answer,
        cleanedDist,
        `${seedPrefix}-r${index}`
      ).slice(0, 5);
    }
  }

  const normalized = {
    id: q.id ? String(q.id) : `${seedPrefix}-q${index}-${Math.abs(question.length * 31 + index)}`,
    question,
    answer,
    difficulty,
    active: q.active !== false,
    isActive: q.isActive !== false,
  };

  if (options && options.length >= 2) {
    normalized.options = options;
  }
  if (q.isDiscursive !== undefined) {
    normalized.isDiscursive = Boolean(q.isDiscursive);
  } else if (!options) {
    normalized.isDiscursive = true;
  }
  if (q.imageUrl || q.image_url) {
    normalized.imageUrl = String(q.imageUrl || q.image_url).trim();
  }
  if (q.imageBgColor || q.image_bg_color) {
    const bg = String(q.imageBgColor || q.image_bg_color).trim();
    if (bg && bg !== 'transparent') normalized.imageBgColor = bg;
  }
  if (q.optionImages && typeof q.optionImages === 'object') {
    normalized.optionImages = q.optionImages;
  }
  if (q.questionNumber !== undefined) {
    normalized.questionNumber = q.questionNumber;
  }
  if (q.name) {
    normalized.name = String(q.name).trim();
  }

  return normalized;
}

export function normalizeRouletteQuestions(rawList = [], seedPrefix = 'roulette') {
  if (!Array.isArray(rawList)) return [];
  return rawList.map((q, idx) => normalizeRouletteQuestion(q, idx, seedPrefix));
}

/**
 * Converte o contexto recente de uma conversa no Chat do Drácker em um banco de perguntas
 * graduadas (6 a 20 perguntas) para a Roleta Pedagógica, em modo oral ou com alternativas A–D.
 */
export async function generateRouletteQuestionsFromChat({
  geminiService,
  model,
  messages = [],
  questionCount = 20,
  difficultyDist = { easy: 35, medium: 35, hard: 30 },
  format = 'oral', // 'oral' | 'multiple_choice'
  gradeLevel = 'Ensino Fundamental',
  fallbackTopic = '',
}) {
  if (!geminiService) {
    throw new Error('Serviço Gemini não inicializado. Verifique sua Chave de API.');
  }

  const safeCount = Math.max(4, Math.min(20, Number(questionCount) || 20));
  const includeOptions = format === 'multiple_choice';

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

  // Calcula distribuição exata de dificuldades
  const pEasy = Math.max(0, difficultyDist?.easy ?? 35);
  const pMedium = Math.max(0, difficultyDist?.medium ?? 35);
  const pHard = Math.max(0, difficultyDist?.hard ?? 30);
  const totalP = pEasy + pMedium + pHard || 100;

  let cEasy = Math.round((safeCount * pEasy) / totalP);
  let cMedium = Math.round((safeCount * pMedium) / totalP);
  let cHard = safeCount - cEasy - cMedium;
  if (cHard < 0) { cMedium += cHard; cHard = 0; }
  if (cEasy < 0) { cMedium += cEasy; cEasy = 0; }

  const formatSchema = includeOptions
    ? `{
      "question": "Pergunta clara, engajadora e direta para a roleta em sala",
      "answer": "Texto exato da resposta correta",
      "distractors": ["Alternativa incorreta 1", "Alternativa incorreta 2", "Alternativa incorreta 3"],
      "difficulty": "Fácil"
    }`
    : `{
      "question": "Pergunta oral clara, instigante e direta para sortear na roleta em sala",
      "answer": "Resposta esperada/gabarito conciso e correto",
      "difficulty": "Fácil"
    }`;

  const prompt = `Você é o Drácker, especialista em gamificação escolar e metodologias ativas do Drácker Adapta.
Leia a conversa abaixo entre Docente e o Drácker e crie um banco de EXATAMENTE ${safeCount} perguntas únicas e engajadoras para usar na ROLETA PEDAGÓGICA em sala de aula.

CONVERSA DE REFERÊNCIA:
${baseContext}

NÍVEL ESCOLAR DE REFERÊNCIA (use a turma citada na conversa se houver): ${gradeLevel}
FORMATO ESCOLHIDO: ${includeOptions ? 'Com alternativas de múltipla escolha (A–D)' : 'Perguntas orais / resposta aberta rápida para discussão em sala'}

DISTRIBUIÇÃO EXATA DE DIFICULDADE (${safeCount} perguntas):
- ${cEasy} perguntas de nível "Fácil" (conceitos diretos, identificação e definições fundamentais)
- ${cMedium} perguntas de nível "Média" (aplicação prática, raciocínio, exemplos e relações)
- ${cHard} perguntas de nível "Difícil" (desafios, análise crítica, deduções e conexões)

RETORNE APENAS UM JSON VÁLIDO (sem markdown, sem comentários, sem texto antes ou depois):
{
  "title": "Roleta: Tema curto (máx 55 chars)",
  "topic": "Tema principal curto",
  "questions": [
    ${formatSchema}
  ]
}

REGRAS OBRIGATÓRIAS:
1. O array "questions" DEVE ter EXATAMENTE ${safeCount} itens distintos, sem repetir perguntas.
2. "question" deve ser formulada de forma viva e clara (sem numeração na frente).
3. "answer" deve trazer o gabarito esperado de modo objetivo e correto.
4. "difficulty" DEVE ser exatamente uma destas 3 strings em português: "Fácil", "Média" ou "Difícil".
${includeOptions ? '5. Inclua "distractors" com EXATAMENTE 3 alternativas incorretas plausíveis e distintas da resposta correta.\n' : '5. NÃO inclua alternativas; foque em perguntas fluidas para resposta oral/no quadro.\n'}6. NÃO use aspas duplas (") dentro dos textos; use aspas simples se precisar.
7. Em matemática, use vírgula para decimais (ex: 1,5) e texto limpo legível (ex: 1/2, x², 3 × 4).
8. Retorne SOMENTE o JSON.`;

  let rawText = null;
  try {
    rawText = await geminiService.generateText(prompt, {
      model,
      taskType: 'roulette_questions',
      maxOutputTokens: 8192,
      temperature: 0.65,
      responseMimeType: 'application/json',
    });
  } catch (e) {
    console.warn('[generateRouletteQuestionsFromChat] responseMimeType falhou:', e.message);
  }

  if (!rawText || !rawText.trim()) {
    rawText = await geminiService.generateText(prompt, {
      model,
      taskType: 'roulette_questions',
      maxOutputTokens: 8192,
      temperature: 0.65,
    });
  }

  if (!rawText || !rawText.trim()) {
    throw new Error('A API retornou uma resposta vazia ao gerar as perguntas da Roleta. Tente novamente.');
  }

  const parsed = safeJSONParse(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Não foi possível estruturar as perguntas da Roleta a partir da conversa. Tente novamente.');
  }

  const rawQuestions = Array.isArray(parsed.questions)
    ? parsed.questions
    : Array.isArray(parsed.perguntas)
      ? parsed.perguntas
      : Array.isArray(parsed)
        ? parsed
        : [];

  if (rawQuestions.length === 0) {
    throw new Error('Nenhuma pergunta válida da Roleta foi gerada a partir da conversa.');
  }

  const seedPrefix = `chat-roulette-${Date.now()}`;
  const questions = normalizeRouletteQuestions(rawQuestions.slice(0, safeCount), seedPrefix);

  const rawTopic = String(parsed.topic || parsed.tema || fallbackTopic || 'Roleta Pedagógica')
    .trim()
    .slice(0, 60);
  const rawTitle = String(parsed.title || parsed.titulo || (rawTopic ? `Roleta: ${rawTopic}` : 'Roleta do Drácker'))
    .trim()
    .slice(0, 70);

  return {
    action: 'create_roulette',
    title: rawTitle,
    topic: rawTopic,
    format: includeOptions ? 'multiple_choice' : 'oral',
    questions,
  };
}
