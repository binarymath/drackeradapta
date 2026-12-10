/**
 * chatQuizBridge.js – Ponte estruturada bidirecional entre o Chat do Drácker e o Estúdio de Quiz
 *
 * Permite que o Drácker:
 *  - Conheça o Quiz atual vinculado à conversa (ou mais recente no projeto)
 *  - Crie um Quiz completo, adicione questões, edite questões específicas ou remova itens direto pelo chat
 *  - Emita blocos invisíveis `[[QUIZ_CREATE]]...[[/QUIZ_CREATE]]` que o ChatDracker renderiza
 *    como prévia interativa (<ChatQuizPreview />) com ações em 1 clique (Salvar, Abrir no Estúdio, Copiar)
 */

import { safeJSONParse } from '../../utils/jsonUtils';
import {
  normalizeQuizQuestion,
  normalizeQuizQuestions,
  buildDeterministicShuffledOptions,
} from '../usecases/generateQuizActivity';

const QUIZ_BLOCK_REGEX = /\[\[QUIZ_CREATE\]\]([\s\S]*?)\[\[\/QUIZ_CREATE\]\]/gi;
const PARTIAL_QUIZ_BLOCK_REGEX = /\[\[QUIZ_CREATE\]\][\s\S]*$/gi;

const VALID_ACTIONS = new Set([
  'create_quiz',
  'replace_quiz',
  'append_questions',
  'update_questions',
  'remove_questions',
]);

/**
 * Remove blocos [[QUIZ_CREATE]]...[[/QUIZ_CREATE]] de qualquer texto (para TTS, cópia ou resumo).
 */
export function stripQuizBlocks(text = '') {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(QUIZ_BLOCK_REGEX, '')
    .replace(PARTIAL_QUIZ_BLOCK_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Serializa um quizBundle no formato [[QUIZ_CREATE]]...[[/QUIZ_CREATE]]
 * para persistência no histórico do chat.
 */
export function serializeQuizBlock(quizBundle) {
  if (!quizBundle || typeof quizBundle !== 'object') return '';

  const action = VALID_ACTIONS.has(quizBundle.action) ? quizBundle.action : 'create_quiz';
  const payload = {
    action,
    ...(quizBundle.title ? { title: quizBundle.title } : {}),
    ...(quizBundle.intro_text ? { intro_text: quizBundle.intro_text } : {}),
  };

  if (action === 'remove_questions') {
    const removeIndexes = Array.isArray(quizBundle.removeIndexes)
      ? quizBundle.removeIndexes
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1)
      : [];
    if (removeIndexes.length === 0) return '';
    payload.removeIndexes = removeIndexes;
  } else {
    const questions = Array.isArray(quizBundle.questions) ? quizBundle.questions : [];
    if (questions.length === 0) return '';
    payload.questions = questions.map((q) => ({
      ...(Number.isInteger(q.targetIndex) && q.targetIndex >= 1 ? { index: q.targetIndex } : {}),
      statement: q.statement,
      correct_answer: q.correct_answer,
      distractors: Array.isArray(q.distractors) ? q.distractors : [],
      ...(Array.isArray(q.ordered_options) && q.ordered_options.length > 0
        ? { ordered_options: q.ordered_options }
        : {}),
      difficulty: q.difficulty || 'medium',
      ...(q.image_url ? { image_url: q.image_url } : {}),
      ...(q.image_bg_color && q.image_bg_color !== 'transparent'
        ? { image_bg_color: q.image_bg_color }
        : {}),
      ...(q.explanation ? { explanation: q.explanation } : {}),
    }));
  }

  return `[[QUIZ_CREATE]]\n${JSON.stringify(payload)}\n[[/QUIZ_CREATE]]`;
}

/**
 * Substitui (ou anexa) o bloco [[QUIZ_CREATE]] em uma mensagem já salva no chat,
 * preservando o texto conversacional visível do Drácker.
 */
export function replaceQuizBlockInMessage(rawText = '', updatedBundle) {
  const visible = stripQuizBlocks(rawText);
  const serialized = serializeQuizBlock(updatedBundle);
  if (!serialized) return visible;
  return visible ? `${visible}\n\n${serialized}` : serialized;
}

/**
 * Extrai e normaliza o payload estruturado de Quiz de uma resposta do Drácker.
 * Usa `messageKey` para garantir embaralhamento determinístico das alternativas entre renders.
 */
export function extractQuizPayloadFromMessage(rawText = '', messageKey = 'msg') {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', quizBundle: null };
  }

  let matchedInner = null;
  const regex = new RegExp(QUIZ_BLOCK_REGEX.source, 'gi');
  let match;
  while ((match = regex.exec(rawText)) !== null) {
    matchedInner = match[1];
  }

  const cleanText = stripQuizBlocks(rawText);
  if (!matchedInner) {
    return { cleanText, quizBundle: null };
  }

  const cleanedJsonText = matchedInner
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = safeJSONParse(cleanedJsonText);
  if (!parsed || typeof parsed !== 'object') {
    return { cleanText, quizBundle: null };
  }

  const rawAction = String(parsed.action || '').trim().toLowerCase();
  const action = VALID_ACTIONS.has(rawAction) ? rawAction : 'create_quiz';

  // Caso especial: remoção de questões por índice 1-based
  if (action === 'remove_questions') {
    const rawIndexes =
      parsed.removeIndexes ||
      parsed.remove_indexes ||
      parsed.indexes ||
      parsed.indices ||
      [];
    const removeIndexes = Array.isArray(rawIndexes)
      ? Array.from(
          new Set(
            rawIndexes
              .map((n) => Number(n))
              .filter((n) => Number.isInteger(n) && n >= 1)
          )
        ).sort((a, b) => a - b)
      : [];

    if (removeIndexes.length === 0) {
      return { cleanText, quizBundle: null };
    }

    return {
      cleanText,
      quizBundle: {
        action: 'remove_questions',
        title: String(parsed.title || parsed.titulo || '').trim().slice(0, 70),
        intro_text: String(parsed.intro_text || parsed.introText || '').trim(),
        questions: [],
        removeIndexes,
      },
    };
  }

  // Coleta questões para create_quiz / replace_quiz / append_questions / update_questions
  let rawItems = [];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (Array.isArray(parsed.questions)) {
    rawItems = parsed.questions;
  } else if (Array.isArray(parsed.questoes)) {
    rawItems = parsed.questoes;
  } else if (Array.isArray(parsed.updates)) {
    rawItems = parsed.updates.map((u) => {
      if (u && typeof u === 'object' && u.question && typeof u.question === 'object') {
        return { ...u.question, index: u.index ?? u.number ?? u.numero };
      }
      return u;
    });
  } else if (parsed.question && typeof parsed.question === 'object') {
    rawItems = [parsed.question];
  }

  if (rawItems.length === 0) {
    return { cleanText, quizBundle: null };
  }

  const questions = rawItems.slice(0, 20).map((raw, idx) => {
    const normalized = normalizeQuizQuestion(raw, idx, `chat-${messageKey}`);
    const rawIdx = raw?.index ?? raw?.targetIndex ?? raw?.number ?? raw?.numero;
    const parsedIdx = Number(rawIdx);
    if (action === 'update_questions' && Number.isInteger(parsedIdx) && parsedIdx >= 1) {
      return { ...normalized, targetIndex: parsedIdx };
    }
    return normalized;
  });

  const title = String(parsed.title || parsed.titulo || '').trim().slice(0, 70);
  const introText = String(parsed.intro_text || parsed.introText || '').trim();

  return {
    cleanText,
    quizBundle: {
      action,
      title,
      intro_text: introText,
      questions,
      removeIndexes: [],
    },
  };
}

/**
 * Mescla um quizBundle vindo do Chat nos dados de uma aba de Quiz existente,
 * suportando create_quiz, replace_quiz, append_questions, update_questions e remove_questions.
 */
export function mergeQuizPayload(existingQuizData = null, incomingBundle = null) {
  const prevQuestions = Array.isArray(existingQuizData?.questions)
    ? existingQuizData.questions.map((q) => ({ ...q }))
    : [];

  if (!incomingBundle || typeof incomingBundle !== 'object') {
    return {
      nextQuizData: existingQuizData || { intro_text: '', questions: [] },
      summary: { added: 0, updated: 0, removed: 0, total: prevQuestions.length },
    };
  }

  const action = VALID_ACTIONS.has(incomingBundle.action)
    ? incomingBundle.action
    : 'create_quiz';

  let nextQuestions = [...prevQuestions];
  let added = 0;
  let updated = 0;
  let removed = 0;

  if (action === 'remove_questions') {
    const toRemove = new Set(
      (incomingBundle.removeIndexes || [])
        .map((n) => Number(n) - 1)
        .filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < prevQuestions.length)
    );
    nextQuestions = prevQuestions.filter((_, idx) => !toRemove.has(idx));
    removed = prevQuestions.length - nextQuestions.length;
  } else if (action === 'append_questions') {
    const toAdd = normalizeQuizQuestions(incomingBundle.questions || [], `append-${Date.now()}`);
    nextQuestions = [...prevQuestions, ...toAdd];
    added = toAdd.length;
  } else if (action === 'update_questions' && prevQuestions.length > 0) {
    (incomingBundle.questions || []).forEach((incomingQ, idx) => {
      const targetPos =
        Number.isInteger(incomingQ.targetIndex) && incomingQ.targetIndex >= 1
          ? incomingQ.targetIndex - 1
          : idx;

      const cleanQ = { ...incomingQ };
      delete cleanQ.targetIndex;

      if (targetPos >= 0 && targetPos < nextQuestions.length) {
        const prev = nextQuestions[targetPos];
        nextQuestions[targetPos] = {
          ...prev,
          ...cleanQ,
          image_url: cleanQ.image_url || prev.image_url || undefined,
          image_bg_color: cleanQ.image_bg_color || prev.image_bg_color || undefined,
        };
        updated += 1;
      } else {
        nextQuestions.push(cleanQ);
        added += 1;
      }
    });
  } else {
    // create_quiz ou replace_quiz
    nextQuestions = (incomingBundle.questions || []).map((q) => {
      const cleanQ = { ...q };
      delete cleanQ.targetIndex;
      return cleanQ;
    });
    added = nextQuestions.length;
  }

  const nextIntro =
    incomingBundle.intro_text ||
    existingQuizData?.intro_text ||
    (incomingBundle.title ? `Quiz pedagógico sobre ${incomingBundle.title}.` : '');

  return {
    nextQuizData: {
      ...(existingQuizData || {}),
      intro_text: nextIntro,
      questions: nextQuestions,
    },
    summary: {
      added,
      updated,
      removed,
      total: nextQuestions.length,
    },
  };
}

/**
 * Formata um quizData em texto legível com gabarito (compatível com tab.content e botão Copiar).
 */
export function formatQuizPlainText(quizData, title = 'Quiz') {
  if (!quizData || !Array.isArray(quizData.questions) || quizData.questions.length === 0) {
    return '';
  }

  const letters = ['a', 'b', 'c', 'd', 'e'];
  let formattedOutput = `${quizData.intro_text || `Aqui está um quiz sobre ${title}!`}\n\n`;
  let gabaritoOutput = `\n### Gabarito\n`;

  quizData.questions.forEach((q, index) => {
    const optionsToDisplay =
      Array.isArray(q.ordered_options) && q.ordered_options.length > 0
        ? q.ordered_options.slice(0, 5)
        : buildDeterministicShuffledOptions(q.correct_answer, q.distractors || [], `fmt-${index}`);

    formattedOutput += `${index + 1}. ${String(q.statement || '').replace(/^\d+[.)]\s*/, '')}\n`;
    optionsToDisplay.forEach((opt, idx) => {
      const letter = letters[idx] || String(idx + 1);
      formattedOutput += `${letter}) ${opt}\n`;
      if (opt === q.correct_answer) {
        gabaritoOutput += `${index + 1}. ${letter}) ${opt}\n`;
      }
    });
    formattedOutput += `\n`;
  });

  return (formattedOutput + gabaritoOutput).trim();
}

/**
 * Monta o bloco de instruções e contexto do Estúdio de Quiz para o system prompt do Drácker.
 */
export function buildChatQuizBridgePrompt({
  existingQuizTab = null,
  enableQuizCreation = true,
} = {}) {
  const existingQuestions = Array.isArray(existingQuizTab?.quizData?.questions)
    ? existingQuizTab.quizData.questions
    : [];

  const diffLabels = { easy: 'Fácil', medium: 'Médio', hard: 'Difícil' };

  const quizSummary =
    existingQuestions.length > 0
      ? [
          `  Título: "${existingQuizTab?.title || 'Quiz'}" (${existingQuestions.length} questão(ões))`,
          ...existingQuestions.slice(0, 15).map((q, idx) => {
            const diff = diffLabels[q.difficulty] || 'Médio';
            const stmt = String(q.statement || '').replace(/\s+/g, ' ').trim().slice(0, 110);
            return `  ${idx + 1}. [${diff}] ${stmt}${stmt.length >= 110 ? '...' : ''} | Gabarito: ${String(q.correct_answer || '').slice(0, 55)}`;
          }),
          existingQuestions.length > 15
            ? `  ... (+${existingQuestions.length - 15} questão(ões) adicionais no Estúdio de Quiz)`
            : null,
        ]
          .filter(Boolean)
          .join('\n')
      : '  (Nenhum Quiz salvo ainda vinculado a esta conversa.)';

  if (!enableQuizCreation) {
    return `
QUIZ ATUAL NO ESTÚDIO DE QUIZ (${existingQuestions.length} questão(ões)):
${quizSummary}

CRIAÇÃO DE QUIZ NO MODO VOZ:
- Se docente pedir para criar ou ajustar um quiz falando por voz, combine o tema, a turma e a quantidade de questões em voz natural e avise que basta clicar no botão "Gerar Quiz" na barra do chat para montar o quiz interativo.
- NUNCA fale nem escreva blocos técnicos como [[QUIZ_CREATE]] em voz ao vivo.`;
  }

  return `
INTEGRAÇÃO DIRETA COM O ESTÚDIO DE QUIZ & AVALIAÇÕES:
Você pode CRIAR e EDITAR Quizzes completos diretamente aqui no chat! A interface lê automaticamente um bloco especial ao final da sua mensagem e exibe uma prévia interativa organizada com gabarito ocultável, cópia rápida e botões para salvar ou abrir direto no Estúdio de Quiz (impressão A4, modo jogo interativo, editor visual e envio para a Roleta).

QUIZ ATUAL NO ESTÚDIO DE QUIZ (${existingQuestions.length} questão(ões)):
${quizSummary}

QUANDO EMITIR UM QUIZ NO CHAT:
- Sempre que docente pedir para criar um quiz, montar uma prova/avaliação de múltipla escolha, transformar a história ou aula em questões, ou pedir alterações no quiz atual (ex.: "troque a questão 3", "deixe a 2 mais fácil", "adicione mais 3 questões difíceis", "remova a questão 5", "adapte para o 5º ano").
- Se faltar o tema/assunto e não houver contexto prévio na conversa, faça apenas 1 pergunta objetiva. Se já houver tema (na mensagem ou no histórico), CRIE o quiz imediatamente sem burocracia!
- Se docente não informar a quantidade de questões, crie por padrão 5 questões bem distribuídas (2 fáceis, 2 médias, 1 difícil). Se pedir até 10 questões, crie todas diretamente no bloco; se pedir 15 ou 20 questões, você pode criar uma primeira leva ou orientar que também existe o botão "Gerar Quiz" abaixo para gerar até 20 questões em um clique.
- Escreva primeiro uma resposta breve e acolhedora resumindo o quiz criado (ou o ajuste feito) — NÃO precisa reescrever todas as perguntas e alternativas no texto corrido fora do bloco, pois a prévia visual interativa já exibe tudo de forma limpa! Ao final da resposta em linha própria, inclua o bloco exato:
[[QUIZ_CREATE]]
{"action":"create_quiz","title":"Título curto do Quiz","intro_text":"Breve instrução acolhedora para o cabeçalho da atividade.","questions":[{"statement":"Enunciado claro da questão sem número na frente","correct_answer":"Alternativa correta","distractors":["Distrator plausível 1","Distrator plausível 2","Distrator plausível 3"],"difficulty":"easy"}]}
[[/QUIZ_CREATE]]

REGRAS DO BLOCO [[QUIZ_CREATE]]:
- "action" deve ser:
  • "create_quiz" para criar um quiz novo;
  • "replace_quiz" para refazer o quiz atual por completo;
  • "append_questions" para adicionar novas questões ao quiz existente (envie apenas as novas questões em "questions");
  • "update_questions" para alterar uma ou mais questões específicas do quiz atual (inclua "index": número 1-based da questão dentro de cada objeto em "questions", com a questão completa já atualizada);
  • "remove_questions" para excluir questões do quiz atual (envie "removeIndexes": [3, 5] com os números 1-based das questões a remover).
- Cada questão deve ter: "statement" (sem numeração inicial), "correct_answer", "distractors" (array com 3 ou 4 alternativas incorretas plausíveis e distintas da correta) e "difficulty" exatamente "easy", "medium" ou "hard".
- Em matemática, prefira texto limpo e legível (ex: 1/2, x², 3 × 4); evite aspas duplas (") dentro dos valores JSON (use aspas simples se necessário).
- NUNCA explique ou mencione a sintaxe [[QUIZ_CREATE]] ao usuário; ela é convertida automaticamente em um painel visual interativo.`;
}
