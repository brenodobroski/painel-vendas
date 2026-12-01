export async function onRequestPost(context) {
    const { request, env } = context;

    try {
        // 1. TRAVA DE SEGURANÇA: Exige o Token JWT
        const authHeader = request.headers.get('Authorization');
        if (!authHeader) {
            return new Response(JSON.stringify({ sucesso: false, erro: "Acesso Negado: Token ausente." }), { status: 401 });
        }

        // 2. VERIFICA SE A CHAVE DO SUPABASE EXISTE NAS VARIÁVEIS DE AMBIENTE
        const SUPABASE_URL = 'https://ijkzolhxuuqmkuztdliv.supabase.co';
        const SUPABASE_KEY = env.SUPABASE_CHAVE;

        if (!SUPABASE_KEY) {
            return new Response(JSON.stringify({
                sucesso: false,
                erro: "Erro no Servidor: A variável SUPABASE_CHAVE não foi configurada no Cloudflare Pages."
            }), { status: 500 });
        }

        // 3. VERIFICAÇÃO NO SUPABASE
        const authCheck = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
            headers: {
                'Authorization': authHeader,
                'apikey': SUPABASE_KEY
            }
        });

        if (!authCheck.ok) {
            const detalheErro = await authCheck.text();
            return new Response(JSON.stringify({
                sucesso: false,
                erro: "Acesso Negado: Token inválido ou expirado.",
                detalhe: detalheErro
            }), { status: 401 });
        }

        // --- SE PASSOU PELO SEGURANÇA, CONTINUA O CÁLCULO NORMALMENTE ---
        const body = await request.json();
        const { itens, descontoBase, rt, versaoCatalogo } = body;

        // Chave GET limpa para a Cache API aceitar armazenar o dicionário de custos
        const cache = caches.default;
        const cacheKey = new Request(`https://cache.climario.internal/custos?v=${encodeURIComponent(versaoCatalogo || '1')}`, {
            method: 'GET'
        });

        // 1. TENTA LER DO CACHE DA CLOUDFLARE (Gratuito e sem limite diário)
        let catalogoCustos = null;
        const cachedResponse = await cache.match(cacheKey);
        if (cachedResponse) {
            catalogoCustos = await cachedResponse.json();
        }

        // 2. CACHE VAZIO: BUSCA NO SUPABASE
        if (!catalogoCustos) {
            const respostaSupabase = await fetch(`${SUPABASE_URL}/rest/v1/produtos?select=sku,markup_base,custos(custo,verba)`, {
                method: 'GET',
                headers: {
                    'apikey': SUPABASE_KEY,
                    'Authorization': `Bearer ${SUPABASE_KEY}`
                }
            });

            if (!respostaSupabase.ok) throw new Error("Falha ao puxar custos do Supabase.");

            const dadosBrutos = await respostaSupabase.json();

            // TRAVA DE SEGURANÇA 1
            if (!Array.isArray(dadosBrutos) || dadosBrutos.length === 0) {
                throw new Error("Supabase retornou um catálogo vazio. Salvamento no cache abortado por segurança.");
            }

            // Transforma a lista do banco num Dicionário rápido
            catalogoCustos = {};
            let contagemItensValidos = 0;

            dadosBrutos.forEach(produto => {
                if (produto.sku) {
                    catalogoCustos[produto.sku] = {
                        custo: produto.custos?.custo || 0,
                        verba: produto.custos?.verba || 0,
                        markup_base: produto.markup_base
                    };
                    contagemItensValidos++;
                }
            });

            // TRAVA DE SEGURANÇA 2
            if (contagemItensValidos === 0) {
                throw new Error("Nenhum SKU válido encontrado. Salvamento no cache abortado.");
            }

            // SALVA NA CACHE API POR 24 HORAS (86400s) SEM LIMITE DE ESCRITAS
            const respostaParaCache = new Response(JSON.stringify(catalogoCustos), {
                headers: {
                    'Content-Type': 'application/json',
                    'Cache-Control': 'public, max-age=86400'
                }
            });
            context.waitUntil(cache.put(cacheKey, respostaParaCache));
        }

        // ==============================================================
        // 3. CÁLCULO DE PREÇO
        // ==============================================================
        let resultados = {};
        let custoTotalPedido = 0;
        let totalBrutoTabelaAVista = 0;
        let totalBrutoTabelaParcelado = 0;

        const MARKUP_BASE_FIXA = parseFloat(env.MARKUP_BASE_FIXA);
        const descDecimal = (parseFloat(descontoBase) || 0) / 100;
        const rtDecimal = (parseFloat(rt) || 0) / 100;
        const pagtoDecimal = 0.05;

        const descBaseNum = parseFloat(descontoBase) || 0;
        const rtNum = parseFloat(rt) || 0;

        // Regra 1: À Vista (Tira apenas a RT)
        let descProtheusAVista = descBaseNum - rtNum;
        if (descProtheusAVista < 0) descProtheusAVista = 0;

        // Regra 2: Parcelado 10x (Tira a RT e os 5% do parcelamento)
        let descProtheusParcelado = descBaseNum - rtNum - 5.00;
        if (descProtheusParcelado < 0) descProtheusParcelado = 0;

        (itens || []).forEach(itemPedido => {
            const dadosSecretos = catalogoCustos[itemPedido.sku];

            if (dadosSecretos) {
                const custo = parseFloat(dadosSecretos.custo || 0);
                const verba = parseFloat(dadosSecretos.verba || 0);
                const markupVenda = parseFloat(dadosSecretos.markup_base) || MARKUP_BASE_FIXA;

                const fatorComercialAVista = (1 - descDecimal) * (1 + (rtDecimal * 1.4));
                const fatorComercialParcelado = fatorComercialAVista * (1 + pagtoDecimal);

                const novoMarkupAVista = markupVenda * fatorComercialAVista;
                const novoMarkupParcelado = markupVenda * fatorComercialParcelado;

                let precoAVista = Math.round((custo - verba) * novoMarkupAVista * 100) / 100;
                let precoParcelado = Math.round((custo - verba) * novoMarkupParcelado * 100) / 100;

                resultados[itemPedido.sku] = {
                    precoUnitarioAVista: precoAVista,
                    precoUnitarioParcelado: precoParcelado,
                    subtotalAVista: precoAVista * (itemPedido.qtd || 0),
                    subtotalParcelado: precoParcelado * (itemPedido.qtd || 0)
                };

                if (itemPedido.qtd > 0) {
                    custoTotalPedido += (itemPedido.qtd * (custo - verba));
                    totalBrutoTabelaAVista += (itemPedido.qtd * precoAVista);
                    totalBrutoTabelaParcelado += (itemPedido.qtd * precoParcelado);
                }
            }
        });

        return new Response(JSON.stringify({
            sucesso: true,
            precos: resultados,
            totalBrutoAVista: totalBrutoTabelaAVista,
            totalBrutoParcelado: totalBrutoTabelaParcelado,
            descontoProtheusAVista: descProtheusAVista,
            descontoProtheusParcelado: descProtheusParcelado
        }), {
            headers: { 'Content-Type': 'application/json' }
        });

    } catch (error) {
        return new Response(JSON.stringify({ sucesso: false, erro: error.message }), { status: 500 });
    }
}