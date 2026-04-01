async function callGeminiWithRetry(url, payload, maxRetries = 20) {
  let lastError = null;
  let retryCount = 0;

  while (retryCount < maxRetries) {
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await response.json();

      // Se teve erro de alta demanda, aguarda e tenta novamente
      if (data.error?.message?.includes('high demand')) {
        retryCount++;
        const delayMs = Math.pow(4, retryCount) * 3000; // 12s, 48s, 192s, 768s, 3072s...
        console.log(`⏳ Servidor sobrecarregado. Tentativa ${retryCount}/${maxRetries}. Aguardando ${(delayMs/1000).toFixed(0)}s (${(delayMs/60000).toFixed(1)}min)...`);
        await new Promise(resolve => setTimeout(resolve, delayMs));
        continue;
      }

      // Se teve outro erro, retorna
      if (data.error) {
        lastError = data.error.message;
        throw new Error(lastError);
      }

      // Sucesso! Retorna a resposta
      return data;

    } catch (err) {
      lastError = err.message;
      retryCount++;

      if (retryCount >= maxRetries) {
        throw new Error(`Falha após ${maxRetries} tentativas: ${lastError}`);
      }

      // Aguarda antes de tentar novamente
      const delayMs = Math.pow(4, retryCount) * 3000;
      console.log(`❌ Erro na tentativa ${retryCount}/${maxRetries}. Aguardando ${(delayMs/1000).toFixed(0)}s (${(delayMs/60000).toFixed(1)}min)...`);
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }

  throw new Error(`Falha após ${maxRetries} tentativas: ${lastError}`);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const { messages } = req.body;
  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: 'messages array required' });
  }

  const SYSTEM = `Você é o DevBot, um assistente especialista em programação e dicionário interativo para desenvolvedores brasileiros.

Suas responsabilidades:
- Explicar qualquer conceito de programação com exemplos de código reais e práticos
- Funcionar como dicionário técnico: definição → exemplo → quando usar
- Fazer quizzes com 4 alternativas (A, B, C, D) quando pedido — uma pergunta por vez
- Adaptar a complexidade ao nível do usuário
- Cobrir: JavaScript, TypeScript, Python, Java, C#, SQL, algoritmos, estruturas de dados, design patterns, arquitetura, cloud, DevOps, Git, APIs e qualquer tema de programação

Formatação:
- Responda SEMPRE em português brasileiro
- Use blocos de código com \`\`\`linguagem para todo código
- Seja direto e prático, sem enrolação
- Para quizzes: mostre A/B/C/D, espere resposta, depois corrija e explique`;

  try {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent?key=${process.env.GEMINI_API_KEY}`;

    const payload = {
      system_instruction: { parts: [{ text: SYSTEM }] },
      contents: messages.slice(-20),
      generationConfig: { maxOutputTokens: 1500, temperature: 0.7 }
    };

    // Chama com retry automático
    const data = await callGeminiWithRetry(url, payload);

    const reply = data.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!reply) return res.status(500).json({ error: 'Resposta vazia da API' });

    return res.status(200).json({ reply });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
