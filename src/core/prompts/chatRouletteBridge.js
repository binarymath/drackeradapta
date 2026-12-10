/**
 * chatRouletteBridge.js – Ponte estruturada bidirecional entre o Chat do Drácker e a Roleta Pedagógica
 *
 * Permite que o Drácker:
 *  - Conheça o banco atual de perguntas da Roleta vinculado à conversa (ou mais recente no projeto)
 *  - Crie perguntas graduadas ("Fácil" / "Média" / "Difícil"), adicione, edite ou remova itens direto pelo chat
 *  - Emita blocos invisíveis `[[ROULETTE_CREATE]]...[[/ROULETTE_CREATE]]` que o ChatDracker renderiza
 *    como prévia interativa (<ChatRoulettePreview />) com seleção de turma e envio em 1 clique para a Roleta
 */

import { safeJSONParse } from '../../utils/jsonUtils';
import {
  normalizeRouletteQuestion,
  normalizeRouletteQuestions,
} from '../usecases/generateRouletteActivity';

const ROULETTE_BLOCK_REGEX = /\[\[ROULETTE_CREATE\]\]([\s\S]*?)\[\[\/ROULETTE_CREATE\]\]/gi;
const PARTIAL_ROULETTE_BLOCK_REGEX = /\[\[ROULETTE_CREATE\]\][\s\S]*$/gi;

const VALID_ACTIONS = new Set([
  'create_roulette',
  'replace_roulette',
  'append_questions',
  'update_questions',
  'remove_questions',
]);

/**
 * Remove blocos [[ROULETTE_CREATE]]...[[/ROULETTE_CREATE]] de qualquer texto (TTS, cópia, histórico).
 */
export function stripRouletteBlocks(text = '') {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(ROULETTE_BLOCK_REGEX, '')
    .replace(PARTIAL_ROULETTE_BLOCK_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Serializa um rouletteBundle no formato [[ROULETTE_CREATE]]...[[/ROULETTE_CREATE]]
 * para persistência no histórico do chat.
 */
export function serializeRouletteBlock(rouletteBundle) {
  if (!rouletteBundle || typeof rouletteBundle !== 'object') return '';

  const action = VALID_ACTIONS.has(rouletteBundle.action)
    ? rouletteBundle.action
    : 'create_roulette';

  const payload = {
    action,
    ...(rouletteBundle.title ? { title: rouletteBundle.title } : {}),
    ...(rouletteBundle.topic ? { topic: rouletteBundle.topic } : {}),
    ...(rouletteBundle.format ? { format: rouletteBundle.format } : {}),
  };

  if (action === 'remove_questions') {
    const removeIndexes = Array.isArray(rouletteBundle.removeIndexes)
      ? rouletteBundle.removeIndexes
          .map((n) => Number(n))
          .filter((n) => Number.isInteger(n) && n >= 1)
      : [];
    if (removeIndexes.length === 0) return '';
    payload.removeIndexes = removeIndexes;
  } else {
    const questions = Array.isArray(rouletteBundle.questions) ? rouletteBundle.questions : [];
    if (questions.length === 0) return '';
    payload.questions = questions.map((q) => ({
      ...(Number.isInteger(q.targetIndex) && q.targetIndex >= 1 ? { index: q.targetIndex } : {}),
      id: q.id,
      question: q.question,
      answer: q.answer || '',
      difficulty: q.difficulty || 'Média',
      ...(Array.isArray(q.options) && q.options.length >= 2 ? { options: q.options } : {}),
      ...(q.isDiscursive !== undefined ? { isDiscursive: q.isDiscursive } : {}),
      ...(q.imageUrl ? { imageUrl: q.imageUrl } : {}),
      ...(q.imageBgColor && q.imageBgColor !== 'transparent' ? { imageBgColor: q.imageBgColor } : {}),
    }));
  }

  return `[[ROULETTE_CREATE]]\n${JSON.stringify(payload)}\n[[/ROULETTE_CREATE]]`;
}

/**
 * Substitui (ou anexa) o bloco [[ROULETTE_CREATE]] em uma mensagem já salva no chat.
 */
export function replaceRouletteBlockInMessage(rawText = '', updatedBundle) {
  const visible = stripRouletteBlocks(rawText);
  const serialized = serializeRouletteBlock(updatedBundle);
  if (!serialized) return visible;
  return visible ? `${visible}\n\n${serialized}` : serialized;
}

/**
 * Extrai e normaliza o payload estruturado da Roleta a partir de uma resposta do Drácker.
 */
export function extractRoulettePayloadFromMessage(rawText = '', messageKey = 'msg') {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', rouletteBundle: null };
  }

  let matchedInner = null;
  const regex = new RegExp(ROULETTE_BLOCK_REGEX.source, 'gi');
  let match;
  while ((match = regex.exec(rawText)) !== null) {
    matchedInner = match[1];
  }

  const cleanText = stripRouletteBlocks(rawText);
  if (!matchedInner) {
    return { cleanText, rouletteBundle: null };
  }

  const cleanedJsonText = matchedInner
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = safeJSONParse(cleanedJsonText);
  if (!parsed || typeof parsed !== 'object') {
    return { cleanText, rouletteBundle: null };
  }

  const rawAction = String(parsed.action || '').trim().toLowerCase();
  const action = VALID_ACTIONS.has(rawAction) ? rawAction : 'create_roulette';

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
      return { cleanText, rouletteBundle: null };
    }

    return {
      cleanText,
      rouletteBundle: {
        action: 'remove_questions',
        title: String(parsed.title || parsed.titulo || '').trim().slice(0, 70),
        topic: String(parsed.topic || parsed.tema || '').trim().slice(0, 60),
        format: 'oral',
        questions: [],
        removeIndexes,
      },
    };
  }

  let rawItems = [];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (Array.isArray(parsed.questions)) {
    rawItems = parsed.questions;
  } else if (Array.isArray(parsed.perguntas)) {
    rawItems = parsed.perguntas;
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
    return { cleanText, rouletteBundle: null };
  }

  const questions = rawItems.slice(0, 20).map((raw, idx) => {
    const normalized = normalizeRouletteQuestion(raw, idx, `chat-${messageKey}`);
    const rawIdx = raw?.index ?? raw?.targetIndex ?? raw?.number ?? raw?.numero;
    const parsedIdx = Number(rawIdx);
    if (action === 'update_questions' && Number.isInteger(parsedIdx) && parsedIdx >= 1) {
      return { ...normalized, targetIndex: parsedIdx };
    }
    return normalized;
  });

  const hasOptions = questions.some((q) => Array.isArray(q.options) && q.options.length >= 2);
  const topic = String(parsed.topic || parsed.tema || '').trim().slice(0, 60);
  const title = String(
    parsed.title || parsed.titulo || (topic ? `Roleta: ${topic}` : '')
  )
    .trim()
    .slice(0, 70);

  return {
    cleanText,
    rouletteBundle: {
      action,
      title,
      topic,
      format: parsed.format === 'multiple_choice' || hasOptions ? 'multiple_choice' : 'oral',
      questions,
      removeIndexes: [],
    },
  };
}

/**
 * Mescla um rouletteBundle vindo do Chat nas perguntas de uma aba de Roleta existente,
 * preservando imageUrl, optionImages, isActive e questionNumber em edições pontuais.
 */
export function mergeRoulettePayload(existingQuestions = [], incomingBundle = null) {
  const prevQuestions = Array.isArray(existingQuestions)
    ? existingQuestions.map((q) => ({ ...q }))
    : [];

  if (!incomingBundle || typeof incomingBundle !== 'object') {
    return {
      nextQuestions: prevQuestions,
      summary: { added: 0, updated: 0, removed: 0, total: prevQuestions.length },
    };
  }

  const action = VALID_ACTIONS.has(incomingBundle.action)
    ? incomingBundle.action
    : 'create_roulette';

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
    const toAdd = normalizeRouletteQuestions(
      incomingBundle.questions || [],
      `append-r-${Date.now()}`
    );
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
          id: prev.id || cleanQ.id,
          imageUrl: cleanQ.imageUrl || prev.imageUrl || undefined,
          imageBgColor: cleanQ.imageBgColor || prev.imageBgColor || undefined,
          optionImages: cleanQ.optionImages || prev.optionImages || undefined,
          isActive: prev.isActive !== undefined ? prev.isActive : true,
          active: prev.active !== undefined ? prev.active : true,
          ...(prev.questionNumber !== undefined ? { questionNumber: prev.questionNumber } : {}),
        };
        updated += 1;
      } else {
        nextQuestions.push(cleanQ);
        added += 1;
      }
    });
  } else {
    // create_roulette ou replace_roulette
    nextQuestions = (incomingBundle.questions || []).map((q, idx) => {
      const cleanQ = { ...q };
      delete cleanQ.targetIndex;
      return {
        ...cleanQ,
        id: cleanQ.id || `roulette-chat-${Date.now()}-${idx}`,
        active: true,
        isActive: true,
      };
    });
    added = nextQuestions.length;
  }

  return {
    nextQuestions,
    summary: {
      added,
      updated,
      removed,
      total: nextQuestions.length,
    },
  };
}

/**
 * Formata perguntas da Roleta em texto limpo numerado com dificuldade e gabarito (botão Copiar).
 */
export function formatRoulettePlainText(questions = [], title = 'Roleta Pedagógica') {
  if (!Array.isArray(questions) || questions.length === 0) return '';

  const letters = ['A', 'B', 'C', 'D', 'E'];
  let output = `${title}\n\n`;

  questions.forEach((q, idx) => {
    const diff = q.difficulty || 'Média';
    const stmt = String(q.question || '').replace(/^\d+[.)]\s*/, '').trim();
    output += `${idx + 1}. [${diff}] ${stmt}\n`;
    if (Array.isArray(q.options) && q.options.length > 0) {
      q.options.forEach((opt, oi) => {
        output += `   ${letters[oi] || oi + 1}) ${opt}\n`;
      });
    }
    if (q.answer) {
      output += `   Resposta esperada: ${q.answer}\n`;
    }
    output += '\n';
  });

  return output.trim();
}

/**
 * Monta o bloco de instruções e contexto da Roleta Pedagógica para o system prompt do Drácker.
 */
export function buildChatRouletteBridgePrompt({
  existingRouletteTab = null,
  classes = [],
  selectedClassId = '',
  enableRouletteCreation = true,
} = {}) {
  const existingQuestions = Array.isArray(existingRouletteTab?.questions)
    ? existingRouletteTab.questions
    : [];

  const linkedClass =
    (classes || []).find(
      (c) => String(c.id) === String(existingRouletteTab?.classId || selectedClassId)
    ) || null;

  const rouletteSummary =
    existingQuestions.length > 0
      ? [
          `  Título/Tema: "${existingRouletteTab?.title || existingRouletteTab?.topic || 'Roleta'}" (${existingQuestions.length} pergunta(s))${linkedClass ? ` • Turma: "${linkedClass.name}"` : ''}`,
          ...existingQuestions.slice(0, 15).map((q, idx) => {
            const diff = q.difficulty || 'Média';
            const stmt = String(q.question || '').replace(/\s+/g, ' ').trim().slice(0, 105);
            const ans = String(q.answer || '').replace(/\s+/g, ' ').trim().slice(0, 55);
            const optTag = Array.isArray(q.options) && q.options.length >= 2 ? ' [A-D]' : '';
            return `  ${idx + 1}. [${diff}]${optTag} ${stmt}${stmt.length >= 105 ? '...' : ''}${ans ? ` | Resp.: ${ans}` : ''}`;
          }),
          existingQuestions.length > 15
            ? `  ... (+${existingQuestions.length - 15} pergunta(s) adicionais na aba da Roleta)`
            : null,
        ]
          .filter(Boolean)
          .join('\n')
      : '  (Nenhuma Roleta salva ainda vinculada a esta conversa.)';

  if (!enableRouletteCreation) {
    return `
ROLETA PEDAGÓGICA ATUAL (${existingQuestions.length} pergunta(s)):
${rouletteSummary}

CRIAÇÃO DE ROLETA NO MODO VOZ:
- Se docente pedir para criar ou ajustar perguntas da Roleta falando por voz, combine o tema, a turma e o foco das perguntas em voz natural e avise que basta clicar no botão "Gerar Roleta" na barra do chat para montar o banco completo.
- NUNCA fale nem escreva blocos técnicos como [[ROULETTE_CREATE]] em voz ao vivo.`;
  }

  return `
INTEGRAÇÃO DIRETA COM A ROLETA PEDAGÓGICA:
Você pode CRIAR e EDITAR bancos de perguntas da Roleta Pedagógica diretamente aqui no chat! A interface lê automaticamente um bloco especial ao final da sua mensagem e exibe uma prévia interativa com filtro por dificuldade, seletor de turma, visualização das respostas esperadas e envio em 1 clique para a Roleta.

ROLETA PEDAGÓGICA ATUAL (${existingQuestions.length} pergunta(s)):
${rouletteSummary}

QUANDO EMITIR PERGUNTAS DA ROLETA NO CHAT:
- Sempre que docente pedir para criar perguntas para a roleta, montar uma dinâmica de sorteio em sala, transformar a história/aula/quiz em perguntas da roleta, ou ajustar o banco atual da roleta (ex.: "adicione mais 5 perguntas difíceis para a roleta", "troque a pergunta 3", "remova a pergunta 4", "coloque alternativas A-D na roleta").
- Se faltar o tema/assunto e não houver contexto prévio na conversa, faça apenas 1 pergunta objetiva. Se já houver tema (na mensagem ou no histórico), CRIE as perguntas imediatamente sem burocracia!
- Se docente não informar a quantidade, crie por padrão 10 perguntas graduadas (4 "Fácil", 3 "Média", 3 "Difícil"). Se pedir até 15 perguntas, crie diretamente no bloco; para bancos completos de 20 perguntas com 1 clique, também existe o botão "Gerar Roleta" na barra do chat.
- Por padrão, formule perguntas ORAIS / de resposta aberta curtas e envolventes para dinâmicas em sala (sem alternativas). Só inclua "distractors" (3 opções incorretas) ou "options" quando docente pedir explicitamente múltipla escolha / alternativas A-D na roleta.
- Escreva primeiro uma resposta breve e acolhedora resumindo o banco criado (ou o ajuste feito) — NÃO precisa listar todas as perguntas no texto corrido fora do bloco, pois a prévia visual interativa já exibe tudo organizado! Ao final da resposta em linha própria, inclua o bloco exato:
[[ROULETTE_CREATE]]
{"action":"create_roulette","title":"Roleta: Tema Curto","topic":"Tema Curto","format":"oral","questions":[{"question":"Pergunta oral curta e instigante sem número na frente?","answer":"Resposta esperada clara e concisa","difficulty":"Fácil"}]}
[[/ROULETTE_CREATE]]

REGRAS DO BLOCO [[ROULETTE_CREATE]]:
- "action" deve ser:
  • "create_roulette" para criar um banco novo de perguntas da Roleta;
  • "replace_roulette" para refazer o banco atual da Roleta por completo;
  • "append_questions" para adicionar novas perguntas ao final do banco atual (envie apenas as novas em "questions");
  • "update_questions" para alterar perguntas específicas do banco atual (inclua "index": número 1-based dentro de cada objeto em "questions", com a pergunta completa atualizada);
  • "remove_questions" para remover perguntas do banco atual (envie "removeIndexes": [3, 5] com os números 1-based).
- Cada pergunta deve ter: "question" (sem numeração inicial), "answer" (resposta esperada concisa) e "difficulty" EXATAMENTE "Fácil", "Média" ou "Difícil".
- Se docente pedir alternativas na roleta, use "format":"multiple_choice" e adicione "distractors":["Errada 1","Errada 2","Errada 3"] em cada questão.
- Em matemática, use vírgula para decimais (ex: 1,5) e texto limpo legível (ex: 1/2, x², 3 × 4); evite aspas duplas (") dentro dos valores JSON.
- NUNCA explique ou mencione a sintaxe [[ROULETTE_CREATE]] ao usuário; ela é convertida automaticamente em um painel visual interativo.`;
}
