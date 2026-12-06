/**
 * Prompts pedagógicos especializados para geração de textos, chamadas,
 * habilidades, cards completos e baralhos no Criador de Cards Colecionáveis.
 */

export const TRADING_CARD_STYLES = [
  {
    id: 'rpg',
    label: '⚔️ RPG Pedagógico (Poderes & Batalha)',
    guidance:
      'Estilo card de RPG educativo: nome épico ligado ao conteúdo escolar, HP equilibrado (60 a 200), habilidades com nomes criativos de ação/poder, valores de dano/força (ex: "30", "50+", "2x") e descrições que ensinam o conceito de forma divertida.',
  },
  {
    id: 'super_trunfo',
    label: '📊 Super Trunfo (Ficha Técnica)',
    guidance:
      'Estilo Super Trunfo didático: nome preciso do elemento/conceito, HP representando pontuação geral (50 a 100), habilidades representando atributos comparáveis reais (ex: "Velocidade", "Importância", "Tamanho", "Energia") com valores claros no campo val e explicação curta no desc.',
  },
  {
    id: 'quiz_challenge',
    label: '🎯 Desafio & Pergunta (Missão Card)',
    guidance:
      'Estilo card de desafio/quiz para sala de aula: nome chamativo do tema, HP como pontuação máxima do card, cada habilidade é um mini-desafio ou pergunta objetiva com pontuação em val (ex: "+10 pts", "+20 pts") e pista/critério no desc; rodapé com dica ou curiosidade-chave.',
  },
  {
    id: 'biography_concept',
    label: '📚 Conceito & Biografia Colecionável',
    guidance:
      'Estilo ficha colecionável de conhecimento: nome marcante do personagem, fenômeno ou conceito, HP como nível de relevância, habilidades destacando características essenciais ou feitos históricos com marcador curto em val (ex: "Nível 3", "Séc. XIX", "Essencial") e explicação clara em desc.',
  },
];

function getStyleGuidance(styleId) {
  return (
    TRADING_CARD_STYLES.find((s) => s.id === styleId)?.guidance ||
    TRADING_CARD_STYLES[0].guidance
  );
}

/**
 * Prompt para gerar 1 card completo (chamada/título, HP, habilidades, rodapé, prompt visual e paleta opcional).
 */
export function buildSingleCardPrompt({
  topic,
  details = '',
  gradeLevel = 'Ensino Fundamental I - 4º e 5º Ano (9 a 10 anos)',
  cardStyle = 'rpg',
  skillCount = 2,
  includePalette = true,
}) {
  const safeSkillCount = Math.max(1, Math.min(6, Number(skillCount) || 2));

  return `Você é um designer de jogos educativos e especialista pedagógico do sistema Drácker Adapta.
Crie 1 Card Colecionável Pedagógico completo, criativo e rigorosamente correto sobre o tema: "${topic}".
Nível/Faixa Etária dos alunos: ${gradeLevel}.
${details ? `Contexto / Instruções do professor: "${details}".` : ''}

ESTILO DO CARD:
${getStyleGuidance(cardStyle)}

REGRAS RIGOROSAS DE ESPAÇO (O CARD TEM 320x440px PARA IMPRESSÃO A4):
1. "title": Nome/Chamada forte e memorável do card (máximo 28 caracteres, em Português do Brasil).
2. "hp": Número inteiro de 50 a 250 como string (ex: "120").
3. "skills": Array com EXATAMENTE ${safeSkillCount} habilidades distintas. Cada habilidade deve ter:
   - "name": Nome curto e impactante (máximo 24 caracteres).
   - "val": Valor/poder/pontuação curto (máximo 8 caracteres, ex: "40", "+20", "3x", "9/10").
   - "desc": Descrição clara e didática do efeito ou conceito (máximo 95 caracteres, 1 a 2 linhas curtas).
4. "description": Texto/Chamada de rodapé — curiosidade marcante, frase de efeito ou síntese pedagógica (máximo 110 caracteres).
5. "imagePrompt": Prompt conciso em INGLÊS descrevendo a cena visual central do card (sem texto na imagem, ideal para ilustração de card).
6. NUNCA use LaTeX com cifrões ($); escreva matemática de forma limpa e legível (ex: "1/2", "x²", "3 × 4").
${
  includePalette
    ? `7. "suggestedColors": Paleta harmônica temática em hexadecimal (#RRGGBB) com alto contraste legível para texto escuro:
   - "outerBorderColor": cor principal forte da borda externa (ex: "#1e3a8a")
   - "innerBorderColor": cor secundária da borda interna (ex: "#60a5fa")
   - "cardBgColor": tom médio/claro harmonioso da moldura (ex: "#dbeafe")
   - "innerBgColor": fundo bem claro para excelente leitura dos textos (ex: "#f8fafc" ou "#ffffff")
   - "footerBgColor": tom suave para o rodapé (ex: "#eff6ff")
   - "titleColor": cor escura legível para o título (ex: "#0f172a")
   - "textColor": cor escura legível para os textos (ex: "#1e293b")
   - "hpTextColor": cor de destaque para o HP (ex: "#dc2626")`
    : ''
}

RETORNE APENAS UM OBJETO JSON VÁLIDO (sem markdown ou texto fora do JSON):
{
  "title": "Nome do Card",
  "hp": "120",
  "skills": [
    { "name": "Habilidade 1", "val": "40", "desc": "Descrição curta e pedagógica do efeito." }
  ],
  "description": "Curiosidade ou chamada curta para o rodapé do card.",
  "imagePrompt": "Clean vivid educational trading card illustration of ..., centered subject, no text"${
    includePalette
      ? `,
  "suggestedColors": {
    "outerBorderColor": "#1e3a8a",
    "innerBorderColor": "#60a5fa",
    "cardBgColor": "#dbeafe",
    "innerBgColor": "#ffffff",
    "footerBgColor": "#eff6ff",
    "titleColor": "#0f172a",
    "textColor": "#1e293b",
    "hpTextColor": "#dc2626"
  }`
      : ''
  }
}`;
}

/**
 * Prompt para gerar um baralho completo em lote (4 ou 8 cards = 1 ou 2 folhas A4).
 */
export function buildDeckCardsPrompt({
  topic,
  details = '',
  gradeLevel = 'Ensino Fundamental I - 4º e 5º Ano (9 a 10 anos)',
  cardStyle = 'rpg',
  cardCount = 4,
  skillCount = 2,
  includePalette = true,
}) {
  const safeCards = cardCount === 8 ? 8 : 4;
  const safeSkills = Math.max(1, Math.min(4, Number(skillCount) || 2));

  return `Você é um designer de jogos educativos e especialista pedagógico do sistema Drácker Adapta.
Crie um BARALHO COLECIONÁVEL COMPLETO com EXATAMENTE ${safeCards} cards ÚNICOS, variados e equilibrados sobre o tema: "${topic}".
Nível/Faixa Etária dos alunos: ${gradeLevel}.
${details ? `Contexto / Delimitação do professor: "${details}".` : ''}

ESTILO DO BARALHO:
${getStyleGuidance(cardStyle)}

REGRAS OBRIGATÓRIAS DO BARALHO:
1. Gere EXATAMENTE ${safeCards} cards completamente distintos entre si (sem repetir nomes, personagens, conceitos ou habilidades).
2. Balanceie os valores de "hp" (entre 60 e 220) para criar variedade estratégica entre as cartas (algumas mais rápidas, outras mais resistentes).
3. Respeite rigorosamente os limites de espaço para impressão A4 (320x440px):
   - "title": máximo 28 caracteres.
   - "skills": EXATAMENTE ${safeSkills} habilidades por card ("name" máx. 24 chars, "val" máx. 8 chars, "desc" máx. 90 chars).
   - "description": rodapé curto e cativante (máx. 105 caracteres).
   - "imagePrompt": prompt visual em inglês sem texto na imagem.
4. NUNCA use LaTeX com cifrões ($). Escreva em Português do Brasil claro e correto.
${
  includePalette
    ? '5. Inclua "suggestedColors" harmônico e legível (#RRGGBB) variando sutilmente o tema de cores entre os cards quando fizer sentido (mantendo innerBgColor claro e textColor escuro).'
    : ''
}

RETORNE APENAS UM ARRAY JSON PURO com ${safeCards} objetos (sem markdown ou texto adicional):
[
  {
    "title": "Card 1",
    "hp": "110",
    "skills": [
      { "name": "Habilidade A", "val": "35", "desc": "Efeito pedagógico conciso." }
    ],
    "description": "Curiosidade ou chamada curta de rodapé.",
    "imagePrompt": "Educational trading card illustration of ..., no text"${
      includePalette
        ? `,
    "suggestedColors": {
      "outerBorderColor": "#065f46",
      "innerBorderColor": "#34d399",
      "cardBgColor": "#d1fae5",
      "innerBgColor": "#ffffff",
      "footerBgColor": "#ecfdf5",
      "titleColor": "#064e3b",
      "textColor": "#1f2937",
      "hpTextColor": "#dc2626"
    }`
        : ''
    }
  }
]`;
}

/**
 * Prompt cirúrgico para gerar ou aprimorar apenas UM campo do card atual sem sobrescrever o resto.
 * fieldType: 'title_hook' | 'skills_all' | 'skill_single' | 'footer_text'
 */
export function buildCardFieldPrompt({
  fieldType,
  currentCard = {},
  topic = '',
  details = '',
  gradeLevel = 'Ensino Fundamental I - 4º e 5º Ano (9 a 10 anos)',
  cardStyle = 'rpg',
  skillCount = 2,
  targetSkillIndex = null,
}) {
  const existingSkills = (currentCard.skills || [])
    .filter((s) => s.name || s.desc)
    .map((s, idx) => `${idx + 1}. ${s.name || '(sem nome)'} [${s.val || '-'}]: ${s.desc || ''}`)
    .join('\n');

  const cardContext = `
DADOS ATUAIS DO CARD:
- Tema geral: "${topic || currentCard.title || 'Conteúdo Escolar'}"
- Nome atual: "${currentCard.title || '(vazio)'}"
- HP atual: "${currentCard.hp || '100'}"
- Rodapé atual: "${currentCard.description || '(vazio)'}"
- Habilidades atuais:
${existingSkills || '(nenhuma preenchida ainda)'}
- Nível escolar: ${gradeLevel}
${details ? `- Contexto adicional: "${details}"` : ''}
- Estilo desejado: ${getStyleGuidance(cardStyle)}
`.trim();

  if (fieldType === 'title_hook') {
    return `${cardContext}

TAREFA: Crie um Nome / Chamada criativo, didático e marcante para o topo deste card (máximo 28 caracteres) e sugira um valor coerente de HP (número de 50 a 250).
Retorne APENAS JSON puro:
{ "title": "Nome Chamativo", "hp": "120" }`;
  }

  if (fieldType === 'footer_text') {
    return `${cardContext}

TAREFA: Crie um Texto / Chamada de Rodapé marcante para a base deste card (uma curiosidade educativa, frase de efeito ou síntese pedagógica em Português do Brasil).
REGRA DE ESPAÇO: máximo 110 caracteres (1 a 2 linhas curtas), sem cifrões LaTeX.
Retorne APENAS JSON puro:
{ "description": "Texto curto e envolvente para o rodapé do card." }`;
  }

  if (fieldType === 'skill_single') {
    const existingTarget =
      targetSkillIndex !== null && currentCard.skills?.[targetSkillIndex]
        ? currentCard.skills[targetSkillIndex]
        : null;
    const isRefining = Boolean(existingTarget && (existingTarget.name || existingTarget.desc));

    return `${cardContext}

TAREFA: ${
      isRefining
        ? `Aprimore e torne mais envolvente e didática a habilidade "${existingTarget.name || ''}" (mantendo a ideia central ou completando nome/valor/descrição).`
        : 'Crie 1 NOVA habilidade pedagógica original e complementar às habilidades já existentes (NÃO repita nenhuma habilidade listada acima).'
    }
REGRAS DE ESPAÇO:
- "name": máximo 24 caracteres.
- "val": máximo 8 caracteres (ex: "45", "+15", "2x").
- "desc": máximo 95 caracteres, claro e didático, sem cifrões LaTeX.

Retorne APENAS JSON puro:
{ "name": "Nome da Habilidade", "val": "40", "desc": "Descrição curta do efeito pedagógico." }`;
  }

  // Padrão: 'skills_all'
  const safeCount = Math.max(1, Math.min(6, Number(skillCount) || 2));
  return `${cardContext}

TAREFA: Crie EXATAMENTE ${safeCount} habilidades únicas, coesas e didáticas para este card.
REGRAS DE ESPAÇO:
- "name": máximo 24 caracteres.
- "val": máximo 8 caracteres (ex: "30", "+20", "2x").
- "desc": máximo 95 caracteres, claro e didático, sem cifrões LaTeX.

Retorne APENAS JSON puro:
{
  "skills": [
    { "name": "Habilidade 1", "val": "35", "desc": "Efeito pedagógico curto." }
  ]
}`;
}
