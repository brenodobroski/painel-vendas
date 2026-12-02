import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js/+esm'

const SUPABASE_URL = 'https://ijkzolhxuuqmkuztdliv.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imlqa3pvbGh4dXVxbWt1enRkbGl2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzcyMjE1NTgsImV4cCI6MjA5Mjc5NzU1OH0.37ihEUrCAUHpzOymrPUTau164DXmvhhWal8uX4V0oI0'; 
const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

window.minhasSolicitacoes = []; 
window.filialVendedor = '1002'; 
window.roleUsuario = ''; // Variável global para armazenar se é Admin

// ==========================================
// FILIAIS LIBERADAS PARA ENVIO AO PROTHEUS
// Adicione os códigos das filiais neste array conforme for liberando (ex: ['1028', '1005'])
// ==========================================
const FILIAIS_LIBERADAS_PROTHEUS = ['1043','1028'];

function isFilialLiberadaProtheus() {
    const filialAtual = String(window.filialVendedor || '').trim();
    return FILIAIS_LIBERADAS_PROTHEUS.map(f => String(f).trim()).includes(filialAtual);
}

// ==========================================
// RASTREADOR DE LOCALIZAÇÃO E LOGS (ORÇAMENTO)
// ==========================================
async function registrarLogAcessoOrcamento(userId, email) {
    if (sessionStorage.getItem('log_orcamento_enviado')) return;
    try {
        // A MÁGICA: Chamamos a NOSSA API em vez de um site de terceiros
        const response = await fetch('/api/geo');
        const loc = await response.json();

        await supabase.from('logs_acesso_orcamento').insert([{
            user_id: userId,
            email: email,
            ip: loc.ip || 'Desconhecido',
            cidade: loc.city || 'Desconhecida',
            estado: loc.region || 'Desconhecido'
        }]);
        sessionStorage.setItem('log_orcamento_enviado', 'true');
    } catch (erro) {
        console.error("Erro ao registrar log de localização:", erro);
    }
}

// Verifica se quem esta logando tem conta
async function verificarAcesso() {
    const { data: { session } } = await supabase.auth.getSession();
    
    if (!session) {
        window.location.href = "login.html";
        return; 
    }

    try {
        const nomeUsuario = session.user.user_metadata?.full_name || session.user.email.split('@')[0];
        document.getElementById('perfil-nome').innerText = nomeUsuario;
        document.getElementById('perfil-email').innerText = session.user.email;
        document.getElementById('perfil-iniciais').innerText = nomeUsuario.substring(0, 2).toUpperCase();

        const { data: perfil, error } = await supabase
            .from('usuarios')
            .select('role, filial, token_sessao, rca, nome') 
            .eq('id', session.user.id)
            .single();

        if (error) {
            console.error("Erro ao buscar permissões do usuário:", error);
            return;
        }

       // --- SISTEMA ANTI-COMPARTILHAMENTO DE CONTAS ---
        const tokenLocal = localStorage.getItem('climario_token_sessao') || '';
        const ancoraAtual = obterAncoraDispositivo();
        const chaveEsperada = `${ancoraAtual}|${tokenLocal}`;
        
        // Verifica se o Supabase tem uma chave que bate perfeitamente com a soma das duas metades do PC atual
        if (!tokenLocal || (perfil.token_sessao && perfil.token_sessao !== chaveEsperada)) {
            alert("⚠️ Acesso inválido ou conta conectada em outro dispositivo. Você foi desconectado por segurança.");
            await supabase.auth.signOut();
            localStorage.removeItem('climario_token_sessao'); 
            window.location.replace("login.html");
            return;
        }

        registrarLogAcessoOrcamento(session.user.id, session.user.email);
        
        // Salvamos as credenciais globais e tratamos espaços invisíveis
        window.filialVendedor = String(perfil?.filial || '1028').trim();
        window.roleUsuario = String(perfil?.role || '').trim();
        window.rcaVendedor = String(perfil?.rca || '').trim();
        window.nomeVendedor = perfil?.nome || nomeUsuario;
        window.userIdVendedor = session.user.id;



        // Adiciona o teste de hipotese para as filiais selecionadas e para o admin
        if (window.filialVendedor === '1028'
             || window.filialVendedor === '1015'
             || window.filialVendedor === '1020' 
             || window.filialVendedor === '1043' 
             || window.filialVendedor === '1008'
             || window.filialVendedor === '1016'
             || window.filialVendedor === '1017'
             || window.filialVendedor === '1032'
             || window.filialVendedor === '1036'
             || window.roleUsuario === 'admin') {
            const boxHipotese = document.getElementById('container-teste-hipotese');
            if (boxHipotese) boxHipotese.classList.remove('hidden');
        }

        carregarMinhasSolicitacoes(session.user.id);
        verificarAvisoGlobal();

    } catch (err) {
        console.error("Erro inesperado durante a verificação de acesso:", err);
    }
}
verificarAcesso();

let usandoPlanoB = false;
let ultimaVezQueDeuFoco = 0;

// PLANO B: Só entra em ação se o Realtime falhar
async function checarAtualizacoesManualmente() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    try {
        const [resEstoque, resCustos, resPerfil] = await Promise.all([
            supabase.from('configuracoes').select('valor').eq('chave', 'versao_estoque').single(),
            supabase.from('configuracoes').select('valor').eq('chave', 'versao_catalogo').single(),
            supabase.from('usuarios').select('token_sessao').eq('id', session.user.id).single()
        ]);

        // Valida Segurança
        const tokenLocal = localStorage.getItem('climario_token_sessao') || '';
        const ancoraAtual = obterAncoraDispositivo();
        if (resPerfil.data?.token_sessao && resPerfil.data.token_sessao !== `${ancoraAtual}|${tokenLocal}`) {
            alert("⚠️ Sessão encerrada: Login detectado em outro local.");
            await supabase.auth.signOut();
            window.location.replace("login.html");
            return;
        }

        // Valida Mudanças (A função carregarProdutosSupabase já faz o resto)
        carregarProdutosSupabase(); 

    } catch (err) { console.error("Erro no monitoramento manual:", err); }
}

// PLANO A: Tenta o Realtime
async function iniciarSistemaHibrido() {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    const canalGlobal = supabase.channel('fluxo-vendas')
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'configuracoes', filter: 'chave=eq.versao_estoque' }, () => {
            console.log("⚡ Realtime: Estoque atualizado!");
            carregarProdutosSupabase(true);
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'configuracoes', filter: 'chave=eq.versao_catalogo' }, () => {
            console.log("⚡ Realtime: Preços atualizados!");
            carregarProdutosSupabase(true);
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'usuarios', filter: `id=eq.${session.user.id}` }, (payload) => {
            const tokenLocal = localStorage.getItem('climario_token_sessao') || '';
            const ancoraAtual = obterAncoraDispositivo();
            if (payload.new.token_sessao !== `${ancoraAtual}|${tokenLocal}`) {
                window.location.replace("login.html");
            }
        })

        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'solicitacoes_orcamento', filter: `vendedor_id=eq.${session.user.id}` }, (payload) => {
            const orcamentoAtualizado = payload.new;
            
            // 1. Procura na memória RAM se esse orçamento pertence à lista que está na tela
            const index = window.minhasSolicitacoes.findIndex(req => req.id === orcamentoAtualizado.id);
            
            if (index !== -1) {
                // 2. Atualiza apenas os campos que você alterou no Admin
                window.minhasSolicitacoes[index].status = orcamentoAtualizado.status;
                window.minhasSolicitacoes[index].motivo_reprovacao = orcamentoAtualizado.motivo_reprovacao;
                
                // 3. Re-desenha a tabela instantaneamente (Muda a cor visualmente)
                if (typeof renderizarMinhasSolicitacoes === 'function') {
                    renderizarMinhasSolicitacoes(window.minhasSolicitacoes);
                }
            }
        })

        .subscribe((status) => {
            if (status === 'SUBSCRIBED') {
                console.log("🟢 Conectado via Realtime.");
                
                // MÁGICA 1: A internet piscou e voltou? Desliga o Polling na hora!
                if (window.timerPollingVendedor) {
                    clearInterval(window.timerPollingVendedor);
                    window.timerPollingVendedor = null;
                    usandoPlanoB = false;
                }
                
            } else if (status === 'CHANNEL_ERROR') {
                if (!usandoPlanoB) {
                    usandoPlanoB = true;
                    console.warn("🟡 Limite atingido. Ativando Polling Inteligente.");
                    
                    window.timerPollingVendedor = setInterval(() => {
                        // MÁGICA 2: Só gasta banda se a pessoa estiver de fato olhando para a aba
                        if (document.visibilityState === 'visible') {
                            checarAtualizacoesManualmente();
                        } else {
                            console.log("💤 Aba oculta.");
                        }
                    }, 60000);

                    window.addEventListener('focus', () => {
                        if (Date.now() - ultimaVezQueDeuFoco > 30000) {
                            ultimaVezQueDeuFoco = Date.now();
                            checarAtualizacoesManualmente();
                        }
                    });
                }
            } else if (status === 'CLOSED' || status === 'TIMED_OUT') {
                console.log("💤 Realtime em pausa pelo navegador. Aguardando reconexão...");
            }
        });
}

// Inicia o motor assim que carregar
iniciarSistemaHibrido();

// Elementos
const caixaMarca = document.getElementById('marca-condensadora');
const containerTabela = document.getElementById('container-tabela');
const corpoTabela = document.getElementById('corpo-tabela');
const cardEvap = document.getElementById('card-evaporadoras');
const containerEvap = document.getElementById('container-tabela-evap');
const corpoEvap = document.getElementById("corpo-tabela-evap");
const avisoEvap = document.getElementById("aviso-evap");
const btnFinalizar = document.getElementById('btn-finalizar');
const totalExibicao = document.getElementById('resumo-total'); 
const listaResumo = document.getElementById('lista-itens-resumo'); 
const btnLogout = document.getElementById('btn-logout');

let produtos = [];
let primeiraCargaFeita = false;
function isProdutoPromocao(item) {
    if (!item) return false;
    return String(item.promocao || item.PROMOCAO || '').trim() === '*';
}

// ==========================================
// ESTADO DE COTAÇÕES SIMULTÂNEAS POR MARCA
// ==========================================
window.cotacoesPorMarca = {}; // Ex: { SAMSUNG: { itens: { '41851': 2 }, hipotese: '' }, LG: { ... } }

function salvarEstadoMarcaAtual() {
    const marca = String(document.getElementById('marca-condensadora')?.value || '').trim().toUpperCase();
    if (!marca) return;

    const itensSalvos = {};
    document.querySelectorAll('.qtd-input').forEach(input => {
        const qtd = parseInt(input.value) || 0;
        const sku = String(input.getAttribute('data-sku') || '').trim();
        if (qtd > 0 && sku) {
            itensSalvos[sku] = qtd;
        }
    });

    window.cotacoesPorMarca[marca] = {
        itens: itensSalvos,
        hipotese: document.getElementById('input-evidencia')?.value || '',
        tipoAlvo: document.getElementById('tipo-alvo-hipotese')?.value || 'avista'
    };

    atualizarBadgesAbas();
}

function atualizarBadgesAbas() {
    document.querySelectorAll('.tab-marca').forEach(btn => {
        const marca = String(btn.getAttribute('data-marca') || '').trim().toUpperCase();
        const badge = btn.querySelector('.badge-qtd-marca');
        if (!badge) return;

        const itensMarca = window.cotacoesPorMarca[marca]?.itens || {};
        const totalPecas = Object.values(itensMarca).reduce((acc, q) => acc + (parseInt(q) || 0), 0);

        if (totalPecas > 0) {
            badge.innerText = totalPecas;
            badge.classList.remove('hidden');
        } else {
            badge.innerText = '0';
            badge.classList.add('hidden');
        }
    });
}

// ==========================================
// CACHE LOCAL DE PREÇOS CALCULADOS
// ==========================================
window._cachePrecosMemoria = window._cachePrecosMemoria || {};

function obterChaveCachePrecos() {
    const descontoBase = parseFloat(document.getElementById('input-desconto')?.value) || 0;
    const rt = parseFloat(document.getElementById('input-rt')?.value) || 0;
    const versao = localStorage.getItem('climario_versao_catalogo') || '1';
    return `climario_precos_v${versao}_d${descontoBase}_rt${rt}`;
}

function lerCachePrecosAtual() {
    const chave = obterChaveCachePrecos();
    if (window._cachePrecosMemoria[chave]) {
        return window._cachePrecosMemoria[chave];
    }
    try {
        const salvo = sessionStorage.getItem(chave);
        if (salvo) {
            const parsed = JSON.parse(salvo);
            window._cachePrecosMemoria[chave] = parsed;
            return parsed;
        }
    } catch (e) {}
    return {};
}

function salvarCachePrecosAtual(chave, novosPrecos) {
    if (!novosPrecos) return;
    const atual = window._cachePrecosMemoria[chave] || {};
    const mesclado = { ...atual, ...novosPrecos };
    window._cachePrecosMemoria[chave] = mesclado;
    try {
        sessionStorage.setItem(chave, JSON.stringify(mesclado));
    } catch (e) {}
}

function formatarCelulaPrecoInicial(valor) {
    if (typeof valor === 'number' && valor > 0) {
        return valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    }
    return `<span class="inline-block w-16 h-3.5 bg-slate-200 animate-pulse rounded-md align-middle"></span>`;
}

function gerarHtmlBadgeEstoque(produto) {
    const estoque = parseInt(produto?.estoque ?? produto?.ESTOQUE ?? 0) || 0;
    return `<span class="font-mono font-bold text-slate-700">${estoque}</span>`;
}

function aplicarEstiloPromocaoLinha(tr, produto) {
    if (!tr) return;

    const emPromocao = typeof isProdutoPromocao === 'function' && isProdutoPromocao(produto);
    const primeiraCelula = tr.querySelector('td:first-child');
    const containerEquipamento = tr.querySelector('.equipamento-wrapper') || tr.children[2];

    const seloAntigo = tr.querySelector('.badge-promo-linha');
    if (seloAntigo) seloAntigo.remove();

    if (emPromocao) {
        tr.classList.remove('bg-white');
        tr.classList.add('bg-amber-50/25', 'hover:bg-amber-50/50');

        if (primeiraCelula) {
            primeiraCelula.classList.add('border-l-4', 'border-l-amber-500');
        }

        if (containerEquipamento) {
            const badge = document.createElement('span');
            badge.className = 'badge-promo-linha inline-flex items-center gap-1 shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide bg-amber-100 text-amber-800 border border-amber-200';
            badge.innerHTML = '<i class="fas fa-tag text-[9px] text-amber-600"></i> Promo';
            containerEquipamento.appendChild(badge);
        }
    } else {
        tr.classList.remove('bg-amber-50/25', 'hover:bg-amber-50/50');
        tr.classList.add('bg-white');

        if (primeiraCelula) {
            primeiraCelula.classList.remove('border-l-4', 'border-l-amber-500');
        }
    }
}

function extrairBtuOrdenacao(produto) {
    const btuCampo = parseInt(produto?.btu || produto?.BTU || produto?.capacidade || 0);
    if (btuCampo > 0) return btuCampo;

    const desc = String(produto?.produto || produto?.DESCRIÇÃO || '').toUpperCase();
    const matchMilhar = desc.match(/(\d{2,3})[.,](\d{3})/);
    if (matchMilhar) return parseInt(matchMilhar[1] + matchMilhar[2]);

    const matchDireto = desc.match(/\b(7000|9000|12000|14000|15000|16000|18000|20000|21000|22000|24000|27000|28000|30000|34000|36000|42000|48000|54000|60000)\b/);
    if (matchDireto) return parseInt(matchDireto[1]);

    const matchK = desc.match(/\b(\d{1,2})\s*K\b/);
    if (matchK) return parseInt(matchK[1]) * 1000;

    return 999999;
}

function ordenarCondensadoras(listaItens) {
    return [...listaItens].sort((a, b) => {
        const btuA = extrairBtuOrdenacao(a);
        const btuB = extrairBtuOrdenacao(b);
        if (btuA !== btuB) return btuA - btuB;

        const descA = String(a?.produto || a?.DESCRIÇÃO || '');
        const descB = String(b?.produto || b?.DESCRIÇÃO || '');
        return descA.localeCompare(descB, 'pt-BR');
    });
}

function obterPrioridadeEvaporadora(produto, listaCompleta = []) {
    const desc = String(produto?.produto || produto?.DESCRIÇÃO || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
    const tipoCampo = String(produto?.tipo || produto?.categoria || produto?.subtipo || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase();
    const marca = String(produto?.marca || produto?.MARCA || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toUpperCase()
        .trim();

    const texto = `${desc} ${tipoCampo}`;

    const isGrelha = /\b(GRELHA|PAINEL)\b/.test(texto);
    const is1Via = /\b(1\s*V|1\s*VIA|1-VIA|1_VIA|CASSETE\s*1|K7\s*1)\b/.test(texto);
    const is4Vias = /\b(4\s*V|4\s*VIAS|4-VIAS|4_VIAS|CASSETE\s*4|K7\s*4|MINI\s*CASSETE|CASSETE\s*COMPACTO)\b/.test(texto);

    // 4. Grelhas conectadas no K7 1V
    // 6. Grelhas conectadas no K7 4V
    if (isGrelha) {
        if (is1Via) return 4;
        if (is4Vias) return 6;

        const refPai = String(produto?.sku_pai || produto?.vinculo || produto?.evaporadora_sku || '').trim();
        if (refPai && listaCompleta.length > 0) {
            const pai = listaCompleta.find(item => String(item?.sku || item?.SKU || '').trim() === refPai);
            if (pai) {
                const descPai = String(pai?.produto || pai?.DESCRIÇÃO || '').toUpperCase();
                if (/\b(1\s*V|1\s*VIA|1-VIA|CASSETE\s*1|K7\s*1)\b/.test(descPai)) return 4;
            }
        }
        return 6;
    }

    // 2. Blacks (inclui LG Artcool e Gree Diamond, avaliados antes de HW)
    const isBlackPadrao = /\b(BLACK|PRETO|PRETA)\b/.test(texto);
    const isLgArtcool = (marca.includes('LG') || !marca) && /\bART\s*COOL\b/.test(texto);
    const isGreeDiamond = (marca.includes('GREE') || !marca) && /\bDIAMOND\b/.test(texto);

    if (isBlackPadrao || isLgArtcool || isGreeDiamond) return 2;

    // 1. HW (Hi-Wall)
    if (/\b(HW|HI\s*WALL|HI-WALL|WINDFREE)\b/.test(texto)) return 1;

    // 3. K7 1V
    if (is1Via) return 3;

    // 5. K7 4V
    if (is4Vias || /\b(K7|CASSETE)\b/.test(texto)) return 5;

    // 7. Outros (Duto, Piso-Teto, Console, etc.)
    return 7;
}

function ordenarEvaporadoras(listaItens) {
    return [...listaItens].sort((a, b) => {
        const prioA = obterPrioridadeEvaporadora(a, listaItens);
        const prioB = obterPrioridadeEvaporadora(b, listaItens);
        if (prioA !== prioB) return prioA - prioB;

        const btuA = extrairBtuOrdenacao(a);
        const btuB = extrairBtuOrdenacao(b);
        if (btuA !== btuB) return btuA - btuB;

        const descA = String(a?.produto || a?.DESCRIÇÃO || '');
        const descB = String(b?.produto || b?.DESCRIÇÃO || '');
        return descA.localeCompare(descB, 'pt-BR');
    });
}

window.fecharDropdownsSkuTabela = function() {
    document.querySelectorAll('.sku-dropdown-menu').forEach(menu => {
        menu.classList.add('hidden');
    });
    document.querySelectorAll('.sku-chevron').forEach(icon => {
        icon.classList.remove('rotate-180');
    });
};

window.toggleDropdownSkuTabela = function(event, trId) {
    event.stopPropagation();

    const tr = document.getElementById(trId);
    if (!tr) return;

    const trigger = tr.querySelector('.sku-dropdown-trigger');
    const menu = tr.querySelector('.sku-dropdown-menu');
    const chevron = tr.querySelector('.sku-chevron');
    if (!trigger || !menu) return;

    const estavaAberto = !menu.classList.contains('hidden');
    window.fecharDropdownsSkuTabela();

    if (estavaAberto) return;

    // Posiciona via fixed para não ser cortado pelo overflow-y-auto da tabela
    const rect = trigger.getBoundingClientRect();
    menu.style.minWidth = `${Math.max(rect.width, 105)}px`;
    menu.style.left = `${rect.left}px`;
    menu.classList.remove('hidden');

    const alturaMenu = menu.offsetHeight || 160;
    const espacoAbaixo = window.innerHeight - rect.bottom;

    if (espacoAbaixo < alturaMenu + 12 && rect.top > alturaMenu + 12) {
        menu.style.top = `${rect.top - alturaMenu - 4}px`;
    } else {
        menu.style.top = `${rect.bottom + 4}px`;
    }

    if (chevron) chevron.classList.add('rotate-180');
};

window.selecionarSkuTabela = function(event, trId, novoSku) {
    event.stopPropagation();

    const tr = document.getElementById(trId);
    if (!tr) return;

    const textoTrigger = tr.querySelector('.sku-selected-text');
    if (textoTrigger) textoTrigger.innerText = novoSku;

    tr.querySelectorAll('.sku-dropdown-option').forEach(opt => {
        const isAtivo = opt.getAttribute('data-sku-option') === novoSku;
        const checkIcon = opt.querySelector('.sku-check');
        if (isAtivo) {
            opt.classList.add('bg-blue-50', 'text-blue-700');
            opt.classList.remove('text-slate-700');
            if (checkIcon) checkIcon.classList.remove('hidden');
        } else {
            opt.classList.remove('bg-blue-50', 'text-blue-700');
            opt.classList.add('text-slate-700');
            if (checkIcon) checkIcon.classList.add('hidden');
        }
    });

    window.fecharDropdownsSkuTabela();
    window.atualizarLinhaDaTabela(novoSku, trId);
};

if (!window._eventosSkuDropdownRegistrados) {
    window._eventosSkuDropdownRegistrados = true;
    document.addEventListener('click', () => window.fecharDropdownsSkuTabela());
    window.addEventListener('scroll', () => window.fecharDropdownsSkuTabela(), true);
    window.addEventListener('resize', () => window.fecharDropdownsSkuTabela());
}

function atualizarEstiloSelectMarcas() {
    const marcasComPromo = new Set(
        (produtos || [])
            .filter(isProdutoPromocao)
            .map(p => String(p.marca || p.MARCA || '').trim().toUpperCase())
            .filter(Boolean)
    );

    document.querySelectorAll('.tab-marca').forEach(btn => {
        const marcaTab = String(btn.getAttribute('data-marca') || '').trim().toUpperCase();
        const temPromo = marcasComPromo.has(marcaTab);
        let tagPromo = btn.querySelector('.tag-promo-marca');

        if (temPromo && !tagPromo) {
            tagPromo = document.createElement('span');
            tagPromo.className = 'tag-promo-marca inline-flex items-center text-amber-500';
            tagPromo.title = 'Marca com itens em promoção';
            tagPromo.innerHTML = '<i class="fas fa-tag text-[10px]"></i>';
            btn.insertBefore(tagPromo, btn.querySelector('.badge-qtd-marca'));
        } else if (!temPromo && tagPromo) {
            tagPromo.remove();
        }
    });
}

window.limparCotacaoMarca = function(marca) {
    const m = String(marca || document.getElementById('marca-condensadora')?.value || '').trim().toUpperCase();
    delete window.cotacoesPorMarca[m];

    const inputEvidencia = document.getElementById('input-evidencia');
    if (inputEvidencia) inputEvidencia.value = '';

    document.querySelectorAll('.qtd-input').forEach(inp => { inp.value = ''; });
    atualizarBadgesAbas();
    renderizarResumoVazio();
};

window.limparTodasAsCotacoes = function() {
    window.cotacoesPorMarca = {};

    const inputEvidencia = document.getElementById('input-evidencia');
    if (inputEvidencia) inputEvidencia.value = '';

    document.querySelectorAll('.qtd-input').forEach(inp => { inp.value = ''; });
    atualizarBadgesAbas();
    renderizarResumoVazio();
};

async function carregarProdutosSupabase(forcarBaixar = false) {
    try {
        // 1. Puxa as duas versões do banco para saber o que mudou
        const [resEstoque, resCustos] = await Promise.all([
            supabase.from('configuracoes').select('valor').eq('chave', 'versao_estoque').single(),
            supabase.from('configuracoes').select('valor').eq('chave', 'versao_catalogo').single()
        ]);

        const vEstoqueNuvem = resEstoque.data?.valor || '1';
        const vCustosNuvem = resCustos.data?.valor || '1';
        
        // Criamos uma "Versão Combinada" para a Cloudflare saber que algo mudou (estoque ou preço)
        const vCombinada = `${vEstoqueNuvem}_${vCustosNuvem}`;

        const cache = localStorage.getItem('climario_catalogo_produtos');
        const vEstoqueLocal = localStorage.getItem('climario_versao_estoque');
        const vCustosLocal = localStorage.getItem('climario_versao_catalogo');

        // Se nada mudou e já temos cache, não gasta internet
        if (!forcarBaixar && cache && vEstoqueLocal === vEstoqueNuvem && vCustosLocal === vCustosNuvem) {
            produtos = JSON.parse(cache);
            atualizarEstiloSelectMarcas(); // <--- ADICIONADO
            console.log(`📦 Estoque e Preços carregados do Cache.`);
            
            // 🔥 SÓ ATUALIZA A TELA SE FOR A PRIMEIRA VEZ QUE ABRE O SISTEMA
            if (!primeiraCargaFeita) {
                primeiraCargaFeita = true;
                if (caixaMarca && caixaMarca.value) caixaMarca.dispatchEvent(new Event('change'));
            }
            return;
        }

        console.log("🔄 Atualização detectada. Baixando novos dados da Cloudflare...");

        const { data: { session } } = await supabase.auth.getSession();
        
        // Chamamos a Cloudflare enviando a versão combinada para quebrar o cache dela também
        const resposta = await fetch(`/api/produtos?v=${vCombinada}`, {
            method: 'GET',
            headers: { 'Authorization': `Bearer ${session.access_token}` }
        });

        const resJson = await resposta.json();
        if (!resJson.sucesso) throw new Error("Falha ao baixar catálogo.");

        produtos = resJson.dados;
        atualizarEstiloSelectMarcas(); // <--- ADICIONADO

        // Salva tudo localmente para a próxima vez
        localStorage.setItem('climario_catalogo_produtos', JSON.stringify(produtos));
        localStorage.setItem('climario_versao_estoque', vEstoqueNuvem);
        localStorage.setItem('climario_versao_catalogo', vCustosNuvem);

        primeiraCargaFeita = true;
        if (caixaMarca && caixaMarca.value) caixaMarca.dispatchEvent(new Event('change'));
        console.log("✅ Sistema atualizado com sucesso!");

        if (typeof window.checarEPreencherRefazer === 'function') {
            window.checarEPreencherRefazer();
        }

    } catch (error) {
        console.error("Erro ao carregar produtos:", error);
    }
}
carregarProdutosSupabase();

// ==========================================
// AGENDAMENTO DE TRÂNSITO
// ==========================================
let agendamentoMap = {};

async function carregarAgendamento() {
    try {
        const { data, error } = await supabase
            .from('agendamento_transito')
            .select('sku, quantidade, quinzena');

        if (error) throw error;

        agendamentoMap = {};
        (data || []).forEach(item => {
            agendamentoMap[String(item.sku).trim()] = {
                quantidade: item.quantidade,
                quinzena:   item.quinzena
            };
        });

        console.log(`🚚 ${Object.keys(agendamentoMap).length} SKUs em trânsito carregados.`);
    } catch (err) {
        console.error("Erro ao carregar agendamento:", err);
    }
}
carregarAgendamento();

// Retorna o HTML do badge de disponibilidade de um SKU
function badgeEstoque(sku, estoqueQtd) {
    const qtd = parseInt(estoqueQtd) || 0;
    if (qtd > 0) {
        return `<span class="inline-block text-green-700 text-[10px] font-medium whitespace-nowrap">● Pronta Entrega</span>`;
    }
    const agendado = agendamentoMap[String(sku).trim()];
    if (agendado) {
        return `<span class="inline-block text-amber-700 text-[10px] font-medium whitespace-nowrap">● ${agendado.quinzena}</span>`;
    }
    return `<span class="inline-block text-slate-400 text-[10px] italic whitespace-nowrap">A confirmar</span>`;
}

window.forcarAtualizacaoSistema = function() {
    localStorage.removeItem('climario_versao_catalogo');
    window.location.reload(); 
};

// ==========================================
// FAMILIAS E REGRAS
// ==========================================
let familiasConfig = {};
let _promiseFamilias = null;

async function carregarFamilias() {
    try {
        const { data, error } = await supabase
            .from('familias_sku')
            .select('nome, skus')
            .order('nome');

        if (error) throw error;

        familiasConfig = {};
        (data || []).forEach(f => {
            familiasConfig[f.nome] = (f.skus || []).map(String);
        });

        console.log(`✅ ${Object.keys(familiasConfig).length} famílias carregadas do banco.`);
    } catch (err) {
        console.error("Erro ao carregar famílias:", err);
    }
}

// Garante que famílias estejam prontas antes de renderizar a tabela
function garantirFamilias() {
    if (!_promiseFamilias) _promiseFamilias = carregarFamilias();
    return _promiseFamilias;
}
garantirFamilias(); // kick-off na inicialização

const regrasAcessorios = {
    "41851": ["17105" , "14412"],
    "41797": ["17105" , "14412"], "41796": ["17105" , "14412"], 
    "44610": ["14407" , "14412"], "29761": ["14407" , "14412"], "47977": ["14407" , "14412"], 
    "44611": ["14407" , "14412"], "43406": ["14407" , "14412"], "29762": ["14407" , "14412"], 
    "47978": ["16506" , "14412"], "42647": ["16506" , "14412"], "29763": ["16506" , "14412"], 
    "43408": ["16506" , "14412"], "42328": ["16506" , "14412"], "18517": ["30405"], 
    "17465": ["30405"], "43244": ["42443"], "5844": ["7443", "5849"], "5845": ["7443", "5849"], 
    "5846": ["7443", "5849"], "5847": ["7443", "5849"], "10178": ["10181"], "10179": ["10181"], 
    "10180": ["10181"], "35850": ["35857"], "35852": ["35858"], "34513": ["34499"], 
    "34514": ["34499"], "34496": ["34499"], "34492": ["34499"], "10576": ["10579"], 
    "10577": ["10579"], "10578": ["10579"] 
};

// Logout
if (btnLogout) {
    btnLogout.addEventListener('click', async () => {
        await supabase.auth.signOut();
        window.location.href = "login.html";
    });
}

// ==========================================
// CÁLCULO SEGURO VIA API E DEBOUNCE
// ==========================================
let timerCalculo = null;

async function buscarPrecosBaseTabela(skusParaBuscar) {
    if(!skusParaBuscar || skusParaBuscar.length === 0) return;
    
    const descontoBase = parseFloat(document.getElementById('input-desconto').value) || 0;
    const rt = parseFloat(document.getElementById('input-rt').value) || 0;
    const versaoAtual = localStorage.getItem('climario_versao_catalogo') || '1';

    const pseudoCarrinho = skusParaBuscar.map(sku => ({ sku: sku, qtd: 1 }));

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return;

    try {
        const resposta = await fetch('/api/calcular', {
            method: 'POST',
            headers: { 
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}` 
            },
            body: JSON.stringify({ 
                itens: pseudoCarrinho, 
                descontoBase, 
                rt, 
                versaoCatalogo: versaoAtual 
            })
        });
        
        const dados = await resposta.json();
        
        if (dados.sucesso) {
            skusParaBuscar.forEach(sku => {
                const inputElement = document.querySelector(`.qtd-input[data-sku="${sku}"]`);
                if (inputElement) {
                    const tr = inputElement.closest('tr');
                    const tdAvista = tr.querySelector('.preco-avista-col');
                    const tdParcelado = tr.querySelector('.preco-parcelado-col');
                    if (tdAvista && dados.precos[sku]) {
                        tdAvista.innerText = dados.precos[sku].precoUnitarioAVista.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                    }
                    if (tdParcelado && dados.precos[sku]) {
                        tdParcelado.innerText = dados.precos[sku].precoUnitarioParcelado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                    }
                }
            });
        }
    } catch (e) {
        console.error("Erro ao buscar preços base:", e);
    }
}

window.agendarCalculoAPI = function() {
    clearTimeout(timerCalculo);
    
    const totalExibicao = document.getElementById('resumo-total');
    if (totalExibicao) totalExibicao.classList.add('opacity-40', 'transition-opacity');
    
    timerCalculo = setTimeout(async () => {
        await executarCalculoSeguro();
    }, 250);
};

async function executarCalculoSeguro() {
    const modoDesconto = document.getElementById('modo-desconto')?.value || 'geral';
    const descontoBase = parseFloat(document.getElementById('input-desconto')?.value) || 0;
    const rt = parseFloat(document.getElementById('input-rt')?.value) || 0;
    const versaoAtual = localStorage.getItem('climario_versao_catalogo') || '1';

    // Limite de desconto automático
    const limiteAlcada = 24.99;

    const msgHipotese = document.getElementById('msg-hipotese');
    const textoDescGeral = document.getElementById('texto-input-desconto');
    const textoDescIndiv = document.getElementById('texto-input-desconto-individual');
    const textoDescontoVisual = modoDesconto === 'individual' ? textoDescIndiv : textoDescGeral;
    const badgeDescontoAtivo = document.getElementById('badge-desconto-ativo');

    // Limpa destaque residual do seletor que não está ativo no momento
    const outroTextoDesc = modoDesconto === 'individual' ? textoDescGeral : textoDescIndiv;
    if (outroTextoDesc) {
        outroTextoDesc.style.color = '';
        outroTextoDesc.style.fontWeight = '';
    }

    if (badgeDescontoAtivo) {
        const descFormatadoBadge = descontoBase.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
        badgeDescontoAtivo.innerText = `Desc: ${descFormatadoBadge}%`;
    }

    if (descontoBase <= limiteAlcada) {
        window.testeHipoteseAtivo = false;
        if (msgHipotese) {
            msgHipotese.classList.add('hidden');
            msgHipotese.classList.remove('text-red-600');
        }
        if (textoDescontoVisual) {
            textoDescontoVisual.style.color = '';
            textoDescontoVisual.style.fontWeight = '';
        }
        if (badgeDescontoAtivo) {
            badgeDescontoAtivo.className = 'text-[11px] font-mono font-bold bg-slate-200 text-slate-700 px-2 py-0.5 rounded-sm';
        }
    } else {
        window.testeHipoteseAtivo = true;
        if (msgHipotese) {
            msgHipotese.innerText = `⚠️ Requer aprovação comercial.`;
            msgHipotese.classList.remove('hidden', 'text-green-600');
            msgHipotese.classList.add('text-red-600');
        }
        if (textoDescontoVisual) {
            textoDescontoVisual.style.color = '#dc2626';
            textoDescontoVisual.style.fontWeight = '900';
        }
        if (badgeDescontoAtivo) {
            badgeDescontoAtivo.className = 'text-[11px] font-mono font-bold bg-red-100 text-red-700 px-2 py-0.5 rounded-sm';
        }
    }

    const selectUf = document.getElementById('select-uf');
    const percentualFrete = selectUf ? parseFloat(selectUf.value) || 0 : 0;

    let percentualDescontoFinal = descontoBase - rt;
    if (percentualDescontoFinal < 0) percentualDescontoFinal = 0;

    const labelDescontoFinal = document.getElementById('label-desconto-final');
    if (labelDescontoFinal) labelDescontoFinal.innerText = `${percentualDescontoFinal.toFixed(2)}%`;

    let carrinho = [];
    let totalBtuCond = 0;
    let totalBtuEvap = 0;
    let itensMapeados = [];

    const inputsAtualizados = document.querySelectorAll('.qtd-input');

    inputsAtualizados.forEach(input => {
        const quantidade = parseInt(input.value) || 0;
        const skuBuscado = input.getAttribute('data-sku');

        // Manda todos os itens visíveis para garantir atualização de preço na tabela
        carrinho.push({ sku: skuBuscado, qtd: quantidade });

        if (quantidade > 0) {
            const produtoData = produtos.find(p => String(p.sku || p.SKU).trim() === String(skuBuscado).trim());
            if (produtoData) {
                const tipoItem = String(produtoData.tipo || produtoData.TIPO || "ITEM").toUpperCase();
                const capacidadeBtu = parseInt(produtoData.capacidade || produtoData.CAPACIDADE) || 0;

                if (tipoItem.includes('CONDENSADORA')) totalBtuCond += (quantidade * capacidadeBtu);
                else if (tipoItem.includes('EVAPORADORA')) totalBtuEvap += (quantidade * capacidadeBtu);

                const estoqueItem = parseInt(produtoData.estoque || produtoData.ESTOQUE || 0);
                const agendadoItem = agendamentoMap[String(skuBuscado).trim()];
                let disponibilidadeItem;
                if (estoqueItem > 0)   disponibilidadeItem = { texto: 'Pronta Entrega', cor: 'green' };
                else if (agendadoItem) disponibilidadeItem = { texto: agendadoItem.quinzena, cor: 'amber' };
                else                   disponibilidadeItem = { texto: 'A Confirmar', cor: 'red' };

                itensMapeados.push({
                    codigo: skuBuscado,
                    descricao: produtoData.produto || produtoData.DESCRIÇÃO || "Item",
                    modelo: produtoData["codfab"] || produtoData["codigo fabricante"] || produtoData.MODELO || "-",
                    qtd: quantidade,
                    estoque: estoqueItem,
                    disponibilidade: disponibilidadeItem
                });
            }
        }
    });

    // Aquece o cache com os SKUs das outras marcas (qtd: 0 não altera os totais na API)
    const chaveCacheAtual = obterChaveCachePrecos();
    const cacheExistente = lerCachePrecosAtual();
    const skusNoCarrinho = new Set(carrinho.map(i => String(i.sku).trim()));

    (produtos || []).forEach(p => {
        const s = String(p.sku || p.SKU || '').trim();
        if (s && !skusNoCarrinho.has(s) && !cacheExistente[s]) {
            carrinho.push({ sku: s, qtd: 0 });
            skusNoCarrinho.add(s);
        }
    });

    if (carrinho.length === 0) {
        renderizarResumoVazio();
        return;
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
        alert("Sua sessão expirou por inatividade. Faça login novamente.");
        window.location.reload();
        return;
    }

    try {
        const resposta = await fetch('/api/calcular', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${session.access_token}`
            },
            body: JSON.stringify({
                itens: carrinho,
                descontoBase: descontoBase,
                rt: rt,
                versaoCatalogo: versaoAtual
            })
        });

        const dadosAPI = await resposta.json();

        if (!dadosAPI.sucesso) throw new Error(dadosAPI.erro || "Falha na API de Cálculo");

        // Salva todos os preços retornados (de todas as marcas) no cache local
        salvarCachePrecosAtual(chaveCacheAtual, dadosAPI.precos);

        // 1. Atualiza todos os preços da tabela da marca ativa
        Object.keys(dadosAPI.precos).forEach(sku => {
            const infoPreco = dadosAPI.precos[sku];
            const inputQtd = document.querySelector(`.qtd-input[data-sku="${sku}"]`);
            if (inputQtd) {
                const tr = inputQtd.closest('tr');
                if (tr) {
                    const tdAvista = tr.querySelector('.preco-avista-col');
                    const tdParcelado = tr.querySelector('.preco-parcelado-col');
                    if (tdAvista) tdAvista.innerText = infoPreco.precoUnitarioAVista.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                    if (tdParcelado) tdParcelado.innerText = infoPreco.precoUnitarioParcelado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
                }
            }
        });

        // 2. Se não houver nenhum item com quantidade > 0 na marca ativa, zera o resumo
        if (itensMapeados.length === 0) {
            renderizarResumoVazio();
            const totalExib = document.getElementById('resumo-total-avista');
            if (totalExib?.parentElement?.parentElement) {
                totalExib.parentElement.parentElement.classList.remove('opacity-40');
            }
            return;
        }

        let itensHtml = "";
        let itensParaImpressao = [];

        itensMapeados.forEach(itemPub => {
            const infoPreco = dadosAPI.precos[itemPub.codigo];
            if (infoPreco) {
                itemPub.valorUnitarioAVista = infoPreco.precoUnitarioAVista;
                itemPub.subtotalAVista = infoPreco.subtotalAVista;
                itemPub.valorUnitarioParcelado = infoPreco.precoUnitarioParcelado;
                itemPub.subtotalParcelado = infoPreco.subtotalParcelado;
                itensParaImpressao.push(itemPub);

                itensHtml += `
                    <div class="flex justify-between items-start bg-white p-2.5 rounded-sm border border-slate-200">
                        <div class="flex flex-col flex-1 pr-2">
                            <div class="flex justify-between items-start gap-2 mb-1">
                                <span class="text-[12px] font-bold text-slate-900 leading-tight">${itemPub.descricao}</span>
                                <span class="text-[11px] font-mono font-bold text-slate-500 shrink-0">SKU: ${itemPub.codigo}</span>
                            </div>
                            <span class="text-[11px] text-slate-500">Qtd: <b class="text-slate-700">${itemPub.qtd}</b></span>
                        </div>
                    </div>`;
            }
        });

        const subtotalAVista = Math.round((dadosAPI.totalBrutoAVista || 0) * 100) / 100;
        const subtotalParcelado = Math.round((dadosAPI.totalBrutoParcelado || 0) * 100) / 100;

        let freteAVista = Math.round(subtotalAVista * (percentualFrete / 100) * 100) / 100;
        let freteParcelado = Math.round(subtotalParcelado * (percentualFrete / 100) * 100) / 100;

        let totalFinalAVista = Math.round((subtotalAVista + freteAVista) * 100) / 100;
        let totalFinalParcelado = Math.round((subtotalParcelado + freteParcelado) * 100) / 100;

        let valorFrete = freteParcelado;

        if (window.testeHipoteseAtivo) {
            const inputEvidencia = document.getElementById('input-evidencia');
            const tipoAlvo = document.getElementById('tipo-alvo-hipotese')?.value;
            const valorEvidenciaBruto = parseFloat(inputEvidencia?.value);

            if (valorEvidenciaBruto > 0) {
                if (tipoAlvo === 'avista') {
                    const diff = Math.abs(totalFinalAVista - valorEvidenciaBruto);
                    if (diff > 0 && diff <= 5.00) {
                        totalFinalAVista = valorEvidenciaBruto;
                        totalFinalParcelado = Math.round((totalFinalAVista * 1.05) * 100) / 100;
                    }
                } else if (tipoAlvo === 'parcelado') {
                    const diff = Math.abs(totalFinalParcelado - valorEvidenciaBruto);
                    if (diff > 0 && diff <= 5.00) {
                        totalFinalParcelado = valorEvidenciaBruto;
                        totalFinalAVista = Math.round((totalFinalParcelado / 1.05) * 100) / 100;
                    }
                }
            }
        }

        let simultaneidade = totalBtuCond > 0 ? (totalBtuEvap / totalBtuCond) * 100 : 0;

        const textoUf = document.getElementById('texto-select-uf')?.innerText || 'SP';
        const dataHoje = new Date();
        const dataValidade = new Date(dataHoje);
        dataValidade.setDate(dataHoje.getDate() + 3);
        const marcaSelecionada = document.getElementById('marca-condensadora').value || "";
        const marcaBaseParaLogo = marcaSelecionada.split(' ')[0].toLowerCase();
        const nomeVendedorAtual = document.getElementById('perfil-nome').innerText || "Vendedor Climario";

        window.dadosParaOrcamento = {
            itens: itensParaImpressao,
            totalBrutoAVista: subtotalAVista,
            totalBrutoParcelado: subtotalParcelado,
            totalGeralAVista: totalFinalAVista,
            totalGeralParcelado: totalFinalParcelado,
            valorFrete: valorFrete,
            percentualFrete: percentualFrete,
            percentualDesconto: percentualDescontoFinal,

            descontoProtheusAVista: dadosAPI.descontoProtheusAVista,
            descontoProtheusParcelado: dadosAPI.descontoProtheusParcelado,

            descontoBaseOriginal: descontoBase,
            rt: rt,
            ufDestino: textoUf,
            totalBtuCond: totalBtuCond,
            totalBtuEvap: totalBtuEvap,
            simultaneidade: simultaneidade,
            dataEmissao: dataHoje.toLocaleDateString('pt-BR'),
            dataValidade: dataValidade.toLocaleDateString('pt-BR'),
            vendedor: nomeVendedorAtual,
            marcaNome: marcaSelecionada,
            marcaLogo: marcaBaseParaLogo
        };

        const listaResumo = document.getElementById('lista-itens-resumo');
        if (listaResumo) listaResumo.innerHTML = itensHtml;

        const elFrete = document.getElementById('resumo-frete');
        if (elFrete) elFrete.innerText = '+ ' + valorFrete.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

        const totalExibicao = document.getElementById('resumo-total-avista');
        if (totalExibicao) {
            totalExibicao.innerText = totalFinalAVista.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

            const totalParceladoExib = document.getElementById('resumo-total-parcelado');
            if (totalParceladoExib) totalParceladoExib.innerText = totalFinalParcelado.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

            if (totalExibicao.parentElement && totalExibicao.parentElement.parentElement) {
                totalExibicao.parentElement.parentElement.classList.remove('opacity-40');
            }
        }

        const btuCondExibicao = document.getElementById('resumo-btu-cond');
        const btuEvapExibicao = document.getElementById('resumo-btu-evap');
        const simultaneidadeExibicao = document.getElementById('resumo-simultaneidade');

        if (btuCondExibicao) btuCondExibicao.innerText = totalBtuCond.toLocaleString('pt-BR') + ' BTUs';
        if (btuEvapExibicao) btuEvapExibicao.innerText = totalBtuEvap.toLocaleString('pt-BR') + ' BTUs';

        if (simultaneidadeExibicao) {
            simultaneidadeExibicao.innerText = simultaneidade.toFixed(1).replace('.', ',') + '%';
            simultaneidadeExibicao.className = 'text-sm font-mono font-bold';
            if (simultaneidade === 0) simultaneidadeExibicao.classList.add('text-slate-800');
            else if (simultaneidade <= 150) simultaneidadeExibicao.classList.add('text-green-600');
            else simultaneidadeExibicao.classList.add('text-red-600');
        }

        if (btnFinalizar) {
            btnFinalizar.onclick = null;
            if (window.testeHipoteseAtivo) {
                btnFinalizar.disabled = false;
                btnFinalizar.innerText = 'Solicitar Aprovação';
                btnFinalizar.className = "w-full bg-orange-500 hover:bg-orange-600 text-white font-bold py-3.5 rounded-md uppercase text-xs tracking-widest transition-colors cursor-pointer";

                btnFinalizar.onclick = (e) => {
                    e.preventDefault();
                    abrirModalSolicitacao();
                };
            } else {
                btnFinalizar.disabled = false;
                btnFinalizar.innerText = 'Gerar Orçamento';
                btnFinalizar.className = "w-full bg-blue-700 hover:bg-blue-800 text-white font-bold py-3.5 rounded-md uppercase text-xs tracking-widest transition-colors cursor-pointer";

                btnFinalizar.onclick = async () => {
                    const textoAnterior = btnFinalizar.innerText;
                    btnFinalizar.innerText = "Registrando... Aguarde";
                    btnFinalizar.disabled = true;
                    const sucesso = await enviarSolicitacaoSupabase('aprovado');
                    if (sucesso) {
                        sessionStorage.setItem('orcamentoDados', JSON.stringify(window.dadosParaOrcamento));
                        window.open('orcamento.html', '_blank');
                    }
                    btnFinalizar.innerText = textoAnterior;
                    btnFinalizar.disabled = false;
                };
            }
        }

    } catch (error) {
        console.error("Erro na API Segura:", error);
        const totalExibicao = document.getElementById('resumo-total-avista');
        if (totalExibicao) {
            totalExibicao.innerText = "Erro no Cálculo";
        }
    }
}

function renderizarResumoVazio() {
    const marcaAtiva = document.getElementById('marca-condensadora')?.value || '';
    document.getElementById('lista-itens-resumo').innerHTML = '<p class="text-xs text-slate-400 italic">Nenhum item selecionado nesta marca.</p>';
    
    if (document.getElementById('resumo-frete')) document.getElementById('resumo-frete').innerText = 'R$ 0,00';
    if (document.getElementById('resumo-total-avista')) document.getElementById('resumo-total-avista').innerText = 'R$ 0,00';
    if (document.getElementById('resumo-total-parcelado')) document.getElementById('resumo-total-parcelado').innerText = 'R$ 0,00';
    if (document.getElementById('resumo-btu-cond')) document.getElementById('resumo-btu-cond').innerText = '0 BTUs';
    if (document.getElementById('resumo-btu-evap')) document.getElementById('resumo-btu-evap').innerText = '0 BTUs';

    const elSim = document.getElementById('resumo-simultaneidade');
    if (elSim) {
        elSim.innerText = '0,0%';
        elSim.className = 'text-sm font-mono font-bold text-slate-800';
    }
    
    const btnFinalizar = document.getElementById('btn-finalizar');
    if (btnFinalizar) {
        btnFinalizar.disabled = true;
        btnFinalizar.innerText = 'Gerar Orçamento';
        btnFinalizar.className = "w-full bg-blue-700 hover:bg-blue-800 text-white font-bold py-3.5 rounded-md transition-all disabled:opacity-30 disabled:cursor-not-allowed uppercase text-xs tracking-widest";
    }
}

// ==========================================
// ORDENAÇÃO DE GRUPOS DA TABELA
// ==========================================
function chaveOrdemGrupo(grupo) {
    const nome = (grupo.isFamilia
        ? grupo.nome
        : (grupo.itens[0]?.produto || grupo.itens[0]?.DESCRIÇÃO || '')
    ).toUpperCase();

    // Extrai o primeiro número seguido de "K" como capacidade em BTU (ex: "18K" → 18)
    const btuMatch = nome.match(/(\d+)\s*K/);
    const btu = btuMatch ? parseInt(btuMatch[1]) : 0;

    // --- Condensadoras: prioridade por número de splits ---
    if (/COND/.test(nome)) {
        let splits = 1;
        if (/HEXA/.test(nome))         splits = 6;
        else if (/PENTA/.test(nome))   splits = 5;
        else if (/QUADRI/.test(nome))  splits = 4;
        else if (/TRI/.test(nome))     splits = 3;
        else if (/BI/.test(nome))      splits = 2;
        return splits * 10000 + btu;
    }

    // --- Evaporadoras e acessórios: prioridade por tipo de produto ---
    let tipoPrio;
    if      (/\bHW\b/.test(nome) && !/BLACK|ARTCOOL/.test(nome) && !/PLACA|INTERFACE/.test(nome))  tipoPrio = 1;  // HW normal
    else if (/BLACK|ARTCOOL/.test(nome))                                                           tipoPrio = 2;  // HW Black / Artcool
    else if (/K7.*\b1\b.*VIA|\b1\b.*VIA.*K7/.test(nome) && !/GRELHA/.test(nome))                  tipoPrio = 3;  // K7 1 via (evap)
    else if (/GRELHA.*K7.*\b1\b|K7.*\b1\b.*GRELHA/.test(nome))                                   tipoPrio = 4;  // Grelha K7 1 via
    else if (/K7.*4.*VIAS|4.*VIAS.*K7/.test(nome) && !/GRELHA/.test(nome))                       tipoPrio = 5;  // K7 4 vias (evap)
    else if (/GRELHA.*K7.*4|K7.*4.*GRELHA/.test(nome))                                           tipoPrio = 6;  // Grelha K7 4 vias
    else if (/BUILT.?IN/.test(nome))                                                               tipoPrio = 7;  // Built-in
    else if (/PISO/.test(nome))                                                                    tipoPrio = 8;  // Piso
    else if (/PAINEL|GALLERY/.test(nome))                                                          tipoPrio = 9;  // Painel/Gallery
    else if (/K7.*360/.test(nome))                                                                 tipoPrio = 10; // K7 360
    else if (/GRELHA/.test(nome))                                                                  tipoPrio = 11; // Grelhas genéricas
    else if (/CONTROLE|KIT.?WI|WIFI|PLACA|INTERFACE/.test(nome))                                  tipoPrio = 12; // Acessórios
    else                                                                                            tipoPrio = 13; // Resto

    // Itens sem família ficam no final do seu tipo
    const semFamilia = grupo.isFamilia ? 0 : 100000;
    return semFamilia + tipoPrio * 10000 + btu;
}

function encontrarFamiliaDoSku(sku) {
    if (typeof familiasConfig === 'undefined' || !familiasConfig) return null;
    const skuStr = String(sku).trim();

    for (const [nomeFamilia, skus] of Object.entries(familiasConfig)) {
        if (Array.isArray(skus) && skus.includes(skuStr)) {
            return { nome: nomeFamilia, skus };
        }
    }
    return null;
}

// ==========================================
// RENDERIZAÇÃO DA TABELA
// ==========================================

function converterNumeroBr(valor) {
    if (typeof valor === 'number') return isNaN(valor) ? 0 : valor;
    if (!valor) return 0;
    const limpo = String(valor)
        .replace(/[R$\s]/g, '')
        .replace(/\.(?=\d{3}(?:,|$))/g, '')
        .replace(',', '.');
    const num = parseFloat(limpo);
    return isNaN(num) ? 0 : num;
}

function extrairPrecosProduto(produto) {
    if (!produto) return { avista: 0, parcelado: 0 };

    const candidatosAvista = [
        produto.preco_avista,
        produto.precoAvista,
        produto.preco,
        produto.PRECO,
        produto.preco_tabela,
        produto.precoTabela,
        produto.tabela,
        produto.TABELA,
        produto.valor,
        produto.VALOR,
        produto.preco_venda,
        produto.preco_base,
        produto.custo
    ];

    let avista = 0;
    for (const val of candidatosAvista) {
        const convertido = converterNumeroBr(val);
        if (convertido > 0) {
            avista = convertido;
            break;
        }
    }

    const candidatosParcelado = [
        produto.preco_parcelado,
        produto.precoParcelado,
        produto.parcelado,
        produto.PARCELADO,
        produto.preco_prazo,
        produto.valor_parcelado
    ];

    let parcelado = 0;
    for (const val of candidatosParcelado) {
        const convertido = converterNumeroBr(val);
        if (convertido > 0) {
            parcelado = convertido;
            break;
        }
    }

    if (parcelado === 0 && avista > 0) {
        parcelado = avista * 1.05;
    }

    return { avista, parcelado };
}

window.popularTabela = function(listaItens, tbody, container) {
    if (!tbody) return;
    tbody.innerHTML = '';

    if (!listaItens || listaItens.length === 0) {
        if (container) container.classList.add('hidden');
        return;
    }

    if (container) container.classList.remove('hidden');

    const prefixoTabela = tbody.id || 'tab';
    let itensProcessados = listaItens;
    if (prefixoTabela === 'corpo-tabela-evap') {
        itensProcessados = ordenarEvaporadoras(listaItens);
    } else if (prefixoTabela === 'corpo-tabela') {
        itensProcessados = ordenarCondensadoras(listaItens);
    }

    const cachePrecos = lerCachePrecosAtual();
    const skusJaRenderizados = new Set();
    let possuiItemSemCache = false;

    itensProcessados.forEach((produto, idx) => {
        const skuPrincipal = String(produto.sku || produto.SKU || '').trim();
        if (!skuPrincipal || skusJaRenderizados.has(skuPrincipal)) return;

        const familiaInfo = encontrarFamiliaDoSku(skuPrincipal);
        let membrosFamilia = [produto];

        if (familiaInfo) {
            const irmaos = itensProcessados
                .filter(p => familiaInfo.skus.includes(String(p.sku || p.SKU || '').trim()))
                .sort((a, b) => {
                    const skuA = String(a.sku || a.SKU || '').trim();
                    const skuB = String(b.sku || b.SKU || '').trim();
                    return familiaInfo.skus.indexOf(skuA) - familiaInfo.skus.indexOf(skuB);
                });

            if (irmaos.length > 1) {
                membrosFamilia = irmaos;
            }
        }

        membrosFamilia.forEach(m => {
            const s = String(m.sku || m.SKU || '').trim();
            if (s) skusJaRenderizados.add(s);
        });

        const itemAtivo = membrosFamilia[0];
        const skuAtivo = String(itemAtivo.sku || itemAtivo.SKU || '').trim();
        const descricaoAtiva = itemAtivo.produto || itemAtivo.DESCRIÇÃO || '-';
        const trId = `linha-${prefixoTabela}-${idx}-${skuAtivo}`;

        const precoCache = cachePrecos[skuAtivo];
        if (!precoCache) possuiItemSemCache = true;

        const htmlAvista = formatarCelulaPrecoInicial(precoCache?.precoUnitarioAVista);
        const htmlParcelado = formatarCelulaPrecoInicial(precoCache?.precoUnitarioParcelado);

        const tr = document.createElement('tr');
        tr.id = trId;
        tr.className = 'bg-white border-b border-slate-200 transition-colors';

        let htmlSku = skuAtivo;
        if (membrosFamilia.length > 1) {
            const optionsHtml = membrosFamilia.map((m, i) => {
                const s = String(m.sku || m.SKU || '').trim();
                const isFirst = i === 0;
                return `
                    <div data-sku-option="${s}" onclick="selecionarSkuTabela(event, '${trId}', '${s}')"
                        class="sku-dropdown-option px-2.5 py-1.5 font-mono text-xs font-bold cursor-pointer flex items-center justify-between gap-2 transition-colors ${isFirst ? 'bg-blue-50 text-blue-700' : 'text-slate-700 hover:bg-blue-50 hover:text-blue-700'}">
                        <span>${s}</span>
                        <i class="fas fa-check text-[10px] text-blue-600 sku-check ${isFirst ? '' : 'hidden'}"></i>
                    </div>`;
            }).join('');

            htmlSku = `
                <div class="relative inline-block text-left">
                    <div role="button" tabindex="0" onclick="toggleDropdownSkuTabela(event, '${trId}')"
                        class="sku-dropdown-trigger inline-flex items-center justify-between gap-1.5 bg-white border border-blue-500 hover:border-blue-600 rounded-md px-2 py-1 font-mono text-xs font-bold text-slate-800 cursor-pointer select-none transition-colors shadow-2xs">
                        <span class="sku-selected-text">${skuAtivo}</span>
                        <i class="fas fa-chevron-down text-[10px] text-blue-600 transition-transform duration-150 sku-chevron"></i>
                    </div>
                    <div class="sku-dropdown-menu hidden fixed z-[999] bg-white border border-blue-500 rounded-md shadow-lg py-1 max-h-52 overflow-y-auto custom-scrollbar text-left">
                        ${optionsHtml}
                    </div>
                </div>`;
        }

        tr.innerHTML = `
            <td class="border px-2 py-2 text-center">
                <input type="number" min="0" data-sku="${skuAtivo}" oninput="atualizarResumo()" placeholder="0"
                    class="qtd-input w-12 text-center border border-slate-300 rounded-md py-1 text-xs font-bold text-slate-800 focus:border-blue-500 outline-none">
            </td>
            <td class="border px-2 py-2 text-center font-mono text-xs font-bold text-slate-600 sku-col">${htmlSku}</td>
            <td class="border p-2 sm:p-3">
                <div class="equipamento-wrapper flex items-center justify-between gap-2">
                    <span class="equipamento-nome font-medium text-slate-800">${descricaoAtiva}</span>
                </div>
            </td>
            <td class="border px-2 py-2 text-center estoque-col">${gerarHtmlBadgeEstoque(itemAtivo)}</td>
            <td class="border px-2 py-2 text-center font-mono font-bold text-slate-800 preco-avista-col" id="avista-${skuAtivo}" data-preco-avista="${skuAtivo}">
                ${htmlAvista}
            </td>
            <td class="border px-2 py-2 text-center font-mono text-slate-600 preco-parcelado-col" id="parcelado-${skuAtivo}" data-preco-parcelado="${skuAtivo}">
                ${htmlParcelado}
            </td>
        `;

        tbody.appendChild(tr);
        aplicarEstiloPromocaoLinha(tr, itemAtivo);
    });

    // Agrupa condensadoras e evaporadoras em 1 única chamada imediata se houver itens sem cache
    if (possuiItemSemCache && typeof executarCalculoSeguro === 'function') {
        clearTimeout(window._timerCargaPrecosTabela);
        window._timerCargaPrecosTabela = setTimeout(() => {
            executarCalculoSeguro();
        }, 0);
    }
};
window.populartabela = window.popularTabela;
const popularTabela = window.popularTabela;

window.atualizarResumo = function() {
    const inputsQtd = document.querySelectorAll('.qtd-input');
    const grelhasNecessarias = {};
    const todasAsGrelhasMapeadas = Object.values(regrasAcessorios).flat();

    inputsQtd.forEach(input => {
        const quantidade = parseInt(input.value) || 0;
        const linha = input.closest('.row-produto') || input.closest('tr');
        
        let skuAtual = input.getAttribute('data-sku');
        const seletorSku = linha ? linha.querySelector('select') : null;
        if (seletorSku && seletorSku.value) skuAtual = seletorSku.value;

        if (quantidade > 0 && regrasAcessorios[skuAtual]) {
            regrasAcessorios[skuAtual].forEach(skuAcessorio => {
                grelhasNecessarias[skuAcessorio] = (grelhasNecessarias[skuAcessorio] || 0) + quantidade;
            });
        }
    });

    inputsQtd.forEach(input => {
        const linha = input.closest('.row-produto') || input.closest('tr');
        let skuAtual = input.getAttribute('data-sku');
        const seletorSku = linha ? linha.querySelector('select') : null;
        if (seletorSku && seletorSku.value) skuAtual = seletorSku.value;

        if (todasAsGrelhasMapeadas.includes(skuAtual)) {
            input.value = grelhasNecessarias[skuAtual] || 0;
        }
    });

    salvarEstadoMarcaAtual();
    agendarCalculoAPI();
};

window.atualizarLinhaDaTabela = function(skuOuElemento, trId) {
    const tr = document.getElementById(trId);
    if (!tr || !skuOuElemento) return;

    const novoSku = typeof skuOuElemento === 'string'
        ? skuOuElemento.trim()
        : String(skuOuElemento.value || '').trim();

    const produto = (produtos || []).find(p => String(p.sku || p.SKU || '').trim() === novoSku);
    if (!produto) return;

    const inputQtd = tr.querySelector('.qtd-input');
    if (inputQtd) inputQtd.setAttribute('data-sku', novoSku);

    const spanEquipamento = tr.querySelector('.equipamento-nome');
    if (spanEquipamento) spanEquipamento.innerText = produto.produto || produto.DESCRIÇÃO || '-';

    const tdEstoque = tr.querySelector('.estoque-col');
    if (tdEstoque) tdEstoque.innerHTML = gerarHtmlBadgeEstoque(produto);

    const cachePrecos = lerCachePrecosAtual();
    const precoCache = cachePrecos[novoSku];

    const tdAvista = tr.querySelector('.preco-avista-col');
    const tdParcelado = tr.querySelector('.preco-parcelado-col');
    if (tdAvista) {
        tdAvista.id = `avista-${novoSku}`;
        tdAvista.setAttribute('data-preco-avista', novoSku);
        tdAvista.innerHTML = formatarCelulaPrecoInicial(precoCache?.precoUnitarioAVista);
    }
    if (tdParcelado) {
        tdParcelado.id = `parcelado-${novoSku}`;
        tdParcelado.setAttribute('data-preco-parcelado', novoSku);
        tdParcelado.innerHTML = formatarCelulaPrecoInicial(precoCache?.precoUnitarioParcelado);
    }

    aplicarEstiloPromocaoLinha(tr, produto);

    if (typeof window.atualizarResumo === 'function') {
        window.atualizarResumo();
    }
};

caixaMarca.addEventListener('change', async function() {
    atualizarEstiloSelectMarcas();

    let marcaEscolhida = caixaMarca.value.toUpperCase();
    corpoTabela.innerHTML = "";
    corpoEvap.innerHTML = "";

    if (marcaEscolhida === "") {
        containerTabela.classList.add("hidden");
        containerEvap.classList.add("hidden");
        cardEvap.classList.add("hidden");
        if (avisoEvap) avisoEvap.classList.add("hidden");
        return;
    }

    await garantirFamilias();

    cardEvap.classList.remove('opacity-50');
    cardEvap.classList.remove('hidden');

    const condensadoras = produtos.filter(produto =>
        produto.tipo === 'CONDENSADORA' && produto.marca.toUpperCase() === marcaEscolhida
    );

    const evaporadoras = produtos.filter(produto => {
        const tipo = String(produto.tipo || produto.TIPO || "").toUpperCase();
        return (tipo === 'EVAPORADORA' || tipo === 'GRELHA' || tipo === 'CONTROLE' || tipo === 'KIT WIFI') && produto.marca.toUpperCase() === marcaEscolhida;
    });

    popularTabela(condensadoras, corpoTabela, containerTabela);
    popularTabela(evaporadoras, corpoEvap, containerEvap);

    // Restaura a cotação salva desta marca (se existir)
    const estadoSalvo = window.cotacoesPorMarca[marcaEscolhida];
    const inputEvidencia = document.getElementById('input-evidencia');
    const tipoAlvo = document.getElementById('tipo-alvo-hipotese');

    if (inputEvidencia) inputEvidencia.value = estadoSalvo?.hipotese || '';
    if (tipoAlvo && estadoSalvo?.tipoAlvo) tipoAlvo.value = estadoSalvo.tipoAlvo;

    if (estadoSalvo && estadoSalvo.itens && Object.keys(estadoSalvo.itens).length > 0) {
        Object.entries(estadoSalvo.itens).forEach(([skuSalvo, qtdSalva]) => {
            let input = document.querySelector(`.qtd-input[data-sku="${skuSalvo}"]`);
            if (!input) {
                document.querySelectorAll('.select-tabela-estiloso').forEach(selectBox => {
                    const opcoes = Array.from(selectBox.options).map(opt => opt.value);
                    if (opcoes.includes(skuSalvo)) {
                        selectBox.value = skuSalvo;
                        window.atualizarLinhaDaTabela(selectBox, selectBox.closest('tr').id);
                        input = document.querySelector(`.qtd-input[data-sku="${skuSalvo}"]`);
                    }
                });
            }
            if (input) input.value = qtdSalva;
        });
        window.atualizarResumo();
    } else {
        renderizarResumoVazio();
    }
});

window.addEventListener('load', () => {
    verificarAvisoGlobal(); // Dispara a busca do aviso
    if (typeof window.atualizarResumo === 'function') window.atualizarResumo();
});

document.addEventListener('wheel', function(event) {
    if (document.activeElement.type === 'number') document.activeElement.blur(); 
});

// ==========================================
// HIPÓTESE E ENVIO PARA O BANCO (SUPABASE)
// ==========================================
window.testeHipoteseAtivo = false; 

window.fazerTesteHipotese = function() {
    const inputEvidencia = document.getElementById('input-evidencia');
    const valorEvidencia = parseFloat(inputEvidencia.value);
    const tipoAlvo = document.getElementById('tipo-alvo-hipotese').value;

    if (!valorEvidencia || valorEvidencia <= 0) {
        alert("Insira um valor alvo válido para o teste.");
        return;
    }

    const totalAtual = window.dadosParaOrcamento
        ? (tipoAlvo === 'avista' ? window.dadosParaOrcamento.totalGeralAVista : window.dadosParaOrcamento.totalGeralParcelado)
        : 0;

    if (totalAtual === 0) {
        alert("Adicione itens ao orçamento primeiro.");
        return;
    }

    const descontoAtual = parseFloat(document.getElementById('input-desconto').value) || 0;

    if (descontoAtual >= 100) {
        alert("Remova o desconto de 100% antes de fazer o teste de hipótese.");
        return;
    }

    // Isola e calcula o novo desconto matematicamente
    const totalSemDesconto = totalAtual / (1 - (descontoAtual / 100));
    let novoDesconto = (1 - (valorEvidencia / totalSemDesconto)) * 100;
    if (novoDesconto < 0) novoDesconto = 0;

    const valorFormatado = novoDesconto.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const valorMatematico = novoDesconto.toFixed(4);

    // Sincroniza o input oculto principal usado no cálculo e no envio ao Supabase
    const inputDesconto = document.getElementById('input-desconto');
    if (inputDesconto) inputDesconto.value = valorMatematico;

    const modo = document.getElementById('modo-desconto')?.value || 'geral';
    const marcaAtiva = String(document.getElementById('marca-condensadora')?.value || '').trim().toUpperCase();

    if (modo === 'individual') {
        if (window.descontosPorMarca && marcaAtiva) {
            window.descontosPorMarca[marcaAtiva] = valorMatematico;
        }
        const inpIndiv = document.getElementById('input-desconto-individual');
        const txtIndiv = document.getElementById('texto-input-desconto-individual');
        if (inpIndiv) inpIndiv.value = valorMatematico;
        if (txtIndiv) txtIndiv.innerText = `${valorFormatado}%`;
    } else {
        if (window.descontosPorMarca) {
            Object.keys(window.descontosPorMarca).forEach(m => {
                window.descontosPorMarca[m] = valorMatematico;
            });
        }
        const textoDescontoVisual = document.getElementById('texto-input-desconto');
        if (textoDescontoVisual) textoDescontoVisual.innerText = `${valorFormatado}%`;
    }

    const badgeDesc = document.getElementById('badge-desconto-ativo');
    if (badgeDesc) badgeDesc.innerText = `Desc: ${valorFormatado}%`;

    // Persiste o valor alvo na memória da marca ativa
    if (window.cotacoesPorMarca && marcaAtiva) {
        if (!window.cotacoesPorMarca[marcaAtiva]) {
            window.cotacoesPorMarca[marcaAtiva] = { itens: {} };
        }
        window.cotacoesPorMarca[marcaAtiva].hipotese = inputEvidencia.value;
        window.cotacoesPorMarca[marcaAtiva].tipoAlvo = tipoAlvo;
    }

    // Dispara o recálculo seguro e atualiza os alertas visuais
    window.atualizarResumo();
};

window.abrirModalSolicitacao = function() {
    document.getElementById('modal-solicitacao').classList.remove('hidden');
};

window.fecharModalSolicitacao = function() {
    document.getElementById('modal-solicitacao').classList.add('hidden');
    document.getElementById('input-motivo-solicitacao').value = '';
    document.getElementById('input-arquivo-solicitacao').value = '';
    document.getElementById('nome-arquivo-selecionado').innerText = 'Clique para selecionar o arquivo';
};

window.mostrarNomeArquivo = function(input) {
    const nomeVisual = document.getElementById('nome-arquivo-selecionado');
    if (input.files && input.files.length > 0) {
        if (input.files.length === 1) {
            nomeVisual.innerText = input.files[0].name;
        } else {
            nomeVisual.innerText = `${input.files.length} arquivos selecionados`;
        }
        nomeVisual.classList.replace('text-slate-500', 'text-blue-700');
    } else {
        nomeVisual.innerText = 'Clique para anexar arquivo(s)';
        nomeVisual.classList.replace('text-blue-700', 'text-slate-500');
    }
};

// ==========================================
// ABA: MINHAS SOLICITAÇÕES
// ==========================================
// ==========================================
let limiteAtualMinhasSolicitacoes = 15;

async function carregarMinhasSolicitacoes(userId) {
    if(!userId) return;
    try {
        // 1. Monta a base da consulta (com vendedor_email e vendedor_id)
        let query = supabase
            .from('solicitacoes_orcamento')
            .select('id, codigo_orcamento, created_at, valor_alvo, desconto_solicitado, status, motivo, motivo_reprovacao, itens, vendedor_email, vendedor_id, rt, filial, snapshot, orc_protheus')
            .order('created_at', { ascending: false })
            .limit(limiteAtualMinhasSolicitacoes);

        // 2. A MÁGICA DO GESTOR: filial inteira OU vendedor específico
        if (window.roleUsuario === 'gestor') {
            document.getElementById('filtro-vendedor-gestor')?.classList.remove('hidden');
            if (!vendedoresFilialCarregados) carregarVendedoresDaFilial();

            if (window.filtroVendedorGestor) {
                query = query.eq('vendedor_id', window.filtroVendedorGestor);
            } else {
                query = query.eq('filial', window.filialVendedor);
            }
        } else {
            document.getElementById('filtro-vendedor-gestor')?.classList.add('hidden');
            query = query.eq('vendedor_id', userId);
        }

        const { data, error } = await query;
        if (error) throw error;

        auditarDownload('Vendedor/Gestor: Histórico de Solicitações', data);
        window.minhasSolicitacoes = data || [];

        renderizarMinhasSolicitacoes(window.minhasSolicitacoes);

        const btnMais = document.getElementById('btn-carregar-mais-solicitacoes');
        if (btnMais) {
            if (data.length < limiteAtualMinhasSolicitacoes) {
                btnMais.classList.add('hidden');
            } else {
                btnMais.classList.remove('hidden');
            }
        }
    } catch (error) {
        console.error("Erro ao buscar as solicitações:", error);
    }
}

// ========= FILTRO POR VENDEDOR (GESTOR) =========
window.filtroVendedorGestor = null; // null = todos os vendedores da filial
let vendedoresFilialCarregados = false;

async function carregarVendedoresDaFilial() {
    const container = document.getElementById('lista-vendedores-gestor');
    if (!container) return;
    container.innerHTML = '<div class="gv-item text-slate-400">Carregando...</div>';

    const { data, error } = await supabase
        .from('usuarios')
        .select('id, nome, email')
        .eq('filial', window.filialVendedor)
        .eq('role', 'vendedor')
        .order('nome');

    if (error) {
        container.innerHTML = '<div class="gv-item text-red-500">Erro ao carregar vendedores</div>';
        return;
    }

    // Mapa id -> nome (usado nos cards da lista)
    window.mapaVendedores = {};
    (data || []).forEach(v => {
        window.mapaVendedores[v.id] = v.nome || (v.email ? v.email.split('@')[0] : 'Vendedor');
    });

    let html = `<div class="gv-item selecionado" onclick="selecionarVendedorGestor('', 'Todos os vendedores')"><span>Todos os vendedores</span></div>`;
    (data || []).forEach(v => {
        const nome = window.mapaVendedores[v.id].replace(/'/g, "\\'");
        html += `<div class="gv-item" onclick="selecionarVendedorGestor('${v.id}', '${nome}')"><span>${nome}</span><small>${v.email || ''}</small></div>`;
    });
    container.innerHTML = html;
    vendedoresFilialCarregados = true;
}

window.toggleDropdownVendedorGestor = function (e) {
    e.stopPropagation();
    document.getElementById('lista-vendedores-gestor')?.classList.toggle('aberto');
};

window.selecionarVendedorGestor = async function (id, nome) {
    window.filtroVendedorGestor = id || null;
    document.getElementById('texto-vendedor-gestor').textContent = nome;
    document.getElementById('lista-vendedores-gestor')?.classList.remove('aberto');

    // Reseta paginação e recarrega com o filtro
    limiteAtualMinhasSolicitacoes = 15;
    const { data: { session } } = await supabase.auth.getSession();
    if (session) carregarMinhasSolicitacoes(session.user.id);
};

// Fecha o dropdown ao clicar fora
document.addEventListener('click', (e) => {
    const dd = document.querySelector('.gv-dropdown');
    if (dd && !dd.contains(e.target)) {
        document.getElementById('lista-vendedores-gestor')?.classList.remove('aberto');
    }
});

window.atualizarMinhasSolicitacoes = async function() {
    const btn = document.getElementById('btn-atualizar-solicitacoes');
    const icone = btn?.querySelector('i');

    if (btn) btn.disabled = true;
    if (icone) icone.classList.add('fa-spin');

    try {
        const { data: { session } } = await supabase.auth.getSession();
        const userId = session?.user?.id || window.userIdVendedor;
        if (userId) {
            await carregarMinhasSolicitacoes(userId);
            const termoBusca = document.getElementById('input-busca-orcamento')?.value.trim();
            if (termoBusca) window.filtrarMinhasSolicitacoes();
        }
    } catch (err) {
        console.error("Erro ao atualizar solicitações:", err);
    } finally {
        if (icone) icone.classList.remove('fa-spin');
        if (btn) btn.disabled = false;
    }
};

// Nova função acionada pelo botão do HTML
window.carregarMaisMinhasSolicitacoes = async function() {
    const btn = document.getElementById('btn-carregar-mais-solicitacoes');
    if (btn) {
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Carregando...';
        btn.disabled = true;
    }
    
    // Aumenta o limite em mais 15 e busca novamente
    limiteAtualMinhasSolicitacoes += 15;
    
    const { data: { session } } = await supabase.auth.getSession();
    if (session) {
        await carregarMinhasSolicitacoes(session.user.id);
    }
    
    if (btn) {
        btn.innerHTML = '<i class="fas fa-chevron-down"></i> Carregar Mais Antigos';
        btn.disabled = false;
    }
};

window.filtrarMinhasSolicitacoes = function() {
    const termo = document.getElementById('input-busca-orcamento').value.trim().toLowerCase();
    
    // Se apagou a busca, mostra tudo de novo
    if (termo === '') {
        renderizarMinhasSolicitacoes(window.minhasSolicitacoes);
        return;
    }
    
    // Filtra procurando quem tem o código que foi digitado
    const listaFiltrada = window.minhasSolicitacoes.filter(req => {
        const codigo = req.codigo_orcamento ? String(req.codigo_orcamento).toLowerCase() : '';
        return codigo.includes(termo);
    });
    
    // Redesenha a tabela só com os encontrados
    renderizarMinhasSolicitacoes(listaFiltrada);
};

function renderizarMinhasSolicitacoes(lista) {
    const corpo = document.getElementById('corpo-minhas-solicitacoes');
    if (!corpo) return;
    corpo.innerHTML = '';

    if (lista.length === 0) {
        corpo.innerHTML = `<p class="py-10 text-center text-slate-400 italic text-sm">Nenhuma solicitação encontrada.</p>`;
        return;
    }

    const filialLiberadaProtheus = isFilialLiberadaProtheus();

    lista.forEach(req => {
        const dataFormatada = new Date(req.created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

        let infoGestor = '';
        if (window.roleUsuario === 'gestor') {
            const nomeVendedor = window.mapaVendedores?.[req.vendedor_id]
                || (req.vendedor_email ? req.vendedor_email.split('@')[0] : 'Desconhecido');
            infoGestor = `<span class="text-[10px] text-slate-400 uppercase ml-2" title="${req.vendedor_email}">${nomeVendedor}</span>`;
        }

        let borderColor, statusHtml, botaoPrincipal;

        if (req.status === 'aprovado') {
            borderColor = 'border-l-green-600';
            statusHtml = `<span class="text-[11px] font-medium text-green-700 flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-green-500 inline-block"></span> Aprovado</span>`;
            botaoPrincipal = `<button onclick="abrirOrcamentoAprovado('${req.id}')" class="bg-blue-700 hover:bg-blue-800 text-white px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap"><i class="fas fa-file-pdf mr-1"></i> Ver PDF</button>`;
        } else if (req.status === 'reprovado') {
            borderColor = 'border-l-red-500';
            statusHtml = `<span class="text-[11px] font-medium text-red-600 flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-red-500 inline-block"></span> Reprovado</span>`;
            botaoPrincipal = `<button onclick="verMotivoReprovacao('${req.id}')" class="border border-red-200 text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap"><i class="fas fa-search mr-1"></i> Ver motivo</button>`;
        } else {
            borderColor = 'border-l-amber-400';
            statusHtml = `<span class="text-[11px] font-medium text-amber-600 flex items-center gap-1"><span class="w-1.5 h-1.5 rounded-full bg-amber-400 inline-block"></span> Pendente</span>`;
            botaoPrincipal = `<span class="text-xs text-slate-400 italic">Aguardando aprovação...</span>`;
        }

        const botaoRefazer = `<button onclick="prepararRefazerPedido('${req.id}')" class="border border-slate-200 text-slate-500 hover:bg-slate-50 px-3 py-1.5 rounded-sm text-xs font-medium transition-colors whitespace-nowrap"><i class="fas fa-redo mr-1"></i> Refazer</button>`;

        const barraDivisor = `<span class="w-px h-6 bg-slate-200 mx-0.5"></span>`;

        const logoProtheus = '<img src="./img/logo-protheus.svg" alt="Protheus" class="h-3.5 mr-1 inline-block align-middle">';
        const logoProtheus2 = '<img src="./img/logo-protheus-2.svg" alt="Protheus" class="h-3.5 mr-1 inline-block align-middle">';
        const botaoProtheus = (req.status === 'aprovado' && filialLiberadaProtheus)
            ? (req.orc_protheus
                ? `<button onclick="verOrcamentoProtheus('${req.id}')" class="border border-slate-900 text-slate-900 hover:bg-slate-50 px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors whitespace-nowrap">${logoProtheus2} Ver orçamento</button>`
                : `<button onclick="abrirModalProtheus('${req.id}')" class="bg-slate-900 hover:bg-black text-white px-3 py-1.5 rounded-sm text-xs font-semibold transition-colors whitespace-nowrap">${logoProtheus} Enviar p/ Protheus</button>`)
            : '';

        let qtdItens = 0;
        if (req.itens) req.itens.forEach(i => qtdItens += parseInt(i.qtd || 0));

        const codigoExibicao = req.codigo_orcamento ? `#${req.codigo_orcamento}` : '-';

        let valorAVista = req.snapshot?.totalGeralAVista || req.valor_alvo || 0;
        let valorParcelado = req.snapshot?.totalGeralParcelado || (valorAVista * 1.05);

        const strAVista = parseFloat(valorAVista).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const strParcelado = parseFloat(valorParcelado).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
        const desconto = parseFloat(req.desconto_solicitado).toFixed(0);

        const card = document.createElement('div');
        card.className = `bg-white border border-slate-200 border-l-4 ${borderColor} rounded-sm p-4 flex flex-col gap-2.5 transition-colors hover:bg-slate-50`;

        card.innerHTML = `
            <div class="flex justify-between items-center">
                <div class="flex items-center gap-2 flex-wrap">
                    <span class="font-mono font-medium text-sm text-slate-800">${codigoExibicao}</span>
                    <span class="text-xs text-slate-600">${dataFormatada}</span>
                    ${infoGestor}
                </div>
                ${statusHtml}
            </div>
            <div class="flex items-baseline gap-2 flex-wrap">
                <span class="text-base font-medium text-slate-900">${strAVista}</span>
                <span class="text-[10px] text-slate-400 uppercase tracking-wide">à vista</span>
                <span class="text-slate-300">·</span>
                <span class="text-sm text-slate-500">${strParcelado} em 10×</span>
                <span class="text-slate-300">·</span>
                <span class="text-[11px] text-slate-700 bg-slate-100 border border-slate-300 rounded-sm px-1.5 py-0.5 font-medium">${desconto}% desc</span>
            </div>
            <div class="flex justify-between items-center">
                <span class="text-xs text-slate-400">${qtdItens} ${qtdItens === 1 ? 'item' : 'itens'}</span>
                <div class="flex gap-2 items-center">
                    ${botaoPrincipal}
                    ${req.status !== 'pendente' ? botaoRefazer : ''}
                    ${botaoProtheus ? barraDivisor + botaoProtheus : ''}
                </div>
            </div>
        `;

        corpo.appendChild(card);
    });
}

window.verMotivoReprovacao = function(id) {
    const req = window.minhasSolicitacoes.find(s => s.id === id);
    if (!req) return;
    document.getElementById('texto-motivo-reprovacao').innerText = req.motivo_reprovacao || "Não foi fornecido um comentário adicional para esta reprovação.";
    document.getElementById('modal-motivo-reprovacao').classList.remove('hidden');
};

window.abrirOrcamentoAprovado = async function(id) {
    document.body.style.cursor = 'wait'; 
    try {
        const { data, error } = await supabase
            .from('solicitacoes_orcamento')
            .select('snapshot')
            .eq('id', id)
            .single();

        if (error || !data || !data.snapshot) {
            alert("Erro: O PDF deste orçamento não está mais disponível no banco.");
            return;
        }

        sessionStorage.setItem('orcamentoDados', JSON.stringify(data.snapshot));
        window.open('orcamento.html', '_blank');

        auditarDownload('Vendedor: Download Snapshot do PDF', data);
    } catch (err) {
        console.error(err);
        alert("Falha ao abrir PDF.");
    } finally {
        document.body.style.cursor = 'default';
    }
};

// ==========================================
// GERADOR DE CÓDIGO DE ORÇAMENTO INTELIGENTE
// ==========================================
function gerarNumeroOrcamento(rt, desconto, filial) {
    const rtFormatado = Math.floor(parseFloat(rt) || 0).toString();
    const descBase = Math.floor(parseFloat(desconto) || 0);
    const descFormatado = descBase.toString().padStart(2, '0');
    const filialFormatada = String(filial || '1028').trim();
    const numAleatorio = Math.floor(1000 + Math.random() * 9000).toString();

    return `${rtFormatado}${descFormatado}${filialFormatada}${numAleatorio}`;
}

window.enviarSolicitacaoSupabase = async function(statusDefinido = 'pendente') {
    const btnEnviar = document.getElementById('btn-enviar-solicitacao');
    const motivo = document.getElementById('input-motivo-solicitacao')?.value || '';
    const inputArquivo = document.getElementById('input-arquivo-solicitacao');
    
    const valorAlvo = window.dadosParaOrcamento.totalGeralAVista; 
         
    try {
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error("Sessão expirada. Faça login novamente.");

        // 2. Lógica de Upload Múltiplo (agora com a session já definida)
        let urlEvidencia = null;
        if (statusDefinido === 'pendente' && inputArquivo && inputArquivo.files.length > 0) {
            const urlsGeradas = [];
            
            for (let i = 0; i < inputArquivo.files.length; i++) {
                let file = inputArquivo.files[i];
                const fileExt = file.name.split('.').pop().toLowerCase();
                const fileName = `${Date.now()}_${i}_${session.user.id}.${fileExt}`;

                if (file.type.startsWith('image/')) {
                    const options = { maxSizeMB: 0.3, maxWidthOrHeight: 1280, useWebWorker: true };
                    try {
                        file = await imageCompression(file, options);
                    } catch (error) {
                        console.warn(`⚠️ Erro ao comprimir o arquivo ${i}. Enviando original.`, error);
                    }
                }

                const { error: uploadError } = await supabase.storage.from('evidencias').upload(fileName, file);
                if (uploadError) throw uploadError;

                const { data: publicUrlData } = supabase.storage.from('evidencias').getPublicUrl(fileName);
                urlsGeradas.push(publicUrlData.publicUrl);
            }
            
            // Junta todas as URLs separadas por vírgula para salvar no banco
            urlEvidencia = urlsGeradas.join(',');
        }

        // 3. Montagem do Orçamento e Envio para o Banco de Dados
        const rtAtual = document.getElementById('input-rt')?.value || 0;
        const descontoAtual = document.getElementById('input-desconto')?.value || 0;

        const numeroOrcamentoGerado = gerarNumeroOrcamento(rtAtual, descontoAtual, window.filialVendedor);

        window.dadosParaOrcamento.codigoOrcamento = numeroOrcamentoGerado;
        window.dadosParaOrcamento.filial = window.filialVendedor;

        const payload = {
            codigo_orcamento: numeroOrcamentoGerado, 
            vendedor_id: session.user.id,
            vendedor_email: session.user.email,
            filial: window.filialVendedor,
            valor_alvo: parseFloat(valorAlvo),
            desconto_solicitado: parseFloat(descontoAtual),
            rt: parseFloat(rtAtual),
            motivo: statusDefinido === 'aprovado' ? 'Aprovado Automaticamente pelo Sistema' : motivo,
            url_evidencia: urlEvidencia, 
            itens: window.dadosParaOrcamento.itens,
            total_bruto: window.dadosParaOrcamento.totalBrutoAVista, // Banco de dados guarda o bruto à vista
            status: statusDefinido,
            snapshot: window.dadosParaOrcamento,
            created_at: new Date().toISOString() // Hora perfeita
        };

        const { error: dbError } = await supabase.from('solicitacoes_orcamento').insert([payload]);
        if (dbError) throw dbError;

        if (statusDefinido === 'pendente') {
            alert(`⏳ Solicitação #${numeroOrcamentoGerado} enviada para análise!`);
            if(typeof fecharModalSolicitacao === 'function') fecharModalSolicitacao();
            if(typeof carregarMinhasSolicitacoes === 'function') carregarMinhasSolicitacoes(session.user.id);
            if(typeof mudarAba === 'function') mudarAba('solicitacoes');
        }
        
        return true; 

    } catch (error) {
        console.error("Erro no fluxo de envio:", error);
        alert("Erro ao processar: " + error.message);
        return false;
    } finally {
        if (statusDefinido === 'pendente' && btnEnviar) {
            btnEnviar.innerText = "Enviar para Aprovação";
            btnEnviar.disabled = false;
            btnEnviar.classList.replace('bg-slate-400', 'bg-blue-700');
        }
    }
};

function auditarDownload(nomeRequisicao, dataResult) {
    if (!dataResult) return;
    const bytes = new Blob([JSON.stringify(dataResult)]).size;
    let tamanho = bytes > 1024 * 1024 ? (bytes / (1024 * 1024)).toFixed(2) + ' MB 🚨 (ALERTA DE PESO)' : (bytes / 1024).toFixed(2) + ' KB 🟢';
    console.log(`📊 [API Supabase] ${nomeRequisicao}: Baixou ${tamanho}`);
}

function obterAncoraDispositivo() {
    // Usamos um nome que parece script de rastreamento do Google para despistar
    let anchor = localStorage.getItem('_ga_device_sync_');
    if (!anchor) {
        anchor = crypto.randomUUID();
        localStorage.setItem('_ga_device_sync_', anchor);
    }
    return anchor;
}


// ==========================================
// REFAZER PEDIDO INTELIGENTE
// ==========================================
window.prepararRefazerPedido = async function(idSolicitacao) {
    document.body.style.cursor = 'wait';
    try {
        // CORREÇÃO: Puxa o 'rt' diretamente do banco de dados também!
        const { data, error } = await supabase
            .from('solicitacoes_orcamento')
            .select('snapshot, valor_alvo, desconto_solicitado, rt')
            .eq('id', idSolicitacao)
            .single();

        if (error || !data || !data.snapshot) {
            alert("Dados originais do orçamento não encontrados.");
            return;
        }

        data.snapshot.valor_alvo_original = data.valor_alvo;
        data.snapshot.desconto_solicitado_original = data.desconto_solicitado;
        data.snapshot.rt_original = data.rt; // Injeta a RT do banco no snapshot

        sessionStorage.setItem('dadosParaRefazer', JSON.stringify(data.snapshot));

        if (typeof mudarAba === 'function') mudarAba('simulador');
        window.checarEPreencherRefazer();

    } catch (err) {
        console.error(err);
    } finally {
        document.body.style.cursor = 'default';
    }
};

window.checarEPreencherRefazer = function() {
    const rawData = sessionStorage.getItem('dadosParaRefazer');
    if (!rawData) return;

    const dados = JSON.parse(rawData);
    const marcaAlvo = String(dados.marcaNome || '').trim().toUpperCase();

    // 1. Restaura Desconto (sincronizando modo Geral ou Individual)
    let descontoBaseRestaurar = dados.desconto_solicitado_original;
    if (descontoBaseRestaurar === undefined) {
        descontoBaseRestaurar = parseFloat(dados.percentualDesconto || 0) + parseFloat(dados.rt || 0);
    }

    const descNum = parseFloat(descontoBaseRestaurar) || 0;
    const descMatematico = descNum.toFixed(4);
    const descFormatado = `${descNum.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;

    const modoAtual = document.getElementById('modo-desconto')?.value || 'geral';
    const inputDesconto = document.getElementById('input-desconto');
    const textoDesconto = document.getElementById('texto-input-desconto');

    if (inputDesconto) inputDesconto.value = descMatematico;

    if (modoAtual === 'individual' && marcaAlvo) {
        if (window.descontosPorMarca) window.descontosPorMarca[marcaAlvo] = descMatematico;
        const inpIndiv = document.getElementById('input-desconto-individual');
        const txtIndiv = document.getElementById('texto-input-desconto-individual');
        if (inpIndiv) inpIndiv.value = descMatematico;
        if (txtIndiv) txtIndiv.innerText = descFormatado;
    } else {
        if (window.descontosPorMarca) {
            Object.keys(window.descontosPorMarca).forEach(m => {
                window.descontosPorMarca[m] = descMatematico;
            });
        }
        if (textoDesconto) textoDesconto.innerText = descFormatado;
    }

    // 2. Restaura RT
    const rtRestaurar = dados.rt_original !== undefined ? dados.rt_original : dados.rt;
    if (rtRestaurar !== undefined) {
        const inputRt = document.getElementById('input-rt');
        const textoRt = document.getElementById('texto-input-rt');
        if (inputRt) inputRt.value = rtRestaurar;
        if (textoRt) {
            textoRt.innerText = `${parseFloat(rtRestaurar).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}%`;
        }
    }

    // 3. Restaura Frete (UF e badge de percentual)
    if (dados.percentualFrete !== undefined && dados.ufDestino) {
        const inputFrete = document.getElementById('select-uf');
        const textoFrete = document.getElementById('texto-select-uf');
        if (inputFrete) inputFrete.value = dados.percentualFrete;
        if (textoFrete) textoFrete.innerText = dados.ufDestino;
        if (typeof window.atualizarIndicadorFrete === 'function') {
            window.atualizarIndicadorFrete();
        }
    }

    // 4. Restaura Evidência (Valor Alvo)
    const valorHipotese = dados.valor_alvo_original || dados.totalGeralAVista || '';
    const inputEvidencia = document.getElementById('input-evidencia');
    const tipoAlvo = document.getElementById('tipo-alvo-hipotese');
    if (inputEvidencia) inputEvidencia.value = valorHipotese;
    if (tipoAlvo) tipoAlvo.value = 'avista';

    // 5. Salva os itens na memória da marca e ativa a aba correspondente
    if (marcaAlvo) {
        const itensObj = {};
        (dados.itens || []).forEach(item => {
            const sku = String(item.codigo).trim();
            const qtd = parseInt(item.qtd) || 0;
            if (sku && qtd > 0) itensObj[sku] = qtd;
        });

        if (!window.cotacoesPorMarca) window.cotacoesPorMarca = {};
        window.cotacoesPorMarca[marcaAlvo] = {
            itens: itensObj,
            hipotese: valorHipotese,
            tipoAlvo: 'avista'
        };

        sessionStorage.removeItem('dadosParaRefazer');

        if (typeof window.selecionarMarcaAba === 'function') {
            window.selecionarMarcaAba(marcaAlvo);
        } else {
            const inputMarca = document.getElementById('marca-condensadora');
            if (inputMarca) {
                inputMarca.value = marcaAlvo;
                inputMarca.dispatchEvent(new Event('change', { bubbles: true }));
            }
        }
    }
};

// ==========================================
// ABA DE CATÁLOGOS (GOOGLE DRIVE)
// ==========================================
window.carregarCatalogosDoBanco = async function() {
    const container = document.getElementById('grid-catalogos');
    const loading = document.getElementById('loading-catalogos');
    
    container.innerHTML = '';
    loading.classList.remove('hidden');

    try {
        const { data: catalogos, error } = await supabase
            .from('catalogos_marcas')
            .select('*')
            .eq('ativo', true)
            .order('marca', { ascending: true }) 
            .order('titulo', { ascending: true });

        loading.classList.add('hidden');

        if (error) throw error;

        if (!catalogos || catalogos.length === 0) {
            container.innerHTML = `
                <div class="col-span-full flex flex-col justify-center items-center py-20 bg-white rounded-sm border border-slate-200">
                    <i class="fas fa-folder-open text-5xl text-slate-300 mb-4"></i>
                    <p class="text-slate-500 font-bold">Nenhum catálogo disponível no momento.</p>
                </div>`;
            return;
        }

        let html = '';
        
        catalogos.forEach(cat => {
            const nomeBaseMarca = cat.marca.split(' ')[0].toLowerCase();
            const caminhoLogo = `./img/${nomeBaseMarca}.png`;

            html += `
                <a href="${cat.url_pdf}" target="_blank" rel="noopener noreferrer" 
                   class="bg-white rounded-sm border border-slate-200 hover:border-blue-400 transition-all p-5 flex flex-col group h-full">
                    <div class="flex items-center justify-between mb-4 pb-4 border-b border-slate-100">
                        <img src="${caminhoLogo}" alt="${cat.marca}" onerror="this.src='./img/logo-site.jpg'" class="h-6 object-contain max-w-[100px]">
                        <i class="fas fa-external-link-alt text-slate-300 group-hover:text-blue-500 transition-colors"></i>
                    </div>
                    <div class="flex-1">
                        <span class="text-[10px] font-medium text-slate-400 uppercase tracking-wider">${cat.marca}</span>
                        <h3 class="font-bold text-slate-800 text-sm mt-1 leading-tight group-hover:text-blue-700 transition-colors">${cat.titulo}</h3>
                    </div>
                    <div class="mt-5 pt-3 flex items-center justify-between text-xs font-bold text-slate-500 group-hover:text-blue-600 transition-colors">
                        <div class="flex items-center">
                            <i class="fas fa-file-pdf text-red-400 mr-2 text-lg"></i>
                            <span>Visualizar PDF</span>
                        </div>
                        <i class="fas fa-arrow-right opacity-0 group-hover:opacity-100 transform -translate-x-2 group-hover:translate-x-0 transition-all"></i>
                    </div>
                </a>
            `;
        });

        container.innerHTML = html;

    } catch (err) {
        loading.classList.add('hidden');
        console.error("Erro ao carregar catálogos:", err);
        container.innerHTML = `<div class="col-span-full p-4 bg-red-50 text-red-700 rounded-sm text-center font-medium">Erro ao buscar catálogos. Tente novamente.</div>`;
    }
};

// ==========================================
// SISTEMA DE FILA DE AVISOS E SININHO
// ==========================================
window.avisosAtivosGlobais = [];
window.filaDeAvisos = [];
window.avisoAtual = null;

async function verificarAvisoGlobal() {
    try {
        const { data: avisos, error } = await supabase
            .from('avisos')
            .select('id, titulo, mensagem, url_imagem, versao')
            .eq('ativo', true)
            .order('created_at', { ascending: false });

        if (error || !avisos || avisos.length === 0) return;

        window.avisosAtivosGlobais = avisos;

        const btnSininho = document.getElementById('btn-reabrir-avisos');
        const badge = document.getElementById('badge-avisos');
        if (btnSininho) btnSininho.classList.remove('hidden');
        if (badge) {
            badge.innerText = avisos.length;
            badge.classList.remove('hidden');
        }

        const hoje = new Date().toLocaleDateString('pt-BR');
        window.filaDeAvisos = avisos.filter(aviso => {
            const dataOculta = localStorage.getItem(`climario_aviso_id_${aviso.id}_data`);
            return dataOculta !== hoje; 
        });

        if (window.filaDeAvisos.length > 0) {
            mostrarProximoAvisoDaFila();
        }
    } catch (err) {
        console.error("Erro ao processar avisos:", err);
    }
}

window.forcarExibicaoAvisos = function() {
    if (!window.avisosAtivosGlobais || window.avisosAtivosGlobais.length === 0) return;
    window.filaDeAvisos = [...window.avisosAtivosGlobais];
    mostrarProximoAvisoDaFila();
};

window.mostrarProximoAvisoDaFila = function() {
    if (window.filaDeAvisos.length === 0) {
        window.fecharModalVisualmente();
        return;
    }

    window.avisoAtual = window.filaDeAvisos.shift(); 
    
    const checkbox = document.getElementById('checkbox-nao-mostrar-hoje');
    if (checkbox) checkbox.checked = false;

    const content = document.getElementById('modal-aviso-content');
    content.classList.add('opacity-50', 'scale-95');
    
    setTimeout(() => {
        document.getElementById('aviso-titulo').innerText = window.avisoAtual.titulo || 'Aviso Importante';
        document.getElementById('aviso-mensagem').innerText = window.avisoAtual.mensagem || '';

        const btnAcao = document.getElementById('btn-acao-aviso');
        btnAcao.innerHTML = window.filaDeAvisos.length > 0 ? "Próximo Aviso &nbsp; ➔" : "Ciente, Fechar <i class='fas fa-check ml-2'></i>";

        const imagemEl = document.getElementById('aviso-imagem');
        const containerImagem = document.getElementById('aviso-imagem-container');
        const containerTexto = document.getElementById('aviso-texto-container');
        const btnDownload = document.getElementById('aviso-btn-download');

        if (window.avisoAtual.url_imagem && window.avisoAtual.url_imagem.trim() !== '' && window.avisoAtual.url_imagem !== 'null') {
            imagemEl.src = window.avisoAtual.url_imagem;
            if(btnDownload) btnDownload.onclick = () => window.forcarDownloadImagem(window.avisoAtual.url_imagem);
            
            containerImagem.classList.remove('hidden');
            containerTexto.className = "w-full flex-1 md:min-w-[400px] md:max-w-[450px] p-6 sm:p-8 bg-white overflow-y-auto custom-scrollbar flex flex-col justify-between";
        } else {
            containerImagem.classList.add('hidden');
            containerTexto.className = "w-full flex-1 md:max-w-2xl p-6 sm:p-8 bg-white overflow-y-auto custom-scrollbar flex flex-col justify-between";
        }

        content.classList.remove('opacity-50', 'scale-95');
    }, 150);

    const modal = document.getElementById('modal-aviso-global');
    if (modal.classList.contains('hidden')) {
        modal.classList.remove('hidden');
        setTimeout(() => {
            content.classList.remove('scale-95', 'opacity-0');
            content.classList.add('scale-100', 'opacity-100');
        }, 50);
    }
};

window.processarFechamentoAviso = function() {
    const checkbox = document.getElementById('checkbox-nao-mostrar-hoje');
    if (checkbox && checkbox.checked && window.avisoAtual) {
        const hoje = new Date().toLocaleDateString('pt-BR');
        localStorage.setItem(`climario_aviso_id_${window.avisoAtual.id}_data`, hoje);
    }
    mostrarProximoAvisoDaFila();
};

window.fecharModalVisualmente = function() {
    const modal = document.getElementById('modal-aviso-global');
    const modalContent = document.getElementById('modal-aviso-content');
    if (modal && modalContent) {
        modalContent.classList.remove('scale-100', 'opacity-100');
        modalContent.classList.add('scale-95', 'opacity-0');
        setTimeout(() => { modal.classList.add('hidden'); }, 200);
    }
};

window.forcarDownloadImagem = async function(url) {
    const btn = document.getElementById('aviso-btn-download');
    const conteudoOriginal = btn.innerHTML;
    try {
        btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Baixando...';
        btn.disabled = true;

        const resposta = await fetch(url);
        const blob = await resposta.blob();
        const urlObjeto = window.URL.createObjectURL(blob);
        
        const link = document.createElement('a');
        link.href = urlObjeto;
        link.download = `Aviso_Promocao_Climario_${new Date().getTime()}.jpg`; 
        document.body.appendChild(link);
        link.click();
        
        document.body.removeChild(link);
        window.URL.revokeObjectURL(urlObjeto);
    } catch (error) {
        window.open(url, '_blank');
    } finally {
        btn.innerHTML = conteudoOriginal;
        btn.disabled = false;
    }
};
// ============================================================
// ENVIO PARA O PROTHEUS (orçamentos aprovados)


// ============================================================
(function injetarModalProtheus() {
    const css = document.createElement('style');
    css.textContent = `
        .pt-dropdown { position: relative; }
        .pt-btn { display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; padding:10px 12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; font-size:13px; font-weight:600; color:#334155; cursor:pointer; transition:border-color .15s; }
        .pt-btn:hover, .pt-btn:focus { border-color:#3b82f6; outline:none; }
        .pt-lista { display:none; position:absolute; z-index:80; top:calc(100% + 4px); left:0; width:100%; background:#fff; border:1px solid #e2e8f0; border-radius:8px; box-shadow:0 12px 28px rgba(0,0,0,.16); max-height:220px; overflow-y:auto; }
        .pt-lista.pt-sobe { top:auto; bottom:calc(100% + 4px); }
        body.clim-modal-aberto { overflow: hidden; }
        .pt-lista.aberto { display:block; }
        .pt-item { padding:10px 12px; font-size:12px; font-weight:500; color:#334155; cursor:pointer; transition:background .12s; display:flex; justify-content:space-between; align-items:center; gap:8px; }
        .pt-item:hover { background:#eff6ff; }
        .pt-item.selecionado { background:#eff6ff; color:#1d4ed8; font-weight:700; }
    `;
    document.head.appendChild(css);

    const modal = document.createElement('div');
    modal.id = 'modal-protheus';
    modal.className = 'fixed inset-0 z-50 hidden items-center justify-center p-4';
    modal.style.cssText = 'background:rgba(10,22,40,.6);backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div class="flex items-start justify-between p-6 pb-4 border-b border-slate-100">
                <div>
                    <h3 class="text-lg font-bold text-slate-900">Enviar para o Protheus</h3>
                    <p class="text-xs text-slate-400 mt-0.5">Orçamento <span id="pt-codigo" class="font-mono font-semibold"></span> · <span id="pt-passo-indicador">Passo 1 de 2</span></p>
                </div>
                <button type="button" onclick="fecharModalProtheus()" class="text-slate-400 hover:text-slate-700 text-xl leading-none px-1">&times;</button>
            </div>

            <div id="pt-alerta" class="hidden mx-6 mt-4 px-3 py-2.5 rounded text-xs font-medium bg-red-50 text-red-700 border border-red-200"></div>

            <!-- ========== PASSO 1: LOGIN PROTHEUS ========== -->
            <div id="pt-passo-1" class="p-6 space-y-4">
                <div class="text-center pb-1">
                    <img src="./img/logo-protheus-2.svg" alt="Protheus" class="h-9 mx-auto mb-3">
                    <h4 class="font-bold text-slate-800">Acesso ao Protheus</h4>
                    <p class="text-xs text-slate-400 mt-1">Informe seu usuário e senha do Protheus para continuar.<br>As credenciais <b>não ficam salvas</b> em nenhum lugar.</p>
                </div>
                <div>
                    <label class="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Usuário Protheus</label>
                    <input type="text" id="pt-user" autocomplete="off" placeholder="Seu usuário do Protheus"
                           class="w-full px-3 py-2.5 rounded border text-sm outline-none transition-all bg-slate-50 text-slate-900 border-slate-200 focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700">
                </div>
                <div>
                    <label class="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Senha Protheus</label>
                    <div class="relative">
                        <input type="password" id="pt-pass" autocomplete="off" placeholder="Sua senha do Protheus"
                               class="w-full px-3 py-2.5 pr-10 rounded border text-sm outline-none transition-all bg-slate-50 text-slate-900 border-slate-200 focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700">
                        <button type="button" onclick="ptVerSenha(this)" title="Mostrar/ocultar senha"
                                class="absolute inset-y-0 right-0 px-3 flex items-center text-slate-400 hover:text-slate-600 transition-colors">
                            <i class="fas fa-eye text-sm"></i>
                        </button>
                    </div>
                </div>
            </div>

            <!-- ========== PASSO 2: RESUMO, CONDIÇÕES E CIÊNCIA ========== -->
            <div id="pt-passo-2" class="hidden">
                <div class="p-6 space-y-5">
                    <div>
                        <h4 class="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">Resumo do pedido</h4>
                        <div class="border border-slate-200 rounded-lg overflow-hidden">
                            <table class="w-full text-xs">
                                <thead>
                                    <tr class="bg-slate-50 text-slate-500 text-left">
                                        <th class="font-semibold" style="padding:8px 10px;">SKU</th>
                                        <th class="font-semibold" style="padding:8px 10px;">Descrição</th>
                                        <th class="font-semibold text-center" style="padding:8px 10px;">Qtd</th>
                                        <th class="font-semibold text-right" style="padding:8px 10px;">Vlr Unit.</th>
                                        <th class="font-semibold text-right" style="padding:8px 10px;">Subtotal</th>
                                    </tr>
                                </thead>
                                <tbody id="pt-corpo-itens" class="divide-y divide-slate-100 text-slate-700"></tbody>
                            </table>
                            <div class="border-t border-slate-200 bg-slate-50 px-3 py-2.5 space-y-1 text-xs">
                                <div class="flex justify-between text-slate-600"><span>Frete</span><span id="pt-frete" class="font-semibold"></span></div>
                                <div class="flex justify-between text-slate-900 text-sm"><span class="font-bold">Total do pedido</span><span id="pt-total" class="font-bold"></span></div>
                                <div id="pt-linha-modalidade" class="text-right text-[10px] font-bold uppercase tracking-widest text-blue-700"></div>
                            </div>
                        </div>
                    </div>

                    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label class="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Filial de criação</label>
                            <div class="pt-dropdown">
                                <button type="button" class="pt-btn" id="pt-btn-filres" onclick="ptToggle('filres')">
                                    <span id="pt-txt-filres">01005</span>
                                    <i class="fas fa-chevron-down text-slate-400 text-xs"></i>
                                </button>
                                <div class="pt-lista" id="pt-lista-filres">
                                    <div class="pt-item selecionado" data-v="01005" onclick="ptSelecionar('filres', '01005', '01005')">01005</div>
                                    <div class="pt-item" data-v="01039" onclick="ptSelecionar('filres', '01039', '01039')">01039</div>
                                </div>
                                <input type="hidden" id="pt-val-filres" value="01005">
                            </div>
                        </div>

                                        <div>
                            <label class="block text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1.5">Parcelas</label>
                            <div class="pt-dropdown">
                                <button type="button" class="pt-btn" id="pt-btn-parc" onclick="ptToggle('parc')">
                                    <span id="pt-txt-parc">1x (à vista)</span>
                                    <i class="fas fa-chevron-down text-slate-400 text-xs"></i>
                                </button>
                                <div class="pt-lista pt-sobe" id="pt-lista-parc"></div>
                                <input type="hidden" id="pt-val-parc" value="1">
                            </div>
                            <p id="pt-dica-parc" class="text-[10px] text-slate-400 mt-1.5">1x–3x: valor à vista · 4x–10x: valor parcelado</p>
                        </div>
                    </div>
                </div>

                <!-- AVISOS OBRIGATÓRIOS -->
                <div class="mx-6 mb-4 bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-900 space-y-1">
                    <p class="font-bold uppercase tracking-wide text-[10px] mb-1">Atenção — como o orçamento será criado</p>
                    <p>• Status: <b>Bloqueado</b></p>
                    <p>• Forma de pagamento: <b>BOL em 1x</b></p>
                    <p>• Cliente: <b>cliente padrão</b></p>
                    <p>• <b>SEM RT</b></p>
                </div>

                <!-- CHECKBOX DE CIÊNCIA -->
                <label class="mx-6 mb-6 flex items-start gap-2.5 text-xs text-slate-600 cursor-pointer select-none">
                    <input type="checkbox" id="pt-checkbox-ciente" onchange="ptToggleEnviar(this)" class="mt-0.5 w-4 h-4 accent-blue-700 cursor-pointer">
                    <span>Estou ciente que devo fazer as alterações necessárias no orçamento gerado no Protheus (cliente, condições de pagamento, RT e demais informações).</span>
                </label>
            </div>

            <div class="flex gap-3 px-6 pb-6">
                <button type="button" id="pt-btn-voltar" onclick="ptVoltarPasso()" class="hidden flex-1 border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest"><i class="fas fa-arrow-left mr-1"></i> Voltar</button>
                <button type="button" onclick="fecharModalProtheus()" class="flex-1 border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest">Cancelar</button>
                <button type="button" id="pt-btn-proximo" onclick="ptAvancarPasso()" class="flex-[2] bg-slate-900 hover:bg-black active:scale-[0.98] text-white font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest">Próximo</button>
                <button type="button" id="pt-btn-enviar" onclick="enviarParaProtheus()" disabled class="hidden flex-[2] bg-slate-900 text-white font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest opacity-40 cursor-not-allowed"><i class="fas fa-paper-plane mr-1"></i> Enviar para o Protheus</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) window.fecharModalProtheus();
        if (!e.target.closest('.pt-dropdown')) {
            document.querySelectorAll('.pt-lista.aberto').forEach(l => l.classList.remove('aberto'));
        }
    });
})();

let _ptReqAtual = null;

function ptModalidade() {
    const n = parseInt(document.getElementById('pt-val-parc').value) || 1;
    return n <= 3 ? 'a_vista' : 'parcelado';
}

function ptRenderItens() {
    const req = _ptReqAtual;
    if (!req) return;
    const snap = req.snapshot || {};
    const modalidade = ptModalidade();
    const corpo = document.getElementById('pt-corpo-itens');

    corpo.innerHTML = (req.itens || []).map(it => {
        const unit = modalidade === 'a_vista'
            ? (it.valorUnitarioAVista || 0)
            : (it.valorUnitarioParcelado || it.valorUnitarioAVista || 0);
        const sub = modalidade === 'a_vista'
            ? (it.subtotalAVista || unit * (parseInt(it.qtd) || 0))
            : (it.subtotalParcelado || unit * (parseInt(it.qtd) || 0));
        return `<tr>
            <td class="font-mono text-slate-500" style="padding:8px 10px;">${it.codigo || '-'}</td>
            <td style="padding:8px 10px;">${it.descricao || 'Item'}</td>
            <td class="text-center font-semibold" style="padding:8px 10px;">${it.qtd || 0}</td>
            <td class="text-right" style="padding:8px 10px;">${parseFloat(unit).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
            <td class="text-right font-semibold" style="padding:8px 10px;">${parseFloat(sub).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}</td>
        </tr>`;
    }).join('');

    const pctFrete = parseFloat(snap.percentualFrete) || 0;
    const baseBruta = modalidade === 'a_vista'
        ? (snap.totalBrutoAVista || req.valor_alvo || 0)
        : (snap.totalBrutoParcelado || (snap.totalBrutoAVista || req.valor_alvo || 0) * 1.05);
    const frete = pctFrete > 0
        ? Math.round(baseBruta * (pctFrete / 100) * 100) / 100
        : (snap.valorFrete || 0);
    const total = modalidade === 'a_vista'
        ? (snap.totalGeralAVista || req.valor_alvo || 0)
        : (snap.totalGeralParcelado || (snap.totalGeralAVista || req.valor_alvo || 0) * 1.05);

    document.getElementById('pt-frete').textContent = parseFloat(frete).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    document.getElementById('pt-total').textContent = parseFloat(total).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    document.getElementById('pt-linha-modalidade').textContent = modalidade === 'a_vista' ? 'Valores à vista' : 'Valores parcelados';
}

function ptMontarParcelas() {
    const lista = document.getElementById('pt-lista-parc');
    let html = '';
    for (let n = 1; n <= 10; n++) {
        const label = n <= 3 ? `${n}x (à vista)` : `${n}x (parcelado)`;
        html += `<div class="pt-item ${n === 1 ? 'selecionado' : ''}" data-v="${n}" onclick="ptSelecionar('parc', '${n}', '${label}')">${label}</div>`;
    }
    lista.innerHTML = html;
}

window.abrirModalProtheus = function (id) {
    if (!isFilialLiberadaProtheus()) return;

    const req = window.minhasSolicitacoes.find(s => s.id === id);
    if (!req) return;

    // Só permite enviar se o RCA estiver cadastrado
    if (!window.rcaVendedor) {
        abrirModalRcaAviso();
        return;
    }

    _ptReqAtual = req;
    document.getElementById('pt-alerta').classList.add('hidden');

    // Reseta para o Passo 1
    document.getElementById('pt-passo-1').classList.remove('hidden');
    document.getElementById('pt-passo-2').classList.add('hidden');
    document.getElementById('pt-btn-voltar').classList.add('hidden');
    document.getElementById('pt-btn-proximo').classList.remove('hidden');
    document.getElementById('pt-btn-enviar').classList.add('hidden');
    document.getElementById('pt-passo-indicador').textContent = 'Passo 1 de 2';
    document.getElementById('pt-pass').value = '';
    const checkbox = document.getElementById('pt-checkbox-ciente');
    checkbox.checked = false;
    document.getElementById('pt-btn-enviar').disabled = true;
    document.getElementById('pt-btn-enviar').classList.add('opacity-40', 'cursor-not-allowed');

    document.getElementById('pt-codigo').textContent = req.codigo_orcamento ? `#${req.codigo_orcamento}` : '-';
    document.getElementById('pt-val-parc').value = '1';
    document.getElementById('pt-txt-parc').textContent = '1x (à vista)';
    ptMontarParcelas();

    // Reseta filial de criação para o padrão
    document.getElementById('pt-val-filres').value = '01005';
    document.getElementById('pt-txt-filres').textContent = '01005';
    document.getElementById('pt-lista-filres').querySelectorAll('.pt-item').forEach(i => i.classList.toggle('selecionado', i.dataset.v === '01005'));

    ptRenderItens();

    document.body.classList.add('clim-modal-aberto');
    const modal = document.getElementById('modal-protheus');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.fecharModalProtheus = function () {
    document.body.classList.remove('clim-modal-aberto');
    const modal = document.getElementById('modal-protheus');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    _ptReqAtual = null;
};

// Mostrar/ocultar senha do Protheus
window.ptVerSenha = function (btn) {
    const input = document.getElementById('pt-pass');
    const icone = btn.querySelector('i');
    const mostrando = input.type === 'text';
    input.type = mostrando ? 'password' : 'text';
    icone.classList.toggle('fa-eye', mostrando);
    icone.classList.toggle('fa-eye-slash', !mostrando);
};

// Navegação entre passos do modal Protheus
window.ptAvancarPasso = function () {
    const user = document.getElementById('pt-user').value.trim();
    const pass = document.getElementById('pt-pass').value;
    if (!user || !pass) {
        const el = document.getElementById('pt-alerta');
        el.textContent = 'Informe usuário e senha do Protheus para continuar.';
        el.classList.remove('hidden');
        return;
    }
    document.getElementById('pt-alerta').classList.add('hidden');
    document.getElementById('pt-passo-1').classList.add('hidden');
    document.getElementById('pt-passo-2').classList.remove('hidden');
    document.getElementById('pt-btn-voltar').classList.remove('hidden');
    document.getElementById('pt-btn-proximo').classList.add('hidden');
    document.getElementById('pt-btn-enviar').classList.remove('hidden');
    document.getElementById('pt-passo-indicador').textContent = 'Passo 2 de 2';
};

window.ptVoltarPasso = function () {
    document.getElementById('pt-passo-2').classList.add('hidden');
    document.getElementById('pt-passo-1').classList.remove('hidden');
    document.getElementById('pt-btn-voltar').classList.add('hidden');
    document.getElementById('pt-btn-enviar').classList.add('hidden');
    document.getElementById('pt-btn-proximo').classList.remove('hidden');
    document.getElementById('pt-passo-indicador').textContent = 'Passo 1 de 2';
};

// Só libera o envio quando o vendedor marcar a ciência
window.ptToggleEnviar = function (checkbox) {
    const btn = document.getElementById('pt-btn-enviar');
    btn.disabled = !checkbox.checked;
    btn.classList.toggle('opacity-40', !checkbox.checked);
    btn.classList.toggle('cursor-not-allowed', !checkbox.checked);
    btn.classList.toggle('hover:bg-black', checkbox.checked);
    btn.classList.toggle('active:scale-[0.98]', checkbox.checked);
};

window.ptToggle = function (qual) {
    document.querySelectorAll('.pt-lista.aberto').forEach(l => l.classList.remove('aberto'));
    document.getElementById('pt-lista-' + qual).classList.add('aberto');
};

window.ptSelecionar = function (qual, valor, label) {
    document.getElementById('pt-val-' + qual).value = valor;
    document.getElementById('pt-txt-' + qual).textContent = label;
    document.getElementById('pt-lista-' + qual).querySelectorAll('.pt-item').forEach(i => {
        i.classList.toggle('selecionado', i.dataset.v === valor);
    });
    document.getElementById('pt-lista-' + qual).classList.remove('aberto');
    if (qual === 'parc') ptRenderItens();
};

// ---------- Toast (avisos na tela, sem alert) ----------
window.toastClim = function (mensagem, tipo = 'sucesso') {
    let wrap = document.getElementById('clim-toast-wrap');
    if (!wrap) {
        wrap = document.createElement('div');
        wrap.id = 'clim-toast-wrap';
        wrap.style.cssText = 'position:fixed;top:16px;right:16px;z-index:99999;display:flex;flex-direction:column;gap:10px;width:min(380px,calc(100vw - 32px));pointer-events:none;';
        document.body.appendChild(wrap);
        const st = document.createElement('style');
        st.textContent = `
            .clim-toast { pointer-events:all; display:flex; align-items:flex-start; gap:10px; background:#0f172a; color:#e2e8f0; padding:12px 14px; border-radius:10px; box-shadow:0 12px 32px rgba(0,0,0,.35); font-size:13px; line-height:1.45; border-left:3px solid #3b82f6; animation:climTIn .28s cubic-bezier(.21,1.02,.73,1); }
            .clim-toast.sucesso { border-left-color:#22c55e; }
            .clim-toast.erro { border-left-color:#ef4444; }
            .clim-toast.aviso { border-left-color:#f59e0b; }
            .clim-toast button { flex-shrink:0; background:none; border:none; color:#64748b; font-size:16px; line-height:1; cursor:pointer; padding:2px; }
            .clim-toast button:hover { color:#e2e8f0; }
            @keyframes climTIn { from { opacity:0; transform:translateX(30px); } to { opacity:1; transform:translateX(0); } }
            .clim-toast.saindo { opacity:0; transform:translateX(30px); transition:all .25s ease; }
        `;
        document.head.appendChild(st);
    }
    const el = document.createElement('div');
    el.className = 'clim-toast ' + tipo;
    el.innerHTML = '<div style="flex:1;white-space:pre-line;"></div><button aria-label="Fechar">&times;</button>';
    el.querySelector('div').textContent = mensagem;
    const fechar = () => { el.classList.add('saindo'); setTimeout(() => el.remove(), 260); };
    el.querySelector('button').onclick = fechar;
    wrap.appendChild(el);
    setTimeout(fechar, 6000);
};

window.enviarParaProtheus = async function () {
    const req = _ptReqAtual;
    if (!req) return;
    document.getElementById('pt-alerta').classList.add('hidden');

    const temRT = false; // RT não é enviado no momento

    // LOADING: exibe overlay enquanto o Protheus processa
    const overlayLoading = document.createElement('div');
    overlayLoading.style.cssText = 'position:fixed;inset:0;z-index:99998;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(10,22,40,.88);backdrop-filter:blur(4px);';
    overlayLoading.innerHTML = `
        <style>@keyframes ptspin{to{transform:rotate(360deg)}}</style>
        <div style="text-align:center;">
            <svg width="64" height="64" viewBox="0 0 100 100" style="animation:ptspin 1s linear infinite;margin:0 auto 18px;display:block;">
                <circle cx="50" cy="50" r="44" fill="none" stroke="#3b82f6" stroke-width="4" stroke-dasharray="200" stroke-dashoffset="140" stroke-linecap="round"/>
            </svg>
            <p style="color:#e2e8f0;font-size:15px;font-weight:700;letter-spacing:.05em;margin:0;">Enviando para o Protheus...</p>
            <p style="color:#64748b;font-size:11px;margin-top:8px;">Aguarde, estamos criando o orçamento</p>
        </div>`;
    document.body.appendChild(overlayLoading);
    const removerLoading = () => { if (overlayLoading.parentNode) overlayLoading.parentNode.removeChild(overlayLoading); };

    const parcelas = parseInt(document.getElementById('pt-val-parc').value) || 1;
    const modalidade = ptModalidade(); // 'a_vista' (1x-3x) ou 'parcelado' (4x-10x)
    const snap = req.snapshot || {};

    // Helpers de arredondamento no padrão do Protheus (4 casas)
    const r2 = v => Math.round((parseFloat(v) || 0) * 100) / 100;
    const r4 = v => Math.round((parseFloat(v) || 0) * 10000) / 10000;

    // Frete e total conforme a modalidade escolhida
    const pctFrete = parseFloat(snap.percentualFrete) || 0;
    const baseBruta = modalidade === 'a_vista'
        ? (snap.totalBrutoAVista || req.valor_alvo || 0)
        : (snap.totalBrutoParcelado || (snap.totalBrutoAVista || req.valor_alvo || 0) * 1.05);
    const valFrete = pctFrete > 0 ? r4(baseBruta * (pctFrete / 100)) : r4(snap.valorFrete || 0);
    const valPagto = modalidade === 'a_vista'
        ? r4(snap.totalGeralAVista || req.valor_alvo || 0)
        : r4(snap.totalGeralParcelado || 0);

    // Data de hoje no formato AAAAMMDD
    const hoje = new Date();
    const dataPagto = `${hoje.getFullYear()}${String(hoje.getMonth() + 1).padStart(2, '0')}${String(hoje.getDate()).padStart(2, '0')}`;

    // ============================================================
    // PAYLOAD NO FORMATO OFICIAL DO PROTHEUS (REST wscmporc/orcamento)
    // Campos chapados conforme contrato recebido do TI
    // ============================================================
    const payloadProtheus = {
        codigoOrcamento: String(req.codigo_orcamento),
        rca: window.rcaVendedor,
        comis: 0,
        tpFret: "C",
        valFrete: valFrete,
        temRt: "N",
        pgtoRt: "",
        vendRt: "",
        valorRt: "",
        filial: document.getElementById('pt-val-filres')?.value || "01005",
        itens: (req.itens || []).map(it => {
            const qtd = parseInt(it.qtd) || 0;
            const valorUni = r4(modalidade === 'a_vista'
                ? (it.valorUnitarioAVista || 0)
                : (it.valorUnitarioParcelado || it.valorUnitarioAVista || 0));
            return {
                qtd: qtd,
                codigo: parseInt(it.codigo) || 0,
                valorUni: valorUni,
                filRes: document.getElementById('pt-val-filres')?.value || "01005"
            };
        }),
        pagto: [
            {
                dataPagto: dataPagto,
                valPagto: valPagto,
                formaPagto: "BOL",
                adminisPagto: " ",
                numcartPagto: " ",
                formaidPagto: " ",
                moedaPagto: 0
            }
        ]
    };

    // ============================================================
    // SERIALIZAÇÃO COM 4 CASAS DECIMAIS (padrão Protheus)
    // JSON.stringify corta zeros à direita (646.88), então marcamos
    // os números e reescrevemos com toFixed(4) — inteiros ficam inteiros.
    // ============================================================
    function serializarProtheus(obj) {
        const MARCADOR = '@@NUM:';
        const marcado = JSON.stringify(obj, (k, v) => (typeof v === 'number' ? MARCADOR + v : v));
        return marcado.replace(/"@@NUM:([-\d.eE+]+)"/g, (m, n) => {
            const num = parseFloat(n);
            return Number.isInteger(num) ? String(num) : num.toFixed(4);
        });
    }

    const jsonEnvio = serializarProtheus(payloadProtheus);

    // ============================================================
    // ENVIO REAL À API DO PROTHEUS (PRODUÇÃO)
    // ============================================================
    const ENDPOINT_PROTHEUS = 'https://climario2004185566.protheus.cloudtotvs.com.br:8400/rest/wscmporc/orcamento';

    let resultadoApi = null;
    let erroApi = null;
    try {
        // Credenciais do Passo 1 (memória apenas — nunca salvas)
        const authUser = (document.getElementById('pt-user')?.value || '').trim();
        const authPass = document.getElementById('pt-pass')?.value || '';
        const authHeader = 'Basic ' + btoa(unescape(encodeURIComponent(`${authUser}:${authPass}`)));

        const resp = await fetch(ENDPOINT_PROTHEUS, {
            method: 'POST',
            headers: {
                'Accept': 'application/json',
                'Content-Type': 'application/json',
                'Authorization': authHeader
            },
            body: jsonEnvio
        });
        const textoBruto = await resp.text();
        let dadosResposta = null;
        try { dadosResposta = JSON.parse(textoBruto); } catch (e) { dadosResposta = textoBruto; }
        resultadoApi = { status_http: resp.status, sucesso: resp.ok, corpo: dadosResposta };
    } catch (e) {
        erroApi = {
            mensagem: e.message,
            causaProvavel: 'Provavelmente CORS (o Protheus não libera chamadas diretas do navegador) ou indisponibilidade de rede/rede VPN.'
        };
    }

    // ============================================================
    // LOG NO CONSOLE: registra exatamente o que foi enviado e o que voltou
    // ============================================================
    console.log('[Protheus] ========== CONFERÊNCIA ==========');
    console.log('[Protheus] Endpoint:', ENDPOINT_PROTHEUS);
    console.log('[Protheus] Enviado:', payloadProtheus);
    console.log('[Protheus] JSON raw:', jsonEnvio);
    console.log('[Protheus] Resposta:', resultadoApi || erroApi);
    console.log('[Protheus] ==================================');

    // Se a API falhou ou respondeu erro: NÃO marca como enviado no banco
    if (erroApi || !resultadoApi || !resultadoApi.sucesso) {
        removerLoading();
        abrirModalErroProtheus(erroApi, resultadoApi);
        return;
    }

    // Sucesso: usa o número OFICIAL devolvido pelo Protheus
    const numeroFicticio = 'O' + String(Date.now()).slice(-6);
    const numeroOficial = (resultadoApi.corpo && resultadoApi.corpo.orcamento) ? String(resultadoApi.corpo.orcamento) : numeroFicticio;
    const { error: erroGrava } = await supabase
        .from('solicitacoes_orcamento')
        .update({ orc_protheus: numeroOficial })
        .eq('id', req.id);

    if (erroGrava) {
        removerLoading();
        window.toastClim('Orçamento criado no Protheus, mas falhou ao registrar localmente: ' + erroGrava.message, 'aviso', 0);
        return;
    }
    req.orc_protheus = numeroOficial;
    renderizarMinhasSolicitacoes(window.minhasSolicitacoes);

    // Itens com descrição (o payload do Protheus não leva descrição, então enriquece com os dados do orçamento)
    const descricoes = {};
    (req.itens || []).forEach(it => { descricoes[String(it.codigo)] = it.descricao || ''; });
    const itensComDescricao = payloadProtheus.itens.map(pi => ({ ...pi, descricao: descricoes[String(pi.codigo)] || '' }));

    removerLoading();
    window.fecharModalProtheus();
    abrirModalSucessoProtheus({ numero: numeroOficial, itens: itensComDescricao, frete: valFrete, total: valPagto }, req, temRT);
};

// Abre o modal do orçamento já criado no Protheus (visualização, sem reenvio)
window.verOrcamentoProtheus = function (id) {
    const req = window.minhasSolicitacoes.find(s => s.id === id);
    if (!req || !req.orc_protheus) return;
    const snap = req.snapshot || {};
    const itens = (req.itens || []).map(it => ({
        codigo: it.codigo,
        descricao: it.descricao,
        qtd: parseInt(it.qtd) || 0,
        valorUni: it.valorUnitarioAVista || 0
    }));
    abrirModalSucessoProtheus({
        numero: req.orc_protheus,
        itens,
        frete: snap.valorFrete || 0,
        total: snap.totalGeralAVista || req.valor_alvo || 0
    }, req, parseFloat(req.rt) > 0);
};

// ============================================================
// ERRO: FALHA AO CRIAR ORÇAMENTO NO PROTHEUS (modal com o log)
// ============================================================
(function injetarModalErroProtheus() {
    const modal = document.createElement('div');
    modal.id = 'modal-pt-erro';
    modal.className = 'fixed inset-0 z-50 hidden items-center justify-center p-4';
    modal.style.cssText = 'background:rgba(10,22,40,.6);backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto p-7">
            <div class="text-center">
                <div class="w-14 h-14 rounded-xl bg-red-100 text-red-600 flex items-center justify-center mx-auto mb-4">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12.5"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
                </div>
                <h3 class="text-lg font-bold text-slate-900">Erro ao criar orçamento no Protheus</h3>
                <p class="text-xs text-slate-400 mt-1">O orçamento <b>NÃO</b> foi criado e <b>NÃO</b> foi marcado como enviado.</p>
            </div>

            <div class="mt-5 bg-slate-50 border border-slate-200 rounded-lg p-4 text-xs space-y-2">
                <div class="flex justify-between"><span class="text-slate-500">Status HTTP</span><b id="pte-status" class="font-mono text-red-600"></b></div>
                <div id="pte-campos" class="space-y-1.5 border-t border-slate-200 pt-2"></div>
            </div>

            <div class="mt-3">
                <p class="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">Resposta bruta do servidor</p>
                <pre id="pte-bruto" class="bg-slate-900 text-slate-200 text-[11px] rounded-lg p-3 overflow-x-auto whitespace-pre-wrap font-mono max-h-48 overflow-y-auto"></pre>
            </div>

            <button type="button" onclick="fecharModalErroProtheus()" class="w-full mt-5 bg-slate-900 hover:bg-black active:scale-[0.98] text-white font-semibold py-3 rounded-lg transition-all text-xs uppercase tracking-widest">Entendido, fechar</button>
        </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) window.fecharModalErroProtheus(); });
})();

// O Protheas às vezes manda dois JSONs grudados numa string; extrai todos que conseguir
function parsearErroProtheus(corpo) {
    const partes = [];
    if (corpo && typeof corpo === 'object') { partes.push(corpo); return partes; }
    if (typeof corpo !== 'string') return partes;
    const blocos = corpo.match(/\{[^]*?\}/g) || [];
    blocos.forEach(b => { try { partes.push(JSON.parse(b)); } catch (e) { /* ignora bloco inválido */ } });
    return partes;
}

function abrirModalErroProtheus(erroApi, resultadoApi) {
    document.getElementById('pte-status').textContent = resultadoApi ? `HTTP ${resultadoApi.status_http}` : 'FALHA DE REDE';

    let corpo = null;
    if (resultadoApi) corpo = resultadoApi.corpo;
    if (!corpo && erroApi) corpo = JSON.stringify(erroApi);

    const campos = document.getElementById('pte-campos');
    const partes = parsearErroProtheus(corpo);

    if (partes.length > 0) {
        // Junta os campos de todas as partes (errorCode, errorMessage, mensagem...)
        const vistos = {};
        let html = '';
        partes.forEach(p => {
            Object.entries(p).forEach(([chave, valor]) => {
                if (vistos[chave]) return;
                vistos[chave] = true;
                let exib = valor;
                if (typeof valor === 'object') {
                    try { exib = JSON.stringify(valor); } catch (e) { exib = String(valor); }
                }
                html += `<div class="flex justify-between gap-4"><span class="text-slate-500">${chave}</span><b class="font-mono text-right break-all">${String(exib)}</b></div>`;
            });
        });
        campos.innerHTML = html || '<p class="text-slate-400 italic">Sem campos estruturados.</p>';
    } else {
        campos.innerHTML = '<p class="text-slate-400 italic">Não foi possível interpretar a resposta.</p>';
    }

    document.getElementById('pte-bruto').textContent = (typeof corpo === 'string') ? corpo : JSON.stringify(corpo, null, 2);

    document.body.classList.add('clim-modal-aberto');
    const modal = document.getElementById('modal-pt-erro');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

window.fecharModalErroProtheus = function () {
    document.body.classList.remove('clim-modal-aberto');
    const modal = document.getElementById('modal-pt-erro');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

// ============================================================
// MEU PERFIL (cadastro do RCA do vendedor)
// ============================================================
(function injetarModalPerfil() {
    const modal = document.createElement('div');
    modal.id = 'modal-perfil';
    modal.className = 'fixed inset-0 z-50 hidden items-center justify-center p-4';
    modal.style.cssText = 'background:rgba(10,22,40,.6);backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-md p-7">
            <div class="flex items-start justify-between mb-5">
                <div>
                    <h3 class="text-lg font-bold text-slate-900">Meu Perfil</h3>
                    <p class="text-xs text-slate-400 mt-1">Seu RCA é obrigatório para enviar orçamentos ao Protheus.</p>
                </div>
                <button type="button" onclick="fecharModalPerfil()" class="text-slate-400 hover:text-slate-700 text-xl leading-none px-1">&times;</button>
            </div>

            <div class="space-y-4">
                <div>
                    <label class="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Nome</label>
                    <input type="text" id="perfil-campo-nome" class="w-full px-3 py-2.5 rounded border text-sm outline-none transition-all bg-slate-50 text-slate-900 border-slate-200 focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700">
                </div>
                <div>
                    <label class="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">RCA</label>
                    <input type="text" id="perfil-campo-rca" placeholder="Seu código RCA" class="w-full px-3 py-2.5 rounded border text-sm outline-none transition-all bg-slate-50 text-slate-900 border-slate-200 focus:ring-2 focus:ring-blue-700/20 focus:border-blue-700">
                </div>
                <div class="grid grid-cols-2 gap-3">
                    <div>
                        <label class="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">Filial</label>
                        <input type="text" id="perfil-campo-filial" readonly class="w-full px-3 py-2.5 rounded border text-sm bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed">
                    </div>
                    <div>
                        <label class="block text-[11px] font-semibold text-slate-500 uppercase tracking-wide mb-1.5">E-mail</label>
                        <input type="text" id="perfil-campo-email" readonly class="w-full px-3 py-2.5 rounded border text-sm bg-slate-100 text-slate-500 border-slate-200 cursor-not-allowed">
                    </div>
                </div>
            </div>

            <div class="flex gap-3 mt-6">
                <button type="button" onclick="fecharModalPerfil()" class="flex-1 border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest">Cancelar</button>
                <button type="button" onclick="salvarPerfil()" id="btn-salvar-perfil" class="flex-1 bg-blue-700 hover:bg-blue-800 active:scale-[0.98] text-white font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest">Salvar</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) window.fecharModalPerfil(); });
})();

window.abrirModalPerfil = async function () {
    // Busca os dados mais recentes do perfil
    try {
        const { data } = await supabase
            .from('usuarios')
            .select('nome, rca, filial, email')
            .eq('id', window.userIdVendedor)
            .single();
        if (data) {
            window.rcaVendedor = String(data.rca || '').trim();
            window.nomeVendedor = data.nome || window.nomeVendedor;
            window.emailVendedor = data.email || window.emailVendedor;
        }
    } catch (e) { /* mantém os valores em memória */ }

    document.getElementById('perfil-campo-nome').value = window.nomeVendedor || '';
    document.getElementById('perfil-campo-rca').value = window.rcaVendedor || '';
    document.getElementById('perfil-campo-filial').value = window.filialVendedor || '';
    document.getElementById('perfil-campo-email').value = (window.emailVendedor || document.getElementById('perfil-email')?.textContent || '');

    document.body.classList.add('clim-modal-aberto');
    const modal = document.getElementById('modal-perfil');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
};

window.fecharModalPerfil = function () {
    document.body.classList.remove('clim-modal-aberto');
    const modal = document.getElementById('modal-perfil');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

window.salvarPerfil = async function () {
    const nome = document.getElementById('perfil-campo-nome').value.trim();
    const rca = document.getElementById('perfil-campo-rca').value.trim();
    const btn = document.getElementById('btn-salvar-perfil');
    if (!rca) {
        window.toastClim('Informe seu RCA para salvar.', 'erro');
        return;
    }
    const original = btn.innerText;
    btn.innerText = 'Salvando...';
    btn.disabled = true;

    const { error } = await supabase
        .from('usuarios')
        .update({ nome, rca })
        .eq('id', window.userIdVendedor);

    btn.innerText = original;
    btn.disabled = false;

    if (error) {
        window.toastClim('Erro ao salvar: ' + error.message, 'erro');
        return;
    }
    window.nomeVendedor = nome;
    window.rcaVendedor = rca;
    window.fecharModalPerfil();
    window.toastClim('Perfil salvo com sucesso!', 'sucesso');
};

// ============================================================
// AVISO: RCA NÃO CADASTRADO (bloqueia envio ao Protheus)
// ============================================================
(function injetarModalRcaAviso() {
    const modal = document.createElement('div');
    modal.id = 'modal-rca-aviso';
    modal.className = 'fixed inset-0 z-50 hidden items-center justify-center p-4';
    modal.style.cssText = 'background:rgba(10,22,40,.6);backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-md p-7 text-center">
            <div class="w-14 h-14 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto mb-4">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13.5"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
            </div>
            <h3 class="text-lg font-bold text-slate-900 mb-2">RCA não cadastrado</h3>
            <p class="text-sm text-slate-500 mb-6">Para enviar orçamentos ao Protheus é necessário ter o seu <b>RCA</b> cadastrado no perfil. Cadastre agora para continuar.</p>
            <div class="flex gap-3">
                <button type="button" onclick="fecharModalRcaAviso()" class="flex-1 border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest">Agora não</button>
                <button type="button" onclick="fecharModalRcaAviso(); abrirModalPerfil();" class="flex-1 bg-blue-700 hover:bg-blue-800 active:scale-[0.98] text-white font-semibold py-2.5 rounded-lg transition-all text-xs uppercase tracking-widest">Cadastrar RCA</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
    modal.addEventListener('click', (e) => { if (e.target === modal) window.fecharModalRcaAviso(); });
})();

function abrirModalRcaAviso() {
    document.body.classList.add('clim-modal-aberto');
    const modal = document.getElementById('modal-rca-aviso');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

window.fecharModalRcaAviso = function () {
    document.body.classList.remove('clim-modal-aberto');
    const modal = document.getElementById('modal-rca-aviso');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

// ============================================================
// SUCESSO: PEDIDO CRIADO NO PROTHEUS (modal central)
// ============================================================
(function injetarModalSucessoProtheus() {
    const modal = document.createElement('div');
    modal.id = 'modal-pt-sucesso';
    modal.className = 'fixed inset-0 z-50 hidden items-center justify-center p-4';
    modal.style.cssText = 'background:rgba(10,22,40,.6);backdrop-filter:blur(4px);';
    modal.innerHTML = `
        <div class="bg-white rounded-xl shadow-2xl w-full max-w-3xl max-h-[92vh] overflow-y-auto p-7">
            <div class="text-center">
                <div class="w-14 h-14 rounded-xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto mb-4">
                    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                </div>
                <h3 class="text-lg font-bold text-slate-900">Orçamento criado no Protheus</h3>
                <p class="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-3 mb-1">Número do orçamento</p>
                <p id="pts-numero" class="font-mono text-3xl font-extrabold text-slate-900"></p>
            </div>

            <!-- Itens criados -->
            <div class="mt-6">
                <h4 class="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2">Itens do orçamento</h4>
                <div class="border border-slate-200 rounded-lg overflow-hidden">
                    <table class="w-full text-xs">
                        <thead>
                            <tr class="bg-slate-50 text-slate-500 text-left">
                                <th class="font-semibold" style="padding:8px 10px;">SKU</th>
                                <th class="font-semibold" style="padding:8px 10px;">Descrição</th>
                                <th class="font-semibold text-center" style="padding:8px 10px;">Qtd</th>
                                <th class="font-semibold text-right" style="padding:8px 10px;">Vlr Unit.</th>
                                <th class="font-semibold text-right" style="padding:8px 10px;">Subtotal</th>
                            </tr>
                        </thead>
                        <tbody id="pts-corpo-itens" class="divide-y divide-slate-100 text-slate-700"></tbody>
                    </table>
                    <div class="border-t border-slate-200 bg-slate-50 px-3 py-2.5 space-y-1 text-xs">
                        <div class="flex justify-between text-slate-600"><span>Frete</span><span id="pts-frete" class="font-semibold"></span></div>
                        <div class="flex justify-between text-slate-900 text-sm"><span class="font-bold">Total do pedido</span><span id="pts-total" class="font-bold"></span></div>
                    </div>
                </div>
            </div>

            <!-- Atenção -->
            <div class="mt-4 bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-900 space-y-1">
                <p class="font-bold uppercase tracking-wide text-[10px] mb-1">Atenção — como o orçamento foi criado</p>
                <p>• Status: <b>Bloqueado</b></p>
                <p>• Forma de Pagamento: <b>BOL 1x</b></p>
                <p>• Cliente: <b>Cliente Padrão</b></p>
                <p>• <b>SEM RT</b></p>
            </div>

            <p class="text-[11px] text-slate-500 leading-relaxed mt-4">Fica sob <b>compromisso do vendedor</b> alterar essas informações para os dados reais do cliente.</p>

            <div class="flex gap-3 mt-6">
                <button type="button" onclick="refazerOrcamentoProtheus()" class="flex-1 border border-slate-300 text-slate-600 hover:bg-slate-50 font-semibold py-3 rounded-lg transition-all text-xs uppercase tracking-widest"><i class="fas fa-redo mr-1"></i> Refazer</button>
                <button type="button" onclick="fecharModalSucessoProtheus()" class="flex-[2] bg-slate-900 hover:bg-black active:scale-[0.98] text-white font-semibold py-3 rounded-lg transition-all text-xs uppercase tracking-widest">OK, estou ciente</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);
})();

let _ptReqAtualSucesso = null;

function abrirModalSucessoProtheus(dados, req, temRT) {
    _ptReqAtualSucesso = req;
    document.getElementById('pts-numero').textContent = dados.numero;

    const moeda = v => parseFloat(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    document.getElementById('pts-corpo-itens').innerHTML = (dados.itens || []).map(it => {
        const qtd = parseInt(it.qtd) || 0;
        const unit = parseFloat(it.valorUni) || 0;
        return `<tr>
            <td class="font-mono text-slate-500" style="padding:8px 10px;">${it.codigo || '-'}</td>
            <td style="padding:8px 10px;">${it.descricao || 'Item'}</td>
            <td class="text-center font-semibold" style="padding:8px 10px;">${qtd}</td>
            <td class="text-right" style="padding:8px 10px;">${moeda(unit)}</td>
            <td class="text-right font-semibold" style="padding:8px 10px;">${moeda(unit * qtd)}</td>
        </tr>`;
    }).join('');
    const elFrete = document.getElementById('pts-frete');
    if (elFrete) elFrete.textContent = moeda(dados.frete);
    const elTotal = document.getElementById('pts-total');
    if (elTotal) elTotal.textContent = moeda(dados.total);

    document.body.classList.add('clim-modal-aberto');
    const modal = document.getElementById('modal-pt-sucesso');
    modal.classList.remove('hidden');
    modal.classList.add('flex');
}

window.fecharModalSucessoProtheus = function () {
    document.body.classList.remove('clim-modal-aberto');
    const modal = document.getElementById('modal-pt-sucesso');
    modal.classList.add('hidden');
    modal.classList.remove('flex');
};

// Refazer: reabre o modal de envio (ao enviar, o update sobrescreve o orc_protheus no banco)
window.refazerOrcamentoProtheus = function () {
    const req = _ptReqAtualSucesso;
    window.fecharModalSucessoProtheus();
    if (req) window.abrirModalProtheus(req.id);
};