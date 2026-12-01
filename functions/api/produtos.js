export async function onRequestGet(context) {
    const { request, env } = context;

    try {
        // 1. TRAVA DE SEGURANÇA: Exige o Crachá (Token JWT)
        const authHeader = request.headers.get('Authorization');
        if (!authHeader) {
            return new Response(JSON.stringify({ sucesso: false, erro: "Acesso Negado." }), { status: 401 });
        }

        const SUPABASE_URL = 'https://ijkzolhxuuqmkuztdliv.supabase.co';
        const SUPABASE_KEY = env.SUPABASE_CHAVE;

        if (!SUPABASE_KEY) {
            return new Response(JSON.stringify({
                sucesso: false,
                erro: "Erro no Servidor: A variável SUPABASE_CHAVE não foi configurada no Cloudflare Pages."
            }), { status: 500 });
        }

        // Pega a versão do catálogo que o app está pedindo na URL (ex: /api/produtos?v=1777...)
        const url = new URL(request.url);
        const versaoCatalogo = url.searchParams.get('v') || '1';

        // Chave limpa (sem header Authorization) para a Cache API da Cloudflare aceitar gravar
        const cache = caches.default;
        const cacheKey = new Request(`https://cache.climario.internal/vitrine?v=${encodeURIComponent(versaoCatalogo)}`, {
            method: 'GET'
        });

        // 2. TENTA ABRIR O CACHE DA CLOUDFLARE (Gratuito e sem limite diário)
        let vitrineProdutos = null;
        const cachedResponse = await cache.match(cacheKey);
        if (cachedResponse) {
            vitrineProdutos = await cachedResponse.json();
        }

        // 3. O CACHE ESTÁ VAZIO? (Só o 1º vendedor dessa versão entra aqui)
        if (!vitrineProdutos) {
            const resposta = await fetch(`${SUPABASE_URL}/rest/v1/produtos?select=*`, {
                method: 'GET',
                headers: {
                    'apikey': SUPABASE_KEY,
                    'Authorization': `Bearer ${SUPABASE_KEY}`
                }
            });

            if (!resposta.ok) throw new Error("Falha ao puxar catálogo do banco.");

            vitrineProdutos = await resposta.json();

            if (Array.isArray(vitrineProdutos) && vitrineProdutos.length > 0) {
                // Salva na borda da Cloudflare por 24 horas (86400s) sem bloquear a resposta
                const respostaParaCache = new Response(JSON.stringify(vitrineProdutos), {
                    headers: {
                        'Content-Type': 'application/json',
                        'Cache-Control': 'public, max-age=86400'
                    }
                });
                context.waitUntil(cache.put(cacheKey, respostaParaCache));
            }
        }

        // 4. DEVOLVE A VITRINE
        return new Response(JSON.stringify({ sucesso: true, dados: vitrineProdutos }), {
            headers: { 'Content-Type': 'application/json' }
        });

    } catch (error) {
        return new Response(JSON.stringify({ sucesso: false, erro: error.message }), { status: 500 });
    }
}