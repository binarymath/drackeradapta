/* Simple proxy server for Google Imagen 3 */
import express from 'express';
import fetch from 'node-fetch';

const app = express();
app.use(express.json({ limit: '2mb' }));

app.post('/api/imagen', async (req, res) => {
  try {
    const { apiKey, prompt, aspectRatio, imageSize } = req.body || {};

    if (!apiKey) return res.status(400).json({ error: 'Missing apiKey' });
    if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

    // 1ª Tentativa: Gemini Nano Banana 2.1 (nativo v1beta generateContent)
    const nanoModel = 'gemini-nano-banana-2.1';
    const nanoUrl = `https://generativelanguage.googleapis.com/v1beta/models/${nanoModel}:generateContent`;

    const nanoPayload = {
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['TEXT', 'IMAGE'],
        imageConfig: {
          aspectRatio: aspectRatio || '1:1',
          imageSize: imageSize || '1K',
        },
      },
    };

    try {
      const nanoResp = await fetch(nanoUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify(nanoPayload),
      });

      if (nanoResp.ok) {
        const nanoData = await nanoResp.json();
        const parts = nanoData?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find((p) => p.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          return res.json({
            ...nanoData,
            model: nanoModel,
            predictions: [
              {
                bytesBase64Encoded: imgPart.inlineData.data,
                mimeType: imgPart.inlineData.mimeType || 'image/png',
              },
            ],
          });
        }
      }
    } catch (nanoErr) {
      console.warn('Gemini Nano Banana 2.1 proxy fallback triggered:', nanoErr.message);
    }

    // 2ª Tentativa: Fallback para Imagen predict
    const model = 'imagen-4.0-generate-001';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:predict`;

    const payload = {
      instances: [{ prompt }],
      parameters: {
        sampleCount: 1,
        aspectRatio: aspectRatio || '1:1',
      },
    };

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    });

    const text = await resp.text();

    if (!resp.ok) {
      console.error('Google API Error:', text);
      try {
        const errJson = JSON.parse(text);
        return res.status(resp.status).json(errJson);
      } catch {
        return res.status(resp.status).json({ error: text || `HTTP ${resp.status}` });
      }
    }

    const data = JSON.parse(text);
    return res.json(data);
  } catch (err) {
    console.error('Server Error:', err);
    return res.status(500).json({ error: String(err?.message || err) });
  }
});

// Endpoint proxy gratuito de geração de imagem (Pollinations -> Data URL sem problemas de CORS para PDF/PNG)
app.post('/api/free-image', async (req, res) => {
  try {
    const { prompt, aspectRatio = '4:3' } = req.body || {};
    if (!prompt) return res.status(400).json({ error: 'Missing prompt' });

    const dimensions =
      aspectRatio === '1:1'
        ? { width: 768, height: 768 }
        : aspectRatio === '16:9'
          ? { width: 960, height: 540 }
          : { width: 800, height: 600 };

    const seed = Math.floor(Math.random() * 1000000);
    const encoded = encodeURIComponent(String(prompt).slice(0, 500));
    const url = `https://image.pollinations.ai/prompt/${encoded}?width=${dimensions.width}&height=${dimensions.height}&seed=${seed}&nologo=true&enhance=true`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);

    try {
      const resp = await fetch(url, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { Accept: 'image/*' },
      });

      if (!resp.ok) {
        return res.status(resp.status).json({ error: `Pollinations HTTP ${resp.status}` });
      }

      const contentType = resp.headers.get('content-type') || 'image/jpeg';
      if (!contentType.startsWith('image/')) {
        return res.status(502).json({ error: 'Resposta inválida do provedor gratuito de imagem' });
      }

      const buffer = Buffer.from(await resp.arrayBuffer());
      if (buffer.length < 1024) {
        return res.status(502).json({ error: 'Imagem retornada vazia' });
      }

      const dataUrl = `data:${contentType.split(';')[0]};base64,${buffer.toString('base64')}`;
      return res.json({ dataUrl, mimeType: contentType, provider: 'pollinations-free' });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.warn('[proxy] Free image fallback error:', err.message);
    return res.status(502).json({ error: err.message || 'Falha no provedor gratuito de imagem' });
  }
});

// Endpoint proxy para arquivos e planilhas do Google Drive / Google Sheets
app.get('/api/drive-proxy', async (req, res) => {
  try {
    const { id } = req.query;
    if (!id) return res.status(400).json({ error: 'Missing file/sheet id' });

    // 1. Tentar primeiro export em XLSX (caso seja Google Sheets)
    const sheetExportUrl = `https://docs.google.com/spreadsheets/d/${id}/export?format=xlsx`;
    let resp = await fetch(sheetExportUrl, { redirect: 'follow' });

    // 2. Se falhar, tentar download direto do Drive (caso seja arquivo .xlsx no Drive)
    if (!resp.ok) {
      const driveDownloadUrl = `https://drive.google.com/uc?export=download&id=${id}`;
      resp = await fetch(driveDownloadUrl, { redirect: 'follow' });
    }

    if (!resp.ok) {
      return res.status(resp.status).json({ 
        error: `Falha ao baixar arquivo do Google Drive (HTTP ${resp.status})` 
      });
    }

    const buffer = await resp.arrayBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    return res.send(Buffer.from(buffer));
  } catch (err) {
    console.error('Drive proxy error:', err);
    return res.status(500).json({ error: err.message || 'Erro ao buscar arquivo do Drive' });
  }
});

const port = process.env.PORT || 5174;
app.listen(port, () => {
  console.log(`[proxy] Imagen proxy listening on http://localhost:${port}`);
}); 