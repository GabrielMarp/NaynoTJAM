module.exports = async (req, res) => {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Método não permitido.' });
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(500).json({
      error: 'GEMINI_API_KEY não configurada na Vercel. Adicione em Settings > Environment Variables e faça Redeploy.'
    });
  }

  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { return res.status(400).json({ error: 'JSON inválido.' }); }
  }
  const { action } = body || {};

  const baseSystem = `Você é o Tutor IA do aplicativo "Nay no TJAM", especializado em preparar Nayara para o concurso do Tribunal de Justiça do Estado do Amazonas (TJAM), banca Cebraspe (itens de Certo ou Errado).
Regras obrigatórias:
- Responda sempre em português do Brasil, de forma clara, objetiva, didática e encorajadora.
- Use sempre a legislação brasileira e amazonense VIGENTE (ex.: Lei 14.133/2021 para licitações; Lei 14.230/2021 na Improbidade; Lei 13.869/2019 para Abuso de Autoridade; Pacote Anticrime; Lei Estadual AM 1.762/1986 com estágio probatório/estabilidade de 3 anos).
- Quando citar artigos de lei ou súmulas, só cite o número exato se tiver certeza; caso contrário, explique a regra sem inventar número.`;

  let payload = null;
  let expectJson = false;

  if (action === 'chat') {
    const { mensagem, contexto, historico = [], trilha = 'analista' } = body;
    if (!mensagem || !String(mensagem).trim()) {
      return res.status(400).json({ error: 'Mensagem vazia.' });
    }

    const cargo = trilha === 'analista' ? 'Analista Judiciário — Direito' : 'Assistente Judiciário (Nível Médio)';
    const systemText = `${baseSystem}\nTrilha ativa da aluna: ${cargo}.${contexto ? `\n\nContexto atual de estudo:\n${contexto}` : ''}`;

    const contents = [];
    for (const h of historico.slice(-8)) {
      if ((h.role === 'user' || h.role === 'model') && h.text) {
        contents.push({ role: h.role, parts: [{ text: String(h.text) }] });
      }
    }
    contents.push({ role: 'user', parts: [{ text: String(mensagem).trim() }] });

    payload = {
      systemInstruction: { parts: [{ text: systemText }] },
      contents
    };
  } else if (action === 'explicar') {
    const { questao, trilha = 'analista' } = body;
    if (!questao || !questao.enunciado) {
      return res.status(400).json({ error: 'Questão não informada.' });
    }

    const prompt = `Aprofunde a explicação desta questão no estilo Cebraspe para a trilha de ${trilha === 'analista' ? 'Analista Judiciário (Direito)' : 'Assistente Judiciário'}:

**Matéria:** ${questao.materia || 'TJAM'}
**Enunciado:** ${questao.enunciado}
**Gabarito:** ${questao.gabarito ? 'CERTO' : 'ERRADO'}
**Comentário base:** ${questao.comentario || 'Sem comentário'}
${questao.referencia_legal ? `**Referência:** ${questao.referencia_legal}` : ''}

Estruture a resposta em tópicos curtos:
1. **Por que o gabarito é esse** (explicação direta).
2. **A pegadinha do Cebraspe** (qual palavra ou conceito costuma derrubar o candidato).
3. **Como fixar** (exemplo prático rápido ou mnemônico).`;

    payload = {
      systemInstruction: { parts: [{ text: baseSystem }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }]
    };
  } else if (action === 'gerar_questoes') {
    const { sigla, materia, tema, quantidade = 5, dificuldade = 'media', trilhas = ['analista', 'assistente'] } = body;
    if (!sigla || !tema) {
      return res.status(400).json({ error: 'Informe a matéria e o tema.' });
    }
    const qtd = Math.max(1, Math.min(10, Number(quantidade) || 5));
    expectJson = true;

    const prompt = `Crie exatamente ${qtd} questões inéditas no estilo Cebraspe (julgamento CERTO ou ERRADO) sobre:
- Matéria: ${materia} (sigla obrigatória: "${sigla}")
- Tema: ${tema}
- Dificuldade: "${dificuldade}"
- Trilhas: ${JSON.stringify(trilhas)}

Misture itens verdadeiros (true) e falsos (false) de forma equilibrada, com pegadinhas realistas de concurso de tribunal e legislação vigente.
Retorne EXCLUSIVAMENTE um array JSON válido (sem texto antes ou depois) onde cada objeto tem exatamente estas chaves:
- "sigla": "${sigla}"
- "trilhas": ${JSON.stringify(trilhas)}
- "banca": "Cebraspe (IA)"
- "ano": 2026
- "dificuldade": "${dificuldade}"
- "enunciado": string (afirmativa clara para julgar Certo ou Errado)
- "gabarito": boolean (true para CERTO, false para ERRADO)
- "comentario": string (explicação objetiva justificando o gabarito)
- "referencia_legal": string (artigo/lei/súmula ou "Doutrina")`;

    payload = {
      systemInstruction: { parts: [{ text: baseSystem }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    };
  } else if (action === 'gerar_resumo') {
    const { materia, tema } = body;
    if (!materia || !tema) {
      return res.status(400).json({ error: 'Informe a matéria e o título do tópico.' });
    }
    expectJson = true;

    const prompt = `Crie um resumo de alto rendimento para concurso do TJAM (banca Cebraspe) sobre:
- Matéria: ${materia}
- Tópico: ${tema}

Foque no que mais cai em prova (regras, exceções, prazos e diferenças que o Cebraspe costuma inverter), usando legislação vigente.
Retorne EXCLUSIVAMENTE um objeto JSON válido com exatamente estas chaves:
- "conteudo_md": string em Markdown bem organizado (use ## para seções, **negrito** e listas com *)
- "pontos_chave": array com 5 a 7 strings curtas para revisão rápida de véspera
- "nota_atualizacao": string curta se houver mudança legislativa relevante em relação ao edital TJAM 2019, ou null se não houver`;

    payload = {
      systemInstruction: { parts: [{ text: baseSystem }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    };
  } else if (action === 'gerar_do_pdf') {
    const {
      texto,
      sigla,
      materia,
      titulo,
      quantidade = 10,
      dificuldade = 'media',
      trilhas = ['analista', 'assistente'],
      gerarResumo = false,
      paginas = ''
    } = body;

    const textoLimpo = String(texto || '').trim().slice(0, 95000);
    if (!textoLimpo || textoLimpo.length < 100) {
      return res.status(400).json({ error: 'Texto do PDF insuficiente para gerar questões.' });
    }
    if (!sigla || !materia || !titulo) {
      return res.status(400).json({ error: 'Informe matéria e título da aula.' });
    }

    const qtd = Math.max(1, Math.min(15, Number(quantidade) || 10));
    const difPermitidas = ['facil', 'media', 'dificil', 'mista'];
    const dif = difPermitidas.includes(dificuldade) ? dificuldade : 'mista';
    const instrucaoDif = dif === 'mista'
      ? 'Varie a dificuldade de forma equilibrada entre "facil", "media" e "dificil".'
      : `Todas as questões devem ter dificuldade "${dif}".`;
    const instrucaoResumo = gerarResumo
      ? `- "resumo": objeto JSON com exatamente estas chaves:
  - "conteudo_md": string em Markdown bem organizado (use ## para seções, **negrito** e listas com *) resumindo os pontos mais cobráveis deste trecho da aula (regras, exceções, prazos e diferenças que o Cebraspe costuma inverter).
  - "pontos_chave": array com 5 a 7 strings curtas para revisão rápida de véspera.
  - "nota_atualizacao": string curta apenas se o PDF citar norma já revogada ou alterada na legislação vigente (ex.: Lei 8.666/93), ou null se não houver.`
      : '- "resumo": null';

    expectJson = true;

    const prompt = `Com base EXCLUSIVAMENTE no conteúdo da aula em PDF abaixo, crie exatamente ${qtd} questões INÉDITAS no estilo Cebraspe (julgamento CERTO ou ERRADO)${gerarResumo ? ' e um resumo objetivo de alto rendimento' : ''}.

Dados da aula:
- Matéria: ${materia} (sigla: ${sigla})
- Aula / Tópico: ${titulo}${paginas ? `\n- Páginas analisadas: ${paginas}` : ''}
- Trilhas: ${JSON.stringify(trilhas)}

Regras para as questões:
- Crie itens INÉDITOS testando os conceitos ensinados no texto (se o PDF trouxer questões de exercício, não copie literalmente).
- Misture itens verdadeiros (true) e falsos (false) de forma equilibrada, com pegadinhas realistas do Cebraspe (inversão de regra/exceção, troca de prazos, generalizações indevidas).
- ${instrucaoDif}
- Se o PDF trouxer alguma norma claramente revogada ou desatualizada frente à legislação vigente, alerte no comentário e baseie o gabarito na norma vigente.
- No campo "referencia_legal", informe artigo/lei/súmula citado na aula ou "Material da aula".

Retorne EXCLUSIVAMENTE um objeto JSON válido (sem texto antes ou depois) com exatamente estas chaves:
- "questoes": array com exatamente ${qtd} objetos, cada um contendo:
  - "enunciado": string (afirmativa clara e autossuficiente para julgar Certo ou Errado)
  - "gabarito": boolean (true para CERTO, false para ERRADO)
  - "dificuldade": "facil" | "media" | "dificil"
  - "comentario": string (explicação objetiva justificando o gabarito com base na aula)
  - "referencia_legal": string
${instrucaoResumo}

=== TEXTO EXTRAÍDO DO PDF ===
${textoLimpo}
=== FIM DO TEXTO ===`;

    payload = {
      systemInstruction: { parts: [{ text: baseSystem }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json' }
    };
  } else {
    return res.status(400).json({ error: 'Ação inválida.' });
  }

  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: JSON.stringify(payload)
    });

    const data = await upstream.json();

    if (!upstream.ok) {
      const msg = data?.error?.message || 'Erro ao consultar a Gemini API.';
      if (upstream.status === 429) {
        return res.status(429).json({ error: 'Limite temporário da IA atingido. Aguarde alguns segundos e tente novamente.' });
      }
      return res.status(upstream.status).json({ error: msg });
    }

    const parts = data?.candidates?.[0]?.content?.parts || [];
    const rawText = parts.filter((p) => !p.thought && p.text).map((p) => p.text).join('').trim();

    if (!rawText) {
      return res.status(502).json({ error: 'A IA retornou uma resposta vazia. Tente novamente.' });
    }

    if (expectJson) {
      const cleaned = rawText.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```\s*$/i, '').trim();
      let parsed;
      try {
        parsed = JSON.parse(cleaned);
      } catch {
        return res.status(502).json({
          error: 'A resposta da IA veio incompleta ou fora do formato. Tente reduzir a quantidade de questões ou o intervalo de páginas.'
        });
      }
      if (action === 'gerar_questoes') {
        return res.status(200).json({ questoes: parsed });
      }
      if (action === 'gerar_do_pdf') {
        const lista = Array.isArray(parsed?.questoes) ? parsed.questoes : [];
        const questoesNorm = lista.map((q) => ({
          enunciado: String(q?.enunciado || '').trim(),
          gabarito: Boolean(q?.gabarito),
          dificuldade: ['facil', 'media', 'dificil'].includes(q?.dificuldade) ? q.dificuldade : 'media',
          comentario: String(q?.comentario || '').trim(),
          referencia_legal: String(q?.referencia_legal || 'Material da aula').trim()
        })).filter((q) => q.enunciado);
        const resumoNorm = parsed?.resumo && parsed.resumo.conteudo_md ? {
          conteudo_md: String(parsed.resumo.conteudo_md).trim(),
          pontos_chave: Array.isArray(parsed.resumo.pontos_chave) ? parsed.resumo.pontos_chave.map((p) => String(p).trim()).filter(Boolean) : [],
          nota_atualizacao: parsed.resumo.nota_atualizacao ? String(parsed.resumo.nota_atualizacao).trim() : null
        } : null;
        return res.status(200).json({ questoes: questoesNorm, resumo: resumoNorm });
      }
      return res.status(200).json(parsed);
    }

    return res.status(200).json({ texto: rawText });
  } catch (err) {
    return res.status(500).json({ error: 'Falha interna ao processar a IA: ' + err.message });
  }
};
