/**
 * Catálogo centralizado de modelos Gemini e matriz de roteamento inteligente
 * do Drácker Adapta.
 *
 * Cada modelo é direcionado automaticamente para a aplicação em que entrega
 * o melhor equilíbrio entre qualidade pedagógica, latência e especialização.
 */

export const AUTO_MODEL_ID = 'auto';

export const GEMINI_MODELS = {
  // Geração de texto, raciocínio e atividades pedagógicas
  HYDROGEN: 'gemini-4-hydrogen',
  FLASH_38: 'gemini-3.8-flash',
  FLASH_36: 'gemini-3.6-flash',
  FLASH_LITE_35: 'gemini-3.5-flash-lite',

  // Roteamento, classificação e decisões calibradas (0 tokens de saída)
  DECISION_1: 'gemini-decision-1',

  // Geração e edição multimodal de imagens
  IMAGE_NANO_BANANA: 'gemini-nano-banana-2.1',

  // Síntese de voz (Text-to-Speech)
  TTS_FLASH_38: 'gemini-3.8-flash-tts',
  TTS_LITE_38: 'gemini-3.8-flash-lite-tts',

  // Transcrição de áudio (Speech-to-Text)
  TRANSCRIBE_35: 'gemini-3.5-transcribe',
  TRANSCRIBE_LIVE_35: 'gemini-3.5-transcribe-live',

  // Sessões bidirecionais em tempo real (Live API WebSocket)
  LIVE_4: 'gemini-4-live',
  LIVE_TRANSLATE_4: 'gemini-4-live-translate',
};

/**
 * Metadados descritivos de todos os 12 modelos especializados para exibição
 * transparente no painel de configurações e telemetria de status.
 */
export const MODEL_CATALOG = {
  [GEMINI_MODELS.HYDROGEN]: {
    id: GEMINI_MODELS.HYDROGEN,
    name: 'Gemini 4 Hydrogen',
    category: 'reasoning',
    badge: 'Raciocínio Profundo',
    bestFor: 'Livros (10–20 págs), RPG completo, resoluções passo a passo, pareceres e planos de aula',
  },
  [GEMINI_MODELS.FLASH_38]: {
    id: GEMINI_MODELS.FLASH_38,
    name: 'Gemini 3.8 Flash',
    category: 'generation',
    badge: 'Geração Estruturada',
    bestFor: 'Quiz, Roleta, Músicas, Frações, Cruzadinhas, Dominó com LaTeX e Chat padrão',
  },
  [GEMINI_MODELS.FLASH_36]: {
    id: GEMINI_MODELS.FLASH_36,
    name: 'Gemini 3.6 Flash',
    category: 'interactive',
    badge: 'Jogos Interativos',
    bestFor: 'Jogo da Memória, Ligar Pontos, textos de Caça-Palavras e distratores',
  },
  [GEMINI_MODELS.FLASH_LITE_35]: {
    id: GEMINI_MODELS.FLASH_LITE_35,
    name: 'Gemini 3.5 Flash-Lite',
    category: 'fast',
    badge: 'Ultrarrápido',
    bestFor: 'Dicas e lotes da Forca, respostas breves e alta velocidade com baixo custo',
  },
  [GEMINI_MODELS.DECISION_1]: {
    id: GEMINI_MODELS.DECISION_1,
    name: 'Gemini Decision 1',
    category: 'routing',
    badge: 'Roteador Inteligente',
    bestFor: 'Classifica complexidade e intenção em tempo real para escolher o melhor modelo',
  },
  [GEMINI_MODELS.IMAGE_NANO_BANANA]: {
    id: GEMINI_MODELS.IMAGE_NANO_BANANA,
    name: 'Gemini Nano Banana 2.1',
    category: 'image',
    badge: 'Ilustrações IA',
    bestFor: 'Ilustrações de livros infantis, desenhos para colorir e fundos temáticos',
  },
  [GEMINI_MODELS.TTS_FLASH_38]: {
    id: GEMINI_MODELS.TTS_FLASH_38,
    name: 'Gemini 3.8 Flash TTS',
    category: 'tts',
    badge: 'Narração Expressiva',
    bestFor: 'Leitura em voz alta natural e expressiva de histórias, livros e textos longos',
  },
  [GEMINI_MODELS.TTS_LITE_38]: {
    id: GEMINI_MODELS.TTS_LITE_38,
    name: 'Gemini 3.8 Flash-Lite TTS',
    category: 'tts_fast',
    badge: 'Narração Rápida',
    bestFor: 'Voz instantânea para alertas, perguntas curtas da roleta e comandos rápidos',
  },
  [GEMINI_MODELS.TRANSCRIBE_35]: {
    id: GEMINI_MODELS.TRANSCRIBE_35,
    name: 'Gemini 3.5 Transcribe',
    category: 'transcribe',
    badge: 'Transcrição de Áudio',
    bestFor: 'Transcreve áudios gravados em sala de aula com pontuação limpa',
  },
  [GEMINI_MODELS.TRANSCRIBE_LIVE_35]: {
    id: GEMINI_MODELS.TRANSCRIBE_LIVE_35,
    name: 'Gemini 3.5 Transcribe Live',
    category: 'transcribe_live',
    badge: 'Transcrição ao Vivo',
    bestFor: 'Legenda e transcrição contínua em tempo real enquanto o professor fala',
  },
  [GEMINI_MODELS.LIVE_4]: {
    id: GEMINI_MODELS.LIVE_4,
    name: 'Gemini 4 Live',
    category: 'live',
    badge: 'Voz ao Vivo',
    bestFor: 'Conversa bidirecional por voz em tempo real com o Drácker',
  },
  [GEMINI_MODELS.LIVE_TRANSLATE_4]: {
    id: GEMINI_MODELS.LIVE_TRANSLATE_4,
    name: 'Gemini 4 Live Translate',
    category: 'live_translate',
    badge: 'Tradução ao Vivo',
    bestFor: 'Tradução simultânea de fala para fala em aulas de idiomas e acessibilidade',
  },
};

/**
 * Opções exibidas no seletor principal do InspectorPanel.
 * Contém tanto `value` quanto `id` para compatibilidade com todos os selects.
 */
export const TEXT_MODEL_OPTIONS = [
  {
    id: AUTO_MODEL_ID,
    value: AUTO_MODEL_ID,
    label: '✨ Modo Inteligente (Automático)',
    description: 'Escolhe automaticamente o melhor modelo para cada atividade',
  },
  {
    id: GEMINI_MODELS.HYDROGEN,
    value: GEMINI_MODELS.HYDROGEN,
    label: 'Gemini 4 Hydrogen (Máximo Raciocínio)',
    description: 'Melhor para livros, RPGs, pareceres e planos aprofundados',
  },
  {
    id: GEMINI_MODELS.FLASH_38,
    value: GEMINI_MODELS.FLASH_38,
    label: 'Gemini 3.8 Flash (Equilibrado)',
    description: 'Excelente velocidade e precisão para atividades estruturadas',
  },
  {
    id: GEMINI_MODELS.FLASH_36,
    value: GEMINI_MODELS.FLASH_36,
    label: 'Gemini 3.6 Flash (Ágil)',
    description: 'Rápido para jogos interativos e geração em lote',
  },
  {
    id: GEMINI_MODELS.FLASH_LITE_35,
    value: GEMINI_MODELS.FLASH_LITE_35,
    label: 'Gemini 3.5 Flash-Lite (Ultrarrápido)',
    description: 'Menor latência e máximo rendimento para tarefas leves',
  },
];

export const TEXT_MODEL_IDS = new Set([
  GEMINI_MODELS.HYDROGEN,
  GEMINI_MODELS.FLASH_38,
  GEMINI_MODELS.FLASH_36,
  GEMINI_MODELS.FLASH_LITE_35,
]);

/**
 * Matriz de Roteamento Inteligente por tipo de tarefa (`taskType`).
 * Cada perfil define o modelo primário ideal e a cadeia de fallback resiliente.
 */
export const TASK_MODEL_PROFILES = {
  // ── Alto Raciocínio / Narrativa Longa / Avaliação Pedagógica (Gemini 4 Hydrogen) ──
  storybook_10: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Livro Infantil (10 págs)',
  },
  teacher_guide_10: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Guia do Professor (10 págs)',
  },
  storybook_master_20: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Edição Mestre (20 págs)',
  },
  rpg_full: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Aventura RPG Completa',
  },
  rpg_resolution: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36],
    label: 'Resolução Pedagógica Detalhada',
  },
  pedagogic_report_class: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36],
    label: 'Síntese Pedagógica Coletiva',
  },
  pedagogic_report_student: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36],
    label: 'Parecer Pedagógico Individual',
  },
  chat_complex: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Chat Pedagógico Aprofundado',
  },
  trading_card_deck: {
    primary: GEMINI_MODELS.HYDROGEN,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Baralho de Cards (Lote A4)',
  },

  // ── Geração Pedagógica Estruturada Padrão (Gemini 3.8 Flash) ──
  quiz: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Quiz Pedagógico',
  },
  dracker_activity: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Atividade Drácker',
  },
  music: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Música Pedagógica',
  },
  roulette_questions: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Perguntas da Roleta',
  },
  fractions: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Estúdio de Frações',
  },
  crossword_math: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Cruzadinha Matemática',
  },
  crossword_text: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35, GEMINI_MODELS.HYDROGEN],
    label: 'Palavras Cruzadas',
  },
  domino: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Dominó Pedagógico',
  },
  trading_card_full: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Card Colecionável Completo',
  },
  wordsearch_math: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Caça-Palavras Matemático',
  },
  wordsearch_clues: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Caça-Palavras (Pistas)',
  },
  chat_balanced: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Conversa com Drácker',
  },
  general: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.HYDROGEN, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Geração Geral',
  },
  vector_svg: {
    primary: GEMINI_MODELS.FLASH_38,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_LITE_35, GEMINI_MODELS.HYDROGEN],
    label: 'Ilustração Vetorial SVG',
  },

  // ── Atividades Interativas Médias / Rápidas (Gemini 3.6 Flash) ──
  memory_pairs: {
    primary: GEMINI_MODELS.FLASH_36,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Jogo da Memória',
  },
  connect_dots: {
    primary: GEMINI_MODELS.FLASH_36,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Ligar Pontos',
  },
  wordsearch_story: {
    primary: GEMINI_MODELS.FLASH_36,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Texto Caça-Palavras',
  },
  distractors: {
    primary: GEMINI_MODELS.FLASH_36,
    fallbacks: [GEMINI_MODELS.FLASH_38, GEMINI_MODELS.FLASH_LITE_35],
    label: 'Distratores de Questões',
  },

  // ── Tarefas Curtas e Instantâneas (Gemini 3.5 Flash-Lite) ──
  hangman_words: {
    primary: GEMINI_MODELS.FLASH_LITE_35,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_38],
    label: 'Banco de Palavras (Forca)',
  },
  hangman_hint: {
    primary: GEMINI_MODELS.FLASH_LITE_35,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_38],
    label: 'Dica Rápida (Forca)',
  },
  chat_quick: {
    primary: GEMINI_MODELS.FLASH_LITE_35,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_38],
    label: 'Resposta Rápida',
  },
  trading_card_field: {
    primary: GEMINI_MODELS.FLASH_LITE_35,
    fallbacks: [GEMINI_MODELS.FLASH_36, GEMINI_MODELS.FLASH_38],
    label: 'Campo Rápido de Card',
  },
};

/**
 * Normaliza seleções legadas (ex: 'gemini-2.5-flash') para o Modo Inteligente ('auto').
 */
export function normalizeSelectedModel(modelId) {
  if (!modelId || modelId === AUTO_MODEL_ID || modelId === 'gemini-2.5-flash') {
    return AUTO_MODEL_ID;
  }
  if (TEXT_MODEL_IDS.has(modelId)) {
    return modelId;
  }
  return AUTO_MODEL_ID;
}

export const EMERGENCY_TEXT_FALLBACKS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
];

/**
 * Resolve a cadeia ordenada de modelos para uma chamada textual,
 * combinando o perfil da tarefa com uma eventual escolha manual do usuário
 * e contingência automática caso os endpoints principais retornem 503.
 */
export function resolveTextModelChain({ model = AUTO_MODEL_ID, taskType = 'general' } = {}) {
  const profile = TASK_MODEL_PROFILES[taskType] || TASK_MODEL_PROFILES.general;
  const normalizedModel = normalizeSelectedModel(model);

  const ordered =
    normalizedModel === AUTO_MODEL_ID
      ? [profile.primary, ...profile.fallbacks, ...EMERGENCY_TEXT_FALLBACKS]
      : [normalizedModel, profile.primary, ...profile.fallbacks, ...EMERGENCY_TEXT_FALLBACKS];

  // Remove duplicatas mantendo a ordem de prioridade
  return [...new Set(ordered.filter(Boolean))];
}

/**
 * Seleciona automaticamente o melhor modelo de TTS conforme extensão e prioridade do texto.
 */
export function resolveTTSModelChain({ text = '', quality = 'auto', model = null } = {}) {
  if (model && (model === GEMINI_MODELS.TTS_FLASH_38 || model === GEMINI_MODELS.TTS_LITE_38)) {
    const other =
      model === GEMINI_MODELS.TTS_FLASH_38
        ? GEMINI_MODELS.TTS_LITE_38
        : GEMINI_MODELS.TTS_FLASH_38;
    return [model, other];
  }

  const cleanLen = String(text || '').trim().length;
  const preferHigh = quality === 'high' || (quality === 'auto' && cleanLen >= 220);

  return preferHigh
    ? [GEMINI_MODELS.TTS_FLASH_38, GEMINI_MODELS.TTS_LITE_38]
    : [GEMINI_MODELS.TTS_LITE_38, GEMINI_MODELS.TTS_FLASH_38];
}

export function getModelDisplayName(modelId) {
  if (modelId === AUTO_MODEL_ID) return 'Modo Inteligente';
  if (modelId === 'gemini-2.5-flash') return 'Gemini 2.5 Flash (Contingência)';
  if (modelId === 'gemini-2.5-flash-lite') return 'Gemini 2.5 Flash-Lite (Contingência)';
  return MODEL_CATALOG[modelId]?.name || modelId;
}
