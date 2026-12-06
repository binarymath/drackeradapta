/**
 * chatCardBridge.js – Ponte estruturada bidirecional entre o Chat do Drácker e o Criador de Cards
 *
 * Permite que o Drácker:
 *  - Conheça os cards existentes na coleção atual do projeto
 *  - Crie 1 card, crie baralhos (4 ou 8 cards) ou atualize um card existente direto pela conversa
 *  - Emita blocos invisíveis `[[CARD_CREATE]]...[[/CARD_CREATE]]` que o ChatDracker renderiza
 *    como prévias reais de <TradingCard /> com ações em 1 clique (Gerar Arte IA, Salvar, Abrir no Editor, PNG)
 */

import { safeJSONParse } from '../../utils/jsonUtils';
import {
  DEFAULT_TRADING_CARD_TEMPLATE,
  normalizeCardObject,
  buildFullTradingCard,
} from '../usecases/generateTradingCardActivity';

const CARD_BLOCK_REGEX = /\[\[CARD_CREATE\]\]([\s\S]*?)\[\[\/CARD_CREATE\]\]/gi;
const PARTIAL_CARD_BLOCK_REGEX = /\[\[CARD_CREATE\]\][\s\S]*$/gi;

const normalizeTitleKey = (str) =>
  String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

/**
 * Remove blocos [[CARD_CREATE]]...[[/CARD_CREATE]] de qualquer texto (para TTS, cópia ou resumo).
 */
export function stripCardBlocks(text = '') {
  if (!text || typeof text !== 'string') return '';
  return text
    .replace(CARD_BLOCK_REGEX, '')
    .replace(PARTIAL_CARD_BLOCK_REGEX, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Serializa um cardBundle no formato [[CARD_CREATE]]...[[/CARD_CREATE]]
 * para persistir cards gerados pelo botão rápido ou atualizados com imagem IA dentro do histórico do chat.
 */
export function serializeCardBlock(cardBundle) {
  if (!cardBundle || !Array.isArray(cardBundle.cards) || cardBundle.cards.length === 0) {
    return '';
  }
  const payload = {
    action: cardBundle.action || (cardBundle.cards.length > 1 ? 'create_deck' : 'create_one'),
    ...(cardBundle.targetCardTitle ? { targetCardTitle: cardBundle.targetCardTitle } : {}),
    ...(cardBundle.deckTitle ? { deckTitle: cardBundle.deckTitle } : {}),
    cards: cardBundle.cards.map((c) => ({
      id: c.id,
      title: c.title,
      hp: c.hp,
      skills: c.skills,
      description: c.description,
      imagePrompt: c.imagePrompt || '',
      imageUrl: c.imageUrl || '',
      suggestedColors: {
        outerBorderColor: c.outerBorderColor || DEFAULT_TRADING_CARD_TEMPLATE.outerBorderColor,
        innerBorderColor: c.innerBorderColor || DEFAULT_TRADING_CARD_TEMPLATE.innerBorderColor,
        cardBgColor: c.cardBgColor || DEFAULT_TRADING_CARD_TEMPLATE.cardBgColor,
        innerBgColor: c.innerBgColor || DEFAULT_TRADING_CARD_TEMPLATE.innerBgColor,
        footerBgColor: c.footerBgColor || DEFAULT_TRADING_CARD_TEMPLATE.footerBgColor,
        titleColor: c.titleColor || DEFAULT_TRADING_CARD_TEMPLATE.titleColor,
        textColor: c.textColor || DEFAULT_TRADING_CARD_TEMPLATE.textColor,
        hpTextColor: c.hpTextColor || DEFAULT_TRADING_CARD_TEMPLATE.hpTextColor,
      },
    })),
  };

  return `[[CARD_CREATE]]\n${JSON.stringify(payload)}\n[[/CARD_CREATE]]`;
}

/**
 * Substitui (ou anexa) o bloco [[CARD_CREATE]] em uma mensagem já salva no chat,
 * preservando o texto conversacional visível do Drácker.
 */
export function replaceCardBlockInMessage(rawText = '', updatedBundle) {
  const visible = stripCardBlocks(rawText);
  const serialized = serializeCardBlock(updatedBundle);
  if (!serialized) return visible;
  return visible ? `${visible}\n\n${serialized}` : serialized;
}

/**
 * Extrai e normaliza o payload estruturado de cards de uma resposta do Drácker.
 * Usa `messageKey` para garantir IDs estáveis entre re-renderizações do React.
 */
export function extractCardPayloadsFromMessage(rawText = '', messageKey = 'msg') {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: '', cardBundle: null };
  }

  let matchedInner = null;
  const regex = new RegExp(CARD_BLOCK_REGEX.source, 'gi');
  let match;
  while ((match = regex.exec(rawText)) !== null) {
    matchedInner = match[1];
  }

  const cleanText = stripCardBlocks(rawText);
  if (!matchedInner) {
    return { cleanText, cardBundle: null };
  }

  const cleanedJsonText = matchedInner
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  const parsed = safeJSONParse(cleanedJsonText);
  if (!parsed || typeof parsed !== 'object') {
    return { cleanText, cardBundle: null };
  }

  let rawCards = [];
  if (Array.isArray(parsed)) {
    rawCards = parsed;
  } else if (Array.isArray(parsed.cards)) {
    rawCards = parsed.cards;
  } else if (parsed.card && typeof parsed.card === 'object') {
    rawCards = [parsed.card];
  } else if (parsed.title || parsed.titulo || parsed.nome) {
    rawCards = [parsed];
  }

  if (rawCards.length === 0) {
    return { cleanText, cardBundle: null };
  }

  const cards = rawCards.slice(0, 8).map((raw, idx) => {
    const normalized = normalizeCardObject(raw, parsed.deckTitle || `Card ${idx + 1}`, 2);
    const stableId = normalized.id || `chat-${messageKey}-card-${idx}`;
    return buildFullTradingCard(
      { ...normalized, id: stableId },
      { id: stableId }
    );
  });

  const action =
    parsed.action === 'update_card'
      ? 'update_card'
      : parsed.action === 'create_deck' || cards.length > 1
        ? 'create_deck'
        : 'create_one';

  return {
    cleanText,
    cardBundle: {
      action,
      targetCardTitle: parsed.targetCardTitle ? String(parsed.targetCardTitle).trim() : '',
      deckTitle: parsed.deckTitle ? String(parsed.deckTitle).trim() : '',
      cards,
    },
  };
}

/**
 * Mescla cards vindos do Chat na coleção existente do Criador de Cards,
 * preservando imagem e ajustes manuais ao atualizar um card existente.
 */
export function mergeCardIntoCollection(existingCards = [], incomingCards = [], options = {}) {
  const { action = 'create_one', targetCardTitle = '' } = options;
  const list = Array.isArray(existingCards) ? [...existingCards] : [];
  const incoming = Array.isArray(incomingCards) ? incomingCards : [];

  let updatedCount = 0;
  let addedCount = 0;
  let primaryCardId = null;
  let primaryImagePrompt = '';

  const targetNorm = normalizeTitleKey(targetCardTitle);

  incoming.forEach((rawIncoming, idx) => {
    const card = buildFullTradingCard(rawIncoming, {
      id: rawIncoming.id || `chat-card-${Date.now()}-${idx}`,
    });

    let matchIdx = list.findIndex((c) => c.id && c.id === card.id);
    if (matchIdx === -1 && action === 'update_card') {
      if (targetNorm) {
        matchIdx = list.findIndex((c) => normalizeTitleKey(c.title) === targetNorm);
      }
      if (matchIdx === -1 && card.title) {
        const incTitleNorm = normalizeTitleKey(card.title);
        matchIdx = list.findIndex((c) => normalizeTitleKey(c.title) === incTitleNorm);
      }
      if (matchIdx === -1 && list.length > 0 && incoming.length === 1) {
        matchIdx = list.length - 1;
      }
    }

    if (matchIdx !== -1) {
      const prev = list[matchIdx];
      const merged = {
        ...prev,
        ...card,
        id: prev.id,
        // Preserva imagem já existente se o patch não enviou uma nova imagem
        imageUrl: card.imageUrl || prev.imageUrl || '',
        imagePrompt: card.imagePrompt || prev.imagePrompt || '',
        imageHeight: prev.imageHeight ?? card.imageHeight,
        imageFit: prev.imageFit || card.imageFit,
        fontFamily: prev.fontFamily || card.fontFamily,
        titleSize: prev.titleSize ?? card.titleSize,
        skillNameSize: prev.skillNameSize ?? card.skillNameSize,
        skillValSize: prev.skillValSize ?? card.skillValSize,
        skillDescSize: prev.skillDescSize ?? card.skillDescSize,
        footerDescSize: prev.footerDescSize ?? card.footerDescSize,
      };
      list[matchIdx] = merged;
      updatedCount += 1;
      if (!primaryCardId) {
        primaryCardId = merged.id;
        primaryImagePrompt = merged.imagePrompt || '';
      }
    } else {
      list.push(card);
      addedCount += 1;
      if (!primaryCardId) {
        primaryCardId = card.id;
        primaryImagePrompt = card.imagePrompt || '';
      }
    }
  });

  return {
    nextCards: list,
    primaryCardId,
    primaryImagePrompt,
    updatedCount,
    addedCount,
  };
}

/**
 * Monta o bloco de instruções e contexto de Cards Colecionáveis para o system prompt do Drácker.
 */
export function buildChatCardBridgePrompt({
  existingCards = [],
  enableCardCreation = true,
} = {}) {
  const cardsSummary =
    existingCards.length > 0
      ? existingCards
          .slice(0, 10)
          .map((c, idx) => {
            const skillNames = (c.skills || [])
              .filter((s) => s?.name)
              .map((s) => `${s.name}${s.val ? ` (${s.val})` : ''}`)
              .join(', ');
            return `  ${idx + 1}. "${c.title || 'Sem título'}" | HP: ${c.hp || '100'}${skillNames ? ` | Habilidades: ${skillNames}` : ''}${c.imageUrl ? ' | [com arte]' : ' | [sem arte]'}`;
          })
          .join('\n')
      : '  (Nenhum card salvo ainda na coleção do Criador de Cards.)';

  if (!enableCardCreation) {
    return `
COLEÇÃO ATUAL NO CRIADOR DE CARDS (${existingCards.length} card(s)):
${cardsSummary}

CRIAÇÃO DE CARDS NO MODO VOZ:
- Se o professor pedir para criar ou ajustar cards falando por voz, combine o tema, nome, HP e habilidades em voz natural e avise que ele pode clicar no botão "Gerar Cards" na barra do chat para montar a carta visualmente.
- NUNCA fale nem escreva blocos técnicos como [[CARD_CREATE]] em voz ao vivo.`;
  }

  return `
INTEGRAÇÃO DIRETA COM O CRIADOR DE CARDS COLECIONÁVEIS:
Você pode CRIAR e EDITAR Trading Cards diretamente aqui no chat! A interface lê automaticamente um bloco especial ao final da sua mensagem e exibe o card pronto (visual real) com botões para gerar a arte IA, salvar na coleção, baixar PNG ou abrir no Criador de Cards.

COLEÇÃO ATUAL NO CRIADOR DE CARDS (${existingCards.length} card(s)):
${cardsSummary}

QUANDO EMITIR UM CARD NO CHAT:
- Sempre que o professor pedir para criar um card, montar um baralho (4 ou 8 cards), transformar a história/aula em cards, ou pedir alterações em um card já criado (ex.: mudar título, aumentar HP, trocar habilidades, ajustar texto do rodapé ou trocar a paleta de cores).
- Se faltar o tema/assunto e não houver contexto prévio na conversa, faça apenas 1 pergunta objetiva. Se já houver tema (na mensagem ou no histórico), CRIE o(s) card(s) imediatamente sem burocracia!
- Escreva primeiro uma resposta breve e simpática explicando o card (ou o ajuste feito) e, ao final da resposta em linha própria, inclua o bloco exato:
[[CARD_CREATE]]
{"action":"create_one","deckTitle":"Tema Curto","cards":[{"title":"Nome do Card (máx 28 chars)","hp":"120","skills":[{"name":"Habilidade 1 (máx 24 chars)","val":"40","desc":"Descrição pedagógica curta (máx 90 chars)."},{"name":"Habilidade 2","val":"60","desc":"Outra descrição curta (máx 90 chars)."}],"description":"Curiosidade ou chamada de rodapé (máx 105 chars).","imagePrompt":"Clean vivid educational trading card illustration of ..., centered subject, no text","suggestedColors":{"outerBorderColor":"#1e3a8a","innerBorderColor":"#60a5fa","cardBgColor":"#dbeafe","innerBgColor":"#ffffff","footerBgColor":"#eff6ff","titleColor":"#0f172a","textColor":"#1e293b","hpTextColor":"#dc2626"}}]}
[[/CARD_CREATE]]

REGRAS DO BLOCO [[CARD_CREATE]]:
- "action" deve ser:
  • "create_one" para 1 card novo;
  • "create_deck" para um baralho (4 ou 8 cards no array "cards", todos distintos e equilibrados);
  • "update_card" quando o professor pedir para editar/alterar um card já criado na conversa ou listado na coleção acima (informe "targetCardTitle" com o título original do card e envie o card completo já atualizado em "cards").
- Respeite rigorosamente os limites de texto (o card mede 320x440px): title <= 28 chars, skill.name <= 24 chars, skill.val <= 8 chars, skill.desc <= 90 chars, description <= 105 chars.
- "imagePrompt" SEMPRE em inglês, descrevendo cena clara e educativa sem texto na imagem.
- "suggestedColors" SEMPRE em hex #RRGGBB legível (innerBgColor claro e textColor escuro).
- NUNCA use cifrões ($) ou LaTeX dentro do JSON.
- NUNCA explique ou mencione a sintaxe [[CARD_CREATE]] ao usuário; ela é convertida automaticamente em um card visual interativo.`;
}
