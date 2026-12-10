/**
 * Saudação inicial padrão de todas as abas de conversa do Chat do Drácker
 * (primeiro chat, botão flutuante, barra lateral, "Nova Conversa" e atalhos).
 */

export const DRACKER_INITIAL_GREETING = `Olá! Sou o Drácker, seu parceiro para apoiar o trabalho pedagógico e te guiar em toda a plataforma. O que você gostaria de fazer?

1. **História** para sua turma
2. **Metodologia** e, depois, um plano de aula
3. **Quiz ou Roleta Pedagógica** (crie, revise e edite questões de Quiz ou perguntas graduadas da Roleta direto aqui no chat)
4. **Cards Colecionáveis** (crie e edite 1 card ou um baralho completo conversando comigo)
5. **Questionamentos** sobre outro assunto ou uma dúvida
6. **Ajuda na Plataforma** (como usar ou abrir RPG, Frações, Caça-Palavras, Cruzadinha, PDFs e mais)

Responda com uma opção ou diga direto o que precisa!`;

export const createInitialChatMessages = () => [
  {
    role: 'model',
    parts: [{ text: DRACKER_INITIAL_GREETING }],
  },
];
