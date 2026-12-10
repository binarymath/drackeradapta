/**
 * Casos de uso de IA para o Criador de Cards Colecionáveis.
 * Integra com o roteador inteligente:
 *  - trading_card_deck  -> gemini-4-hydrogen
 *  - trading_card_full  -> gemini-3.8-flash
 *  - trading_card_field -> gemini-3.5-flash-lite
 */

import {
  buildSingleCardPrompt,
  buildDeckCardsPrompt,
  buildCardFieldPrompt,
} from '../prompts/tradingCardPrompt';
import { safeJSONParse } from '../../utils/jsonUtils';

export const DEFAULT_TRADING_CARD_TEMPLATE = {
  title: 'Card Pedagógico',
  hp: '100',
  hideHp: false,
  hpSize: 16,
  outerBorderColor: '#374151',
  innerBorderColor: '#9ca3af',
  cardBgColor: '#e5e7eb',
  innerBgColor: '#ffffff',
  footerBgColor: '#f3f4f6',
  titleColor: '#111827',
  textColor: '#1f2937',
  hpBgColor: '#ffffff',
  hpTextColor: '#dc2626',
  fontFamily: 'sans-serif',
  titleSize: 20,
  skillNameSize: 13,
  skillValSize: 14,
  skillDescSize: 10,
  footerDescSize: 10,
  titleAlign: 'left',
  skillDescAlign: 'left',
  footerDescAlign: 'center',
  imageUrl: '',
  imageHeight: 160,
  imageFit: 'cover',
  imageMarginTop: 0,
  hideImage: false,
  skills: [{ name: '', desc: '', val: '' }],
  description: '',
};

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function sanitizeHex(value, fallback) {
  const str = String(value || '').trim();
  return HEX_COLOR_RE.test(str) ? str : fallback;
}

function normalizeSkill(rawSkill, idx = 0) {
  if (!rawSkill || typeof rawSkill !== 'object') {
    return { name: `Habilidade ${idx + 1}`, val: '20', desc: '' };
  }
  return {
    name: String(rawSkill.name || rawSkill.nome || `Habilidade ${idx + 1}`).trim().slice(0, 40),
    val: String(rawSkill.val ?? rawSkill.valor ?? rawSkill.damage ?? '').trim().slice(0, 14),
    desc: String(rawSkill.desc || rawSkill.descricao || rawSkill.description || '').trim().slice(0, 180),
  };
}

function normalizePalette(rawColors) {
  if (!rawColors || typeof rawColors !== 'object') return null;
  const hasAnyValid = Object.values(rawColors).some((v) => HEX_COLOR_RE.test(String(v || '').trim()));
  if (!hasAnyValid) return null;
  return {
    outerBorderColor: sanitizeHex(rawColors.outerBorderColor, '#374151'),
    innerBorderColor: sanitizeHex(rawColors.innerBorderColor, '#9ca3af'),
    cardBgColor: sanitizeHex(rawColors.cardBgColor, '#e5e7eb'),
    innerBgColor: sanitizeHex(rawColors.innerBgColor, '#ffffff'),
    footerBgColor: sanitizeHex(rawColors.footerBgColor, '#f3f4f6'),
    titleColor: sanitizeHex(rawColors.titleColor, '#111827'),
    textColor: sanitizeHex(rawColors.textColor, '#1f2937'),
    hpTextColor: sanitizeHex(rawColors.hpTextColor, '#dc2626'),
  };
}

export function normalizeCardObject(raw, fallbackTopic = '', expectedSkills = 2) {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const rawSkills = Array.isArray(obj.skills)
    ? obj.skills
    : Array.isArray(obj.habilidades)
      ? obj.habilidades
      : [];

  const skills =
    rawSkills.length > 0
      ? rawSkills.slice(0, 9).map((s, idx) => normalizeSkill(s, idx))
      : Array.from({ length: Math.max(1, Math.min(4, expectedSkills)) }, (_, idx) => ({
          name: `Habilidade ${idx + 1}`,
          val: `${(idx + 1) * 20}`,
          desc: `Aplica o conceito de ${fallbackTopic || 'aula'} em desafio prático.`,
        }));

  const hpDigits = String(obj.hp ?? '100').replace(/[^\d]/g, '');

  // Aceita tanto cores em suggestedColors quanto no nível raiz do objeto
  const directColors = {
    outerBorderColor: obj.outerBorderColor,
    innerBorderColor: obj.innerBorderColor,
    cardBgColor: obj.cardBgColor,
    innerBgColor: obj.innerBgColor,
    footerBgColor: obj.footerBgColor,
    titleColor: obj.titleColor,
    textColor: obj.textColor,
    hpTextColor: obj.hpTextColor,
  };

  return {
    id: obj.id ? String(obj.id) : undefined,
    title: String(obj.title || obj.titulo || obj.nome || fallbackTopic || 'Card Pedagógico')
      .trim()
      .slice(0, 48),
    hp: hpDigits || '100',
    skills,
    description: String(obj.description || obj.descricao || obj.rodape || '').trim().slice(0, 200),
    imagePrompt: String(obj.imagePrompt || obj.prompt_imagem || '').trim(),
    imageUrl: typeof obj.imageUrl === 'string' ? obj.imageUrl : '',
    suggestedColors: normalizePalette(obj.suggestedColors || obj.colors || obj.paleta || directColors),
  };
}

/**
 * Monta um objeto de Trading Card pronto para renderização no <TradingCard /> e persistência no TradingCardMaker.
 */
export function buildFullTradingCard(normalizedCard, baseOverrides = {}) {
  const normalized = normalizeCardObject(normalizedCard, baseOverrides.title || '');
  const palette = normalized.suggestedColors || {};
  return {
    ...DEFAULT_TRADING_CARD_TEMPLATE,
    ...baseOverrides,
    ...palette,
    id: normalized.id || baseOverrides.id || `card-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    title: normalized.title || baseOverrides.title || DEFAULT_TRADING_CARD_TEMPLATE.title,
    hp: normalized.hp || baseOverrides.hp || DEFAULT_TRADING_CARD_TEMPLATE.hp,
    skills: normalized.skills?.length ? normalized.skills : (baseOverrides.skills || DEFAULT_TRADING_CARD_TEMPLATE.skills),
    description: normalized.description || baseOverrides.description || '',
    imageUrl: normalized.imageUrl || baseOverrides.imageUrl || '',
    imagePrompt: normalized.imagePrompt || baseOverrides.imagePrompt || '',
  };
}

/**
 * Gera 1 card colecionável completo (nome/chamada, HP, habilidades, rodapé, prompt visual e paleta opcional).
 */
export async function generateSingleTradingCard({
  geminiService,
  model,
  topic,
  details = '',
  gradeLevel,
  cardStyle = 'rpg',
  skillCount = 2,
  includePalette = true,
}) {
  if (!geminiService) {
    throw new Error('Serviço Gemini não inicializado. Verifique sua Chave de API.');
  }

  const prompt = buildSingleCardPrompt({
    topic,
    details,
    gradeLevel,
    cardStyle,
    skillCount,
    includePalette,
  });

  const rawText = await geminiService.generateText(prompt, {
    model,
    taskType: 'trading_card_full',
    temperature: 0.75,
    maxOutputTokens: 2048,
    responseMimeType: 'application/json',
  });

  const parsed = safeJSONParse(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('A IA não retornou um formato válido para o card. Tente novamente.');
  }

  const targetObj = Array.isArray(parsed) ? parsed[0] : parsed.card || parsed;
  return normalizeCardObject(targetObj, topic, skillCount);
}

/**
 * Gera um baralho completo (4 ou 8 cards) balanceado e variado com gemini-4-hydrogen.
 */
export async function generateTradingCardDeck({
  geminiService,
  model,
  topic,
  details = '',
  gradeLevel,
  cardStyle = 'rpg',
  cardCount = 4,
  skillCount = 2,
  includePalette = true,
}) {
  if (!geminiService) {
    throw new Error('Serviço Gemini não inicializado. Verifique sua Chave de API.');
  }

  const safeCardCount = cardCount === 8 ? 8 : 4;
  const prompt = buildDeckCardsPrompt({
    topic,
    details,
    gradeLevel,
    cardStyle,
    cardCount: safeCardCount,
    skillCount,
    includePalette,
  });

  const rawText = await geminiService.generateText(prompt, {
    model,
    taskType: 'trading_card_deck',
    temperature: 0.75,
    maxOutputTokens: safeCardCount === 8 ? 6144 : 4096,
    responseMimeType: 'application/json',
  });

  const parsed = safeJSONParse(rawText);
  let list = [];
  if (Array.isArray(parsed)) {
    list = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const found = parsed.cards || parsed.baralho || parsed.data || Object.values(parsed).find(Array.isArray);
    if (Array.isArray(found)) list = found;
  }

  if (list.length === 0) {
    throw new Error('A IA não retornou cards válidos para o baralho. Tente novamente.');
  }

  return list
    .slice(0, safeCardCount)
    .map((item, idx) => normalizeCardObject(item, `${topic} #${idx + 1}`, skillCount));
}

/**
 * Gera ou aprimora apenas 1 campo específico do card (rápido via gemini-3.5-flash-lite).
 * fieldType: 'title_hook' | 'skills_all' | 'skill_single' | 'footer_text'
 */
export async function generateTradingCardField({
  geminiService,
  model,
  fieldType,
  currentCard,
  topic = '',
  details = '',
  gradeLevel,
  cardStyle = 'rpg',
  skillCount = 2,
  targetSkillIndex = null,
}) {
  if (!geminiService) {
    throw new Error('Serviço Gemini não inicializado. Verifique sua Chave de API.');
  }

  const prompt = buildCardFieldPrompt({
    fieldType,
    currentCard,
    topic,
    details,
    gradeLevel,
    cardStyle,
    skillCount,
    targetSkillIndex,
  });

  const rawText = await geminiService.generateText(prompt, {
    model,
    taskType: 'trading_card_field',
    temperature: 0.75,
    maxOutputTokens: 1024,
    responseMimeType: 'application/json',
  });

  const parsed = safeJSONParse(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Não foi possível interpretar a sugestão da IA. Tente novamente.');
  }

  if (fieldType === 'title_hook') {
    const hpDigits = String(parsed.hp ?? '').replace(/[^\d]/g, '');
    return {
      title: String(parsed.title || parsed.titulo || parsed.nome || '').trim().slice(0, 48),
      hp: hpDigits || undefined,
    };
  }

  if (fieldType === 'footer_text') {
    return {
      description: String(parsed.description || parsed.descricao || parsed.text || '').trim().slice(0, 200),
    };
  }

  if (fieldType === 'skill_single') {
    const rawSkill = Array.isArray(parsed) ? parsed[0] : parsed.skill || parsed;
    return {
      skill: normalizeSkill(rawSkill, targetSkillIndex ?? 0),
    };
  }

  // 'skills_all'
  const rawList = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.skills)
      ? parsed.skills
      : Array.isArray(parsed.habilidades)
        ? parsed.habilidades
        : Object.values(parsed).find(Array.isArray) || [];

  if (rawList.length === 0) {
    throw new Error('A IA não retornou habilidades válidas. Tente novamente.');
  }

  return {
    skills: rawList.slice(0, 9).map((s, idx) => normalizeSkill(s, idx)),
  };
}

/**
 * Converte o contexto recente de uma conversa com o Drácker em 1 card ou um baralho de 4 cards.
 * - 1 card -> taskType 'trading_card_full' (gemini-3.8-flash)
 * - 4 cards -> taskType 'trading_card_deck' (gemini-4-hydrogen)
 */
export async function generateTradingCardsFromChat({
  geminiService,
  model,
  messages = [],
  count = 1,
  gradeLevel = 'Ensino Fundamental',
  cardStyle = 'rpg',
  fallbackTopic = '',
}) {
  if (!geminiService) {
    throw new Error('Serviço Gemini não inicializado. Verifique sua Chave de API.');
  }

  const safeCount = count >= 4 ? 4 : 1;
  const recentTranscript = (messages || [])
    .slice(-12)
    .map((m) => {
      const speaker = m.role === 'user' ? 'Docente' : 'Drácker';
      const raw = String(m.parts?.[0]?.text || '')
        .replace(/\[\[CARD_CREATE\]\][\s\S]*?\[\[\/CARD_CREATE\]\]/gi, '')
        .replace(/\[\[QUIZ_CREATE\]\][\s\S]*?\[\[\/QUIZ_CREATE\]\]/gi, '')
        .replace(/\[\[ROULETTE_CREATE\]\][\s\S]*?\[\[\/ROULETTE_CREATE\]\]/gi, '')
        .replace(/\[\[ABRIR:[^\]]+\]\]/gi, '')
        .trim();
      if (!raw) return null;
      return `${speaker}: ${raw.slice(0, 650)}`;
    })
    .filter(Boolean)
    .join('\n\n');

  const baseContext = recentTranscript || `Tema principal da aula: ${fallbackTopic || 'Conteúdo Escolar'}`;

  const prompt = `Você é o Drácker, designer de jogos educativos e especialista pedagógico do Drácker Adapta.
Leia a conversa abaixo entre Docente e o Drácker e transforme os conceitos, personagens ou desafios debatidos em ${
    safeCount === 1
      ? 'EXATAMENTE 1 Card Colecionável Pedagógico completo'
      : `um BARALHO COLECIONÁVEL com EXATAMENTE ${safeCount} cards distintos e equilibrados`
  }.

CONVERSA DE REFERÊNCIA:
${baseContext}

NÍVEL ESCOLAR / REFERÊNCIA: ${gradeLevel}
ESTILO PREFERIDO: ${cardStyle === 'super_trunfo' ? 'Super Trunfo (Ficha Técnica)' : 'RPG Pedagógico (Poderes & Batalha)'}

REGRAS OBRIGATÓRIAS DE ESPAÇO (CARD 320x440px PARA IMPRESSÃO A4):
1. "title": Nome/Chamada marcante em Português do Brasil (máximo 28 caracteres).
2. "hp": Número inteiro de 60 a 220 como string (ex: "120").
3. "skills": Array com 2 habilidades didáticas ligadas diretamente ao conteúdo conversado:
   - "name": máximo 24 caracteres.
   - "val": valor/poder curto (máximo 8 caracteres, ex: "40", "+20", "9/10").
   - "desc": descrição clara e pedagógica (máximo 90 caracteres).
4. "description": Frase/curiosidade curta de rodapé (máximo 105 caracteres).
5. "imagePrompt": Prompt conciso em INGLÊS descrevendo a cena central para ilustração do card (sem texto na imagem).
6. "suggestedColors": Paleta harmônica em hexadecimal (#RRGGBB) com innerBgColor claro e textColor escuro.
7. NUNCA use cifrões ($) ou LaTeX; escreva fórmulas de forma limpa (ex: "1/2", "x²", "3 × 4").

RETORNE APENAS JSON VÁLIDO no formato:
{
  "deckTitle": "Título curto da coleção",
  "cards": [
    {
      "title": "Nome do Card",
      "hp": "120",
      "skills": [
        { "name": "Habilidade 1", "val": "40", "desc": "Efeito pedagógico curto." },
        { "name": "Habilidade 2", "val": "60", "desc": "Outro efeito pedagógico curto." }
      ],
      "description": "Curiosidade ou chamada curta para o rodapé.",
      "imagePrompt": "Clean vivid educational trading card illustration of ..., centered subject, no text",
      "suggestedColors": {
        "outerBorderColor": "#1e3a8a",
        "innerBorderColor": "#60a5fa",
        "cardBgColor": "#dbeafe",
        "innerBgColor": "#ffffff",
        "footerBgColor": "#eff6ff",
        "titleColor": "#0f172a",
        "textColor": "#1e293b",
        "hpTextColor": "#dc2626"
      }
    }
  ]
}`;

  const rawText = await geminiService.generateText(prompt, {
    model,
    taskType: safeCount >= 4 ? 'trading_card_deck' : 'trading_card_full',
    temperature: 0.72,
    maxOutputTokens: safeCount >= 4 ? 4096 : 2048,
    responseMimeType: 'application/json',
  });

  const parsed = safeJSONParse(rawText);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Não foi possível estruturar os cards a partir da conversa. Tente novamente.');
  }

  let rawCards = [];
  if (Array.isArray(parsed)) {
    rawCards = parsed;
  } else if (Array.isArray(parsed.cards)) {
    rawCards = parsed.cards;
  } else if (parsed.card && typeof parsed.card === 'object') {
    rawCards = [parsed.card];
  } else if (parsed.title || parsed.titulo) {
    rawCards = [parsed];
  }

  if (rawCards.length === 0) {
    throw new Error('Nenhum card válido foi gerado a partir da conversa.');
  }

  const baseTs = Date.now();
  const cards = rawCards.slice(0, safeCount).map((raw, idx) =>
    buildFullTradingCard(raw, {
      id: `chat-card-${baseTs}-${idx}`,
      title: fallbackTopic ? `${fallbackTopic}${safeCount > 1 ? ` #${idx + 1}` : ''}` : 'Card Pedagógico',
    })
  );

  return {
    action: cards.length > 1 ? 'create_deck' : 'create_one',
    deckTitle: String(parsed.deckTitle || fallbackTopic || cards[0]?.title || 'Cards do Drácker').trim().slice(0, 48),
    cards,
  };
}
