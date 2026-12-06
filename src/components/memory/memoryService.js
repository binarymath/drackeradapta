
import { GEMINI_MODELS } from '../../services/geminiModels';

export const memoryService = {
    // Busca imagem de fundo usando Gemini Nano Banana 2.1 (prioritário) com fallback para Imagen / Pollinations
    generateBackground: async (topicTerm, apiKey) => {
        if (!apiKey) {
            return `https://image.pollinations.ai/prompt/abstract%20background%20${topicTerm}?width=1080&height=720&nologo=true&blur=5`;
        }

        const prompt = `A beautiful, artistic, abstract background wallpaper about ${topicTerm}, soft colors, cinematic lighting, no text`;

        // 1ª Tentativa: Gemini Nano Banana 2.1
        try {
            const nanoResp = await fetch(
                `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODELS.IMAGE_NANO_BANANA}:generateContent`,
                {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': apiKey,
                    },
                    body: JSON.stringify({
                        contents: [{ role: 'user', parts: [{ text: prompt }] }],
                        generationConfig: {
                            responseModalities: ['TEXT', 'IMAGE'],
                            imageConfig: { aspectRatio: '16:9', imageSize: '1K' },
                        },
                    }),
                }
            );
            if (nanoResp.ok) {
                const nanoData = await nanoResp.json();
                const parts = nanoData?.candidates?.[0]?.content?.parts || [];
                const imgPart = parts.find((p) => p.inlineData?.data);
                if (imgPart?.inlineData?.data) {
                    const mime = imgPart.inlineData.mimeType || 'image/png';
                    return `data:${mime};base64,${imgPart.inlineData.data}`;
                }
            }
        } catch (err) {
            console.warn('Erro no Nano Banana 2.1, tentando fallback Imagen:', err);
        }

        // 2ª Tentativa: Fallback Imagen 4
        try {
            const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/imagen-4.0-generate-001:predict`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'x-goog-api-key': apiKey,
                },
                body: JSON.stringify({
                    instances: [{ prompt: prompt }],
                    parameters: { sampleCount: 1 }
                })
            });
            const data = await response.json();
            if (data.predictions && data.predictions[0]?.bytesBase64Encoded) {
                return `data:image/png;base64,${data.predictions[0].bytesBase64Encoded}`;
            }
            throw new Error('Imagen failed');
        } catch (err) {
            console.error("Erro no Imagen, usando fallback:", err);
            return `https://image.pollinations.ai/prompt/abstract%20wallpaper%20${topicTerm}?width=1080&height=720&nologo=true`;
        }
    },

    // Gera pares via Gemini ou Local (Genérico)
    // Gera pares via Gemini Service (Centralizado)
    // Gera pares via Gemini Service (Centralizado)
    generatePairs: async (topic, details, geminiService, model) => {
        let pairs = [];
        let error = null;

        if (geminiService) {
            try {
                // Prompt para texto plano (Mais robusto que JSON)
                const prompt = `Gere 12 perguntas e respostas ÚNICAS sobre "${topic}".
                ${details ? `\nATENÇÃO MÁXIMA AO CONTEXTO: O foco destas perguntas DEVE SER obrigatoriamente: "${details}". Não gere perguntas genéricas, as perguntas devem testar o que está nos detalhes/contexto.` : ''}
                
                Formato OBRIGATÓRIO por linha: PERGUNTA | RESPOSTA
                
                REGRAS RÍGIDAS:
                1. NUNCA repita a mesma pergunta ou resposta.
                2. Sem numeração, sem markdown, apenas o texto bruto.
                3. As perguntas DEVEM terminar com interrogação "?".
                4. As respostas devem ser curtas (máx 3 palavras).
                5. Gere exatamente 12 pares distintos.
                
                Exemplo:
                Qual a capital da França? | Paris
                Quanto é 2 + 2? | 4`;

                // Usa o serviço centralizado do app (que roteia automaticamente para gemini-3.6-flash no modo inteligente)
                const text = await geminiService.generateText(prompt, {
                    temperature: 0.7,
                    model,
                    taskType: 'memory_pairs',
                });

                if (text) {
                    // Parse de texto linha a linha
                    const lines = text.split('\n').filter(line => line.includes('|'));

                    pairs = lines.map(line => {
                        let [q, a] = line.split('|').map(s => s.trim());
                        if (q && a) {
                            // Garante interrogação no final da pergunta
                            if (!q.endsWith('?') && !q.endsWith(':')) q += '?';
                            return { question: q, answer: a };
                        }
                        return null;
                    }).filter(p => p !== null);
                }
            } catch (err) {
                console.error("Erro Gemini Service:", err);
                error = `Erro IA: ${err.message}`;
            }
        } else {
            error = "Serviço de IA não inicializado. Verifique a API Key.";
        }

        // Fallback genérico APENAS se nenhum par foi gerado
        if (pairs.length === 0) {
            if (!error) error = `Não foi possível gerar sobre "${topic}".`;
            pairs = Array.from({ length: 12 }, (_, i) => ({ question: `Item ${i + 1}`, answer: `Par ${i + 1}` }));
        }

        // Formatação final dos cards
        const selectedPairs = pairs.slice(0, 12);
        const gameCards = [];
        selectedPairs.forEach((pair, index) => {
            gameCards.push({ id: `q-${index}`, pairId: index, content: pair.question, type: 'question', customImage: null });
            gameCards.push({ id: `a-${index}`, pairId: index, content: pair.answer, type: 'answer', customImage: null });
        });

        return { cards: gameCards, error };
    }
};
