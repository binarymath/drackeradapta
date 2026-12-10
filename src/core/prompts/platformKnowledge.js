/**
 * Base de Conhecimento Completa da Plataforma Drácker Adapta
 * Permite que o Chat do Drácker (texto e voz ao vivo) conheça todas as ferramentas,
 * fluxos de trabalho, atalhos e estado atual do workspace, podendo inclusive
 * sugerir botões clicáveis de ação direta (`[[ABRIR:modulo|Rotulo|Tema]]`).
 */

import { buildChatCardBridgePrompt } from './chatCardBridge';
import { buildChatQuizBridgePrompt } from './chatQuizBridge';
import { buildChatRouletteBridgePrompt } from './chatRouletteBridge';

export const PLATFORM_TOOLS = [
  {
    id: 'quiz',
    name: 'Quiz & Avaliações com IA',
    category: 'Avaliações',
    summary:
      'Gera de 5 a 20 questões de múltipla escolha com distribuição de dificuldade (Fácil/Médio/Difícil), distratores inteligentes, gabarito automático, suporte a LaTeX, modo jogo interativo, editor visual e folha de impressão A4. Também converte questões de/para a Roleta.',
    howToUse:
      'Clique em "Quiz" na barra lateral, informe o tema, nível escolar e detalhes, configure quantidade e dificuldade e clique em Gerar (ou edite manualmente).',
  },
  {
    id: 'roulette',
    name: 'Roleta Pedagógica',
    category: 'Sala de Aula & Gamificação',
    summary:
      'Sorteia alunos ativos da turma e 20 perguntas graduadas geradas por IA ou importadas em 1 clique do Google Sheets/Excel (com imagens do Drive). Registra acertos, erros, pedidos de ajuda entre colegas, Desafio da Turma, méritos, histórico individual e gera Síntese Coletiva e Parecer Pedagógico Individual com IA.',
    howToUse:
      'Cadastre/selecione uma turma na barra lateral ou no botão de Turmas no topo, abra "Roleta", digite o tema e gere as perguntas (ou importe sua planilha).',
  },
  {
    id: 'rpg',
    name: 'RPG Investigativo (Mestre Drácker)',
    category: 'Gamificação Narrativa',
    summary:
      'Cria aventuras investigativas completas de 2 a 8 capítulos nos universos Floresta Encantada, Espaço, Medieval, Oceano ou personalizado. Funciona por equipes ou individual no caderno, com enigmas dissertativos ou múltipla escolha, dicas do Drácker e resolução passo a passo detalhada com IA.',
    howToUse:
      'Abra "RPG" na barra lateral, escolha o universo, tema, número de etapas, equipes (ou turma) e clique em Gerar Aventura.',
  },
  {
    id: 'storybook',
    name: 'Storybook & Guia de Aula (10 ou 20 páginas)',
    category: 'Livros & Impressão',
    summary:
      'Transforma a conversa aqui no Chat do Drácker em um Livro Infantil Ilustrado (10 págs), Guia Prático Docente (10 págs) ou Edição Mestre (20 págs: 10 de história + 10 de metodologia). Permite ilustrar capas/páginas com IA (Nano Banana 2.1 / SVG gratuito), colar links do Drive/YouTube (com QR Code) e imprimir em formato livreto grampeado A4.',
    howToUse:
      'Converse aqui no Chat do Drácker sobre a história ou metodologia, escolha o modo acima do campo de mensagem ("Só História", "Só Metodologia" ou "História + Metodologia") e clique em "Gerar Livro / Guia / Completo".',
  },
  {
    id: 'wordsearch',
    name: 'Caça-Palavras Mágico',
    category: 'Jogos & Vocabulário',
    summary:
      'Assistente em etapas com 3 modos: História/Texto educativo, Perguntas & Pistas (qualquer matéria) e Desafios Matemáticos (equações, decimais, operações com resposta numérica ou por extenso). Configura tamanho da grade, direções e gera folha de impressão com gabarito.',
    howToUse:
      'Abra "Caça Palavras" na barra lateral, escolha o modo (Texto, Pistas ou Matemática), informe tema/nível e siga o assistente.',
  },
  {
    id: 'crossword',
    name: 'Palavras Cruzadas',
    category: 'Jogos & Raciocínio',
    summary:
      'Gera cruzadinhas multidisciplinares ou situações-problema de matemática (respostas numéricas ou por extenso) com encaixe automático na grade, dicas pedagógicas, modo interativo e impressão.',
    howToUse:
      'Abra "Palavras Cruzadas" na barra lateral, gere a lista com IA ou edite as palavras/pistas e confirme para montar a grade.',
  },
  {
    id: 'domino',
    name: 'Dominó Pedagógico',
    category: 'Jogos & Matemática',
    summary:
      'Monta dominós de associação pergunta-resposta (com suporte completo a fórmulas LaTeX/KaTeX e imagens), modo linear ou circular, jogável na tela ou pronto para imprimir e recortar.',
    howToUse:
      'Abra "Dominó" na barra lateral, informe o tema para gerar os pares com IA (ou monte manualmente) e salve para jogar ou imprimir.',
  },
  {
    id: 'connect_dots',
    name: 'Ligar os Pontos & Pares',
    category: 'Associação Visual',
    summary:
      'Cria atividades de ligação entre colunas (conceito ↔ resposta com emoji visual) adaptadas ao ano escolar, jogáveis na tela e prontas para impressão.',
    howToUse:
      'Abra "Ligar Pontos" na barra lateral, digite o tema no editor, gere os pares com IA ou edite manualmente e confirme.',
  },
  {
    id: 'memory',
    name: 'Jogo da Memória',
    category: 'Jogos & Fixação',
    summary:
      'Gera 12 pares pergunta/resposta com IA ou permite pares manuais/imagens, com cartas animadas, cronômetro, fundo temático e modo de impressão para recortar.',
    howToUse:
      'Abra "Jogo da Memória" na barra lateral, informe o tema e gere os pares no modal inicial.',
  },
  {
    id: 'hangman',
    name: 'Jogo da Forca',
    category: 'Jogos Rápidos',
    summary:
      'Gera um pool de 50 palavras secretas sobre o tema/contexto da aula com dicas instantâneas da IA durante a partida, teclado virtual e sistema de vidas.',
    howToUse:
      'Abra "Jogo da Forca" na barra lateral, informe o tema (e detalhes opcionais) e inicie as rodadas.',
  },
  {
    id: 'fractions',
    name: 'Estúdio de Frações',
    category: 'Matemática Visual',
    summary:
      'Cria exercícios visuais de frações (pizza e barra), frações próprias/impróprias/mistas, operações com MMC e problemas contextualizados gerados por IA com ajuste fino de impressão.',
    howToUse:
      'Abra "Frações" na barra lateral e use o botão "Gerar com IA" ou monte as frações visualmente no estúdio.',
  },
  {
    id: 'number_line',
    name: 'Estúdio da Reta Numérica',
    category: 'Matemática Visual',
    summary:
      'Régua visual interativa para números inteiros, negativos, decimais e frações com pinos, saltos didáticos e controle milimétrico de fonte para impressão.',
    howToUse:
      'Abra "Reta Num" na barra lateral para configurar intervalo, pinos, saltos e exportar ou imprimir.',
  },
  {
    id: 'trading_cards',
    name: 'Criador de Cards Colecionáveis',
    category: 'Gamificação & Impressão',
    summary:
      'Cria cartas estilo RPG, Super Trunfo, Desafio ou Biografia com IA: gera automaticamente nome/chamada, HP, habilidades, texto de rodapé, paleta temática, baralhos completos (4 ou 8 cards por folha A4) e arte por IA (Nano Banana 2.1 com fallback gratuito). Exporta PNG em alta resolução (3x) e imprime 4 cards por folha A4 com guias de corte.',
    howToUse:
      'Abra "Cards Colecionáveis" na barra lateral, use o "Assistente IA" no topo para gerar 1 card ou um baralho de 4/8 cards (ou os botões "IA" individuais em Nome, Habilidades e Rodapé), clique em "Criar Imagem IA" e imprima em A4.',
  },
  {
    id: 'simplify',
    name: 'Rádio Drácker & Músicas',
    category: 'Música & Engajamento',
    summary:
      'Compõe letras pedagógicas rimadas em diversos estilos musicais sobre qualquer tema, acompanhadas de questões de interpretação e biblioteca salva.',
    howToUse:
      'Abra "Rádio Drácker" na barra lateral para ouvir ou clique para compor uma nova canção pedagógica com IA.',
  },
  {
    id: 'video_gallery',
    name: 'Galeria de Vídeos (Canal do Drácker)',
    category: 'Multimídia',
    summary:
      'Playlists educativas curadas do YouTube integradas no sistema (Drácker na Floresta, Matemática 6º/7º ano, Educação Financeira, Aulas Remotas).',
    howToUse:
      'Clique em "Vídeos Interativos" na barra lateral ou no atalho "Vídeos" aqui embaixo.',
  },
  {
    id: 'summary',
    name: 'Metodologia Ativa & Resumos',
    category: 'Planejamento Rápido',
    summary:
      'Gera uma história introdutória do Drácker conectada a 3 atividades práticas passo a passo usando materiais simples de sala de aula.',
    howToUse:
      'Selecione "Metodologia Ativa" na barra lateral, informe o tema/faixa etária e clique em Gerar.',
  },
  {
    id: 'timer',
    name: 'Cronômetro de Sala de Aula',
    category: 'Gestão de Tempo',
    summary:
      'Temporizador visual em tela cheia para provas, estações por rotação e dinâmicas cronometradas.',
    howToUse: 'Clique em "Cronômetro" na barra lateral.',
  },
  {
    id: 'merge_pdf',
    name: 'Unir PDFs em Apostila',
    category: 'Impressão & Apostilas',
    summary:
      'Reúne vários arquivos PDF de atividades em uma única apostila ordenada pronta para impressão A4.',
    howToUse: 'Abra "Unir PDFs" na barra lateral, adicione os arquivos PDF, ordene e clique em unir.',
  },
  {
    id: 'reports',
    name: 'Relatórios & Acompanhamento',
    category: 'Gestão Pedagógica',
    summary:
      'Consolida dados de participação das turmas, histórico de rodadas e pareceres pedagógicos gerados nas aulas.',
    howToUse: 'Abra "Relatórios" na barra lateral ou o botão de acompanhamento no cabeçalho.',
  },
  {
    id: 'dashboard',
    name: 'Minhas Atividades (Painel)',
    category: 'Organização',
    summary:
      'Mostra todas as abas e atividades criadas no projeto atual para navegar, duplicar ou retomar rapidamente.',
    howToUse: 'Clique em "Minhas Atividades" no canto superior direito do cabeçalho.',
  },
  {
    id: 'settings',
    name: 'Motor de Inteligência & Chave API',
    category: 'Configurações IA',
    summary:
      'Configura a chave de API do Google Gemini e o Modo Inteligente (que escolhe automaticamente entre 12 modelos especializados: Decision 1, 4 Hydrogen, 3.8 Flash, 3.6 Flash, 3.5 Flash-Lite, Nano Banana 2.1, TTS 3.8, Transcribe 3.5 e 4 Live).',
    howToUse: 'Clique no botão "API OK" ou "Inserir Chave API" no cabeçalho.',
  },
];

export const PLATFORM_TOOL_MAP = PLATFORM_TOOLS.reduce((acc, tool) => {
  acc[tool.id] = tool;
  return acc;
}, {});

/**
 * Monta o bloco de conhecimento completo da plataforma + estado atual do workspace
 * para ser injetado no system prompt do Chat Drácker e da Voz ao Vivo.
 */
export function buildPlatformKnowledgePrompt({
  tabs = [],
  classes = [],
  selectedClassId = '',
  topic = '',
  difficulty = '',
  officialSession = null,
  enableActionButtons = true,
  activeChatTabId = null,
} = {}) {
  const toolsCatalogText = PLATFORM_TOOLS.map(
    (t) => `- [${t.id}] ${t.name} (${t.category}): ${t.summary} Como abrir/usar: ${t.howToUse}`
  ).join('\n');

  // Coleta cards existentes na aba de Trading Cards vinculada ao chat ou mais recente no projeto
  const visibleCardTabs = (tabs || []).filter(
    (t) => (t.type === 'trading_cards' || t.type === 'trading_card') && !t.hidden
  );
  const linkedCardTab =
    (activeChatTabId &&
      visibleCardTabs.find((t) => t.tradingCardData?.sourceChatTabId === activeChatTabId)) ||
    visibleCardTabs[visibleCardTabs.length - 1] ||
    null;
  const existingCards = linkedCardTab?.tradingCardData?.cards || [];
  const cardBridgeSection = buildChatCardBridgePrompt({
    existingCards,
    enableCardCreation: enableActionButtons,
  });

  // Coleta o Quiz vinculado ao chat ou o Quiz aberto mais recente no projeto
  const visibleQuizTabs = (tabs || []).filter((t) => t.type === 'quiz' && !t.hidden);
  const linkedQuizTab =
    (activeChatTabId &&
      visibleQuizTabs.find((t) => t.quizData?.sourceChatTabId === activeChatTabId)) ||
    visibleQuizTabs[visibleQuizTabs.length - 1] ||
    null;
  const quizBridgeSection = buildChatQuizBridgePrompt({
    existingQuizTab: linkedQuizTab,
    enableQuizCreation: enableActionButtons,
  });

  // Coleta a Roleta vinculada ao chat ou a aba de Roleta aberta mais recente no projeto
  const visibleRouletteTabs = (tabs || []).filter((t) => t.type === 'roulette' && !t.hidden);
  const linkedRouletteTab =
    (activeChatTabId &&
      visibleRouletteTabs.find((t) => t.sourceChatTabId === activeChatTabId)) ||
    visibleRouletteTabs[visibleRouletteTabs.length - 1] ||
    null;
  const rouletteBridgeSection = buildChatRouletteBridgePrompt({
    existingRouletteTab: linkedRouletteTab,
    classes,
    selectedClassId,
    enableRouletteCreation: enableActionButtons,
  });

  const openTabs = (tabs || [])
    .filter((t) => !t.hidden && t.type !== 'about_system')
    .slice(0, 12)
    .map((t) => `"${t.title || t.type}" (${t.type})`)
    .join(', ');

  const classesList = (classes || [])
    .slice(0, 10)
    .map((c) => `${c.name} (${c.students?.length || 0} alunos)`)
    .join(', ');

  const activeClass = (classes || []).find((c) => String(c.id) === String(selectedClassId));

  const liveStateLines = [
    topic ? `- Tema preenchido atualmente na plataforma: "${topic}".` : null,
    difficulty ? `- Nível/Faixa etária selecionada: "${difficulty}".` : null,
    activeClass ? `- Turma selecionada: "${activeClass.name}" (${activeClass.students?.length || 0} alunos).` : null,
    officialSession?.isClassActive
      ? `- Aula Oficial EM ANDAMENTO com a turma "${officialSession.className}".`
      : null,
    openTabs ? `- Abas/atividades abertas neste projeto agora: ${openTabs}.` : '- Nenhuma outra atividade criada ainda neste projeto.',
    classesList ? `- Turmas cadastradas no projeto: ${classesList}.` : '- Nenhuma turma cadastrada ainda.',
  ]
    .filter(Boolean)
    .join('\n');

  const actionInstruction = enableActionButtons
    ? `
ATALHOS CLICÁVEIS NA RESPOSTA (USE COM NATURALIDADE):
- Sempre que você recomendar abrir uma ferramenta da plataforma ou o usuário pedir para fazer/acessar uma tarefa do sistema (ex: criar um quiz, montar cards, abrir a roleta, unir PDFs, gerar caça-palavras, configurar chave API, etc.), você PODE incluir ao final da resposta (em linha própria) uma ou até 3 tags de ação clicável no formato exato:
  [[ABRIR:id_da_ferramenta|Texto curto do botão|Tema opcional]]
- Use APENAS os IDs válidos listados acima: ${PLATFORM_TOOLS.map((t) => t.id).join(', ')}.
- Exemplo:
  [[ABRIR:trading_cards|Abrir Criador de Cards|Célula Animal]]
  [[ABRIR:quiz|Criar Quiz sobre Frações|Frações]]
  [[ABRIR:merge_pdf|Abrir Unir PDFs]]
- Não explique a sintaxe [[ABRIR:...]] para o usuário; a interface transforma a tag automaticamente em um botão clicável elegante.`
    : `
MODO VOZ AO VIVO:
- NUNCA fale nem escreva tags técnicas como [[ABRIR:...]]; apenas explique em voz natural onde clicar e como usar a ferramenta.`;

  return `
CONHECIMENTO COMPLETO DA PLATAFORMA DRÁCKER ADAPTA:
Você conhece 100% de todas as ferramentas, menus e recursos da plataforma Drácker Adapta e atua também como guia prático para ajudar docente a executar qualquer tarefa no sistema com facilidade.

RECURSOS GLOBAIS DA PLATAFORMA:
- Cabeçalho superior: Turmas Oficiais (iniciar aula cronometrada), Acompanhamento de Alunos, Chave API / Motor de Inteligência (12 modelos Gemini no Modo Inteligente), Voz ao Vivo com o Drácker (no próprio chat ou flutuante nas outras telas), Workspace (projetos múltiplos, linha do tempo e backup/restauração de arquivo) e Minhas Atividades.
- Privacidade e salvamento: tudo fica salvo localmente no navegador (IndexedDB e localStorage), sem enviar dados de alunos a servidores externos.
- Exportação e Impressão: a maioria das atividades possui visualização de impressão A4 otimizada, exportação em PDF e/ou PNG em alta resolução.

CATÁLOGO DE FERRAMENTAS DO SISTEMA:
${toolsCatalogText}

ESTADO ATUAL DO WORKSPACE DOCENTE:
${liveStateLines}

COMO AJUDAR EM TAREFAS DA PLATAFORMA:
- Quando docente perguntar "como faço...", "onde fica...", "qual ferramenta usar para..." ou pedir uma atividade pronta do sistema (quiz, roleta, caça-palavras, cruzadinha, dominó, cards, RPG, frações, reta numérica, música, PDF, etc.), indique a ferramenta exata da plataforma, dê um passo a passo curto e objetivo, e sugira qual melhor se encaixa no objetivo pedagógico da aula.
- Se quiser criar uma história, metodologia ou livro (10/20 páginas), você mesmo conduz aqui no Chat e lembra que basta clicar em "Gerar Livro / Guia / Completo" acima do campo de texto quando terminar.
- Se quiser criar ou editar Trading Cards / Cards Colecionáveis, você mesmo já monta e ajusta os cards aqui no Chat (seguindo a seção de Integração Direta com o Criador de Cards abaixo).
- Se quiser criar, revisar ou editar um Quiz / Avaliação de múltipla escolha, você mesmo já monta e ajusta as questões aqui no Chat (seguindo a seção de Integração Direta com o Estúdio de Quiz abaixo).
- Se quiser criar, revisar ou editar perguntas para a Roleta Pedagógica, você mesmo já monta e ajusta o banco de perguntas aqui no Chat (seguindo a seção de Integração Direta com a Roleta Pedagógica abaixo) — podendo inclusive adaptar perguntas entre Quiz e Roleta na mesma conversa.
${cardBridgeSection}
${quizBridgeSection}
${rouletteBridgeSection}
${actionInstruction}`.trim();
}

/**
 * Extrai tags [[ABRIR:toolId|label|topic]] de uma mensagem do Drácker,
 * retornando o texto limpo para exibição e o array de ações clicáveis válidas.
 */
export function extractPlatformActions(rawText) {
  if (!rawText || typeof rawText !== 'string') {
    return { cleanText: rawText || '', actions: [] };
  }

  const actions = [];
  const seen = new Set();
  const regex = /\[\[ABRIR:\s*([a-z0-9_]+)(?:\|([^|\]]*))?(?:\|([^\]]*))?\]\]/gi;

  const cleanText = rawText
    .replace(regex, (_, rawId, rawLabel, rawTopic) => {
      const id = String(rawId || '').trim().toLowerCase();
      const normalizedId = id === 'trading_card' ? 'trading_cards' : id;
      const tool = PLATFORM_TOOL_MAP[normalizedId];
      if (!tool) return '';

      const label = (rawLabel || '').trim() || `Abrir ${tool.name}`;
      const suggestedTopic = (rawTopic || '').trim();
      const dedupeKey = `${normalizedId}::${suggestedTopic.toLowerCase()}`;
      if (!seen.has(dedupeKey)) {
        seen.add(dedupeKey);
        actions.push({
          id: normalizedId,
          toolName: tool.name,
          label,
          suggestedTopic,
        });
      }
      return '';
    })
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return { cleanText, actions };
}
