/* ═══════════════════════════════════════════════════════════════════════════
   ORBE ENTRELAÇADA
   Uma esfera de partículas que vive no topo da página. Com o site aberto em duas
   janelas, cada uma ganha a sua orbe e elas se ligam: os filamentos de uma
   atravessam a tela e formam o núcleo da outra.

   Recriação do efeito de janelas entrelaçadas de Bjørn Staal.
   WebGL 2 puro, sem bibliotecas. No HTML precisa apenas de:
     <canvas id="orbeCanvas">   tela fixa, transparente, atrás do conteúdo
     <div id="orbe">            o lugar da orbe na página (ela fica no centro dele)
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
    'use strict';

    // ═══ AJUSTES ═══════════════════════════════════════════════════════════
    // Uma cor por janela, na ordem em que são abertas. "raio" é relativo à primeira;
    // "seda" alta = filamentos nítidos, baixa = casca mais esfumaçada;
    // e o núcleo que cada cor forma dentro da outra orbe: "fios" = quantidade de
    // filamentos, "luz" = brilho, "recheio" = miolo difuso (alto encobre os fios).
    const ORBES = [
        { cor: [0.26, 1.00, 0.53], raio: 1.00, seda: 7.0, fios: 0.75, luz: 0.83, recheio: 0.12 },   // verde-esmeralda
        { cor: [1.00, 0.05, 0.19], raio: 0.90, seda: 4.5, fios: 0.90, luz: 1.50, recheio: 0.12 },   // carmim
        { cor: [0.20, 0.50, 1.00], raio: 0.95, seda: 7.0, fios: 0.75, luz: 0.83, recheio: 0.12 },   // azul
        { cor: [1.00, 0.55, 0.14], raio: 0.90, seda: 5.2, fios: 0.90, luz: 1.35, recheio: 0.12 }    // âmbar
    ];
    const RAIO           = 140;     // raio máximo da orbe, em px (encolhe se o lugar for menor)
    const BRILHO         = 0.50;    // luz de cada orbe
    const LUZ_CENTRO     = 1.5;     // luz da orbe do centro: 1 = discreta, 1.5 = acesa, 2 = quase estourando
    const GLOW           = 0.10;    // halo suave
    const NITIDEZ        = 2.5;     // reforço dos filamentos: 0 = nenhum, 1 = nítido, 2 = bem marcado
    const VELOCIDADE     = 3.5;     // ritmo dos filamentos da casca externa: 1 = o mesmo do centro
    const TENTACULO      = 1.0;     // s para os filamentos alcançarem a outra orbe ao abrir a segunda janela
    const FORMACAO       = 3.0;     // s para eles formarem o núcleo, depois que começam a chegar
    const NUCLEO_INICIAL = 0.40;    // tamanho com que a orbe do centro surge, só com a borda (1 = tamanho final)
    const ROLAGEM        = 0.15;    // quanto a rolagem da página balança a orbe: 0 = nada, 1 = como arrastar a janela

    const tela  = document.getElementById('orbeCanvas');
    const lugar = document.getElementById('orbe');
    if (!tela || !lugar) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;   // o CSS já recolhe o espaço
    const toque = window.matchMedia('(pointer: coarse)').matches;

    // Partículas: LARG × linhas. A quantidade usada acompanha o tamanho da orbe em pixels.
    const LARG = toque ? 512 : 1024;
    const ALT  = toque ? 256 : 640;
    const DENSIDADE = 19.5;         // partículas por (raio em pixels)²

    // Volta completa de uma partícula conectada: casca → ponte → núcleo → casca.
    const CICLO = 24;       // segundos por volta
    const SAI   = 0.54;     // fração da volta em que ela deixa a casca
    const CHEGA = 0.79;     // fração em que chega ao núcleo, onde fica até o fim

    const desistir = () => document.documentElement.classList.add('sem-orbe');
    const limita = (v, a, b) => Math.min(b, Math.max(a, v));
    const suave = (a, b, x) => { x = limita((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

    // ═══ ONDE ESTA PÁGINA ESTÁ NA TELA ═════════════════════════════════════
    // As janelas conversam em pixels de TELA. Com zoom no navegador, um pixel da
    // página vale mais ou menos que isso, então tudo passa por esta conversão.
    let zoom = 1;
    const ajuste = { x: null, y: null };
    function estimarZoom() {
        ajuste.x = ajuste.y = null;
        zoom = 1;
        if (!outerWidth || !innerWidth) return;
        const est = (outerWidth - 16) / innerWidth;
        if (Math.abs(est - 1) < 0.045) return;
        let erro = Math.abs(Math.log(est));
        // devicePixelRatio = escala do sistema × zoom: testa as escalas usuais
        for (const escala of [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3]) {
            const z = devicePixelRatio / escala, e = Math.abs(Math.log(est / z));
            if (e < erro) { erro = e; zoom = z; }
        }
    }
    // O mouse entrega a posição exata da área de conteúdo (abas, favoritos, painéis…)
    let marco = null;
    window.addEventListener('mousemove', e => {
        if (!e.isTrusted) return;
        if (!marco || marco.jx !== screenX || marco.dpr !== devicePixelRatio)
            marco = { sx: e.screenX, cx: e.clientX, jx: screenX, dpr: devicePixelRatio };
        const andou = e.clientX - marco.cx;
        if (Math.abs(andou) > 250) {
            const z = (e.screenX - marco.sx) / andou;
            if (z > 0.2 && z < 6 && Math.abs(z / zoom - 1) > 0.03) { zoom = z; ajuste.x = ajuste.y = null; }
            marco = null;
        }
        const x = e.screenX - e.clientX * zoom - screenX, y = e.screenY - e.clientY * zoom - screenY;
        if (x < -40 || x > 900 || y < -40 || y > 900) return;
        // tolerância: com escala de 125%/150% o arredondamento oscila
        if (ajuste.x === null || Math.abs(x - ajuste.x) > 2.5) ajuste.x = x;
        if (ajuste.y === null || Math.abs(y - ajuste.y) > 2.5) ajuste.y = y;
    }, { passive: true });

    function origemDaPagina() {
        const borda = Math.max(0, (outerWidth - innerWidth * zoom) / 2);
        return {
            x: screenX + (ajuste.x ?? borda),
            y: screenY + (ajuste.y ?? Math.max(0, outerHeight - innerHeight * zoom - Math.min(borda, 8)))
        };
    }
    function minhaPosicao() {
        const q = lugar.getBoundingClientRect(), o = origemDaPagina();
        const raio = Math.max(36, Math.min(RAIO, q.height / 2 - 14, q.width * 0.3));
        return {
            x: o.x + (q.left + q.width / 2) * zoom,
            y: o.y + (q.top + q.height / 2) * zoom,
            r: raio * zoom,
            rol: window.scrollY * zoom
        };
    }

    // ═══ SINCRONIZAÇÃO ENTRE JANELAS (localStorage) ════════════════════════
    const PREFIXO = 'orbe_';
    // ms sem sinal até considerar que a janela morreu. O navegador desacelera páginas
    // escondidas (outra aba na frente, janela coberta), então essas ganham mais prazo.
    const VALIDADE = 3000, VALIDADE_ESCONDIDA = 70000;
    let guarda = null;
    try { guarda = window.localStorage; guarda.getItem(PREFIXO); } catch (e) { guarda = null; }

    const eu = {
        id: Date.now() + '_' + Math.random().toString(36).substring(2, 8),
        birth: Date.now(),
        epoca: Date.now(),          // relógio comum: mantém o desenho igual em todas as janelas
        slot: -1                    // qual entrada de ORBES esta janela usa
    };
    let fechando = false, ultimaMsg = '', enviadaEm = 0;

    // Grava a cada quadro enquanto algo se move; parada, só um sinal de vida.
    function publicar() {
        if (fechando || !guarda || eu.slot < 0) return;
        // o Windows joga janelas minimizadas para -32000: sem lugar na tela, sem orbe
        if (screenX < -30000 || screenY < -30000) return retirar();
        const agora = Date.now(), dados = { ...eu, ...minhaPosicao(), escondida: document.hidden };
        const msg = JSON.stringify(dados);
        if (msg === ultimaMsg && agora - enviadaEm < 300) return;
        ultimaMsg = msg; enviadaEm = agora;
        try { guarda.setItem(PREFIXO + eu.id, JSON.stringify({ ...dados, time: agora })); } catch (e) { }
    }
    function retirar() {
        ultimaMsg = '';
        if (guarda) try { guarda.removeItem(PREFIXO + eu.id); } catch (e) { }
    }
    function lerOutras() {
        const lista = [], agora = Date.now();
        if (!guarda) return lista;
        for (let i = guarda.length - 1; i >= 0; i--) {
            const k = guarda.key(i);
            if (!k || !k.startsWith(PREFIXO) || k === PREFIXO + eu.id) continue;
            let d = null;
            try { d = JSON.parse(guarda.getItem(k)); } catch (e) { }
            const ok = d && typeof d.id === 'string' && [d.x, d.y, d.r, d.slot, d.birth, d.epoca].every(Number.isFinite);
            if (ok && agora - d.time < (d.escondida ? VALIDADE_ESCONDIDA : VALIDADE)) lista.push(d);
            else guarda.removeItem(k);
        }
        return lista;
    }
    // Escolhe a primeira cor livre e a mantém: fechar a janela verde não
    // repinta a vermelha. Em empate, quem nasceu depois troca.
    function negociar(outras) {
        for (const w of outras) eu.epoca = Math.min(eu.epoca, w.epoca);
        const antes = w => w.birth < eu.birth || (w.birth === eu.birth && w.id < eu.id);
        if (eu.slot < 0 || outras.some(w => w.slot === eu.slot && antes(w))) {
            const usados = new Set(outras.map(w => w.slot));
            eu.slot = 0;
            while (usados.has(eu.slot)) eu.slot++;
        }
    }

    // ═══ SHADERS ═══════════════════════════════════════════════════════════
    const GLSL_RUIDO = `
        uvec3 pcg(uvec3 v) {
            v = v * 1664525u + 1013904223u;
            v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
            v ^= v >> 16u;
            v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
            return v;
        }
        vec3 acaso(uvec3 v) { return vec3(pcg(v)) / 4294967296.0; }
        vec3 grad(uint h) { return vec3(uvec3(h, h >> 10, h >> 20) & 1023u) / 511.5 - 1.0; }

        // Três canais independentes de ruído de gradiente numa só chamada (~ -0.6..0.6)
        vec3 ruido(vec3 p) {
            vec3 i = floor(p), f = p - i;
            vec3 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
            vec3 soma = vec3(0.0);
            for (int c = 0; c < 8; c++) {
                ivec3 o = ivec3(c & 1, (c >> 1) & 1, (c >> 2) & 1);
                uvec3 h = pcg(uvec3(ivec3(i) + o + 4096));
                vec3 r = f - vec3(o), w = mix(1.0 - u, u, vec3(o));
                soma += w.x * w.y * w.z * vec3(dot(grad(h.x), r), dot(grad(h.y), r), dot(grad(h.z), r));
            }
            return soma;
        }`;

    const TELA_CHEIA = `
        void main() {
            vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
            gl_Position = vec4(p, 0.0, 1.0);
        }`;

    // ── FÍSICA (roda na GPU, uma vez por partícula por quadro) ─────────────
    // 1) decide ONDE a partícula deveria estar (casca → ponte → núcleo);
    // 2) puxa a partícula até lá com uma mola amortecida.
    // A forma vem do passo 1; o atraso ao arrastar a janela, o tremor e a névoa
    // quando a ponte se rompe nascem sozinhos do passo 2.
    // Tudo aqui é medido em RAIOS, a partir do centro da própria orbe.
    const FISICA = `
        layout(location = 0) out vec4 saidaPos;   // xyz posição  · w etapa (0 casca … 1 núcleo)
        layout(location = 1) out vec4 saidaVel;   // xyz velocidade · w opacidade
        uniform sampler2D tPos, tVel;
        uniform float uDt, uTempo, uLinhasNovas, uReinicia, uEscala;
        uniform vec3  uDesloc, uEixo, uPadrao;    // quanto o centro andou, direção do parceiro, "DNA" do desenho
        uniform float uDist, uRb;                 // distância até o parceiro e raio da casca dele
        uniform float uLigado, uCalma;            // conexão ativa, casca calma (0..1)
        uniform float uFase, uAvanco;             // relógio do ciclo e quanto dele já se passou desde a conexão
        uniform float uNucleo, uCobre, uMolde;    // núcleo em formação: tamanho, quanto já se fechou, e o molde (0 = só a borda … 1 = esfera)
        uniform float uSeda, uRecheio, uFios, uRitmo;   // uRitmo: velocidade da casca em relação ao núcleo
        ${GLSL_RUIDO}

        const float SAI    = ${SAI.toFixed(4)};
        const float CHEGA  = ${CHEGA.toFixed(4)};
        const float NUCLEO = 0.53;   // raio do núcleo completo em relação à casca que o hospeda

        // Raio da "membrana" ao longo do caminho: casca → cintura fina → núcleo.
        // Os números foram ajustados às medidas da ponte no vídeo. No site as orbes ficam
        // mais afastadas do que lá, então a cintura para de afinar a partir de certo ponto.
        float membrana(float s) {
            float w  = max(0.045, 0.14 * exp(-0.32 * uDist));
            float k  = max(6.0, 1.6 * uDist);
            float f  = (exp(-k * s) - exp(-k)) / (1.0 - exp(-k));   // boca do funil, na casca
            float y  = (1.0 - s) * max(uDist, 3.2) / 1.15;
            float g  = exp(-y * y);                                 // cone que emenda no núcleo
            return w + (1.0 - w) * f + (NUCLEO * uNucleo * uRb - w) * g;
        }

        void main() {
            ivec2 ij = ivec2(gl_FragCoord.xy);
            vec4 P = texelFetch(tPos, ij, 0), V = texelFetch(tVel, ij, 0);
            vec3 h = acaso(uvec3(ij, 17)), h2 = acaso(uvec3(ij, 43)), h3 = acaso(uvec3(ij, 5));
            // semente: um ponto fixo da esfera e uma fase no ciclo, iguais em todas as janelas
            float sy = 1.0 - 2.0 * h3.x, sa = 6.2831853 * h3.y, fase = h3.z;
            vec3  S = vec3(sqrt(max(0.0, 1.0 - sy * sy)) * vec2(cos(sa), sin(sa)), sy).xzy;

            // ── etapa do ciclo ─────────────────────────────────────────────
            // "andou" = quanto do ciclo se passou desde que ela deixou a casca. No começo
            // da conexão ninguém pode ter andado mais do que a própria conexão: o tentáculo
            // avança, chega ao outro lado, e só então o núcleo vai se enchendo.
            float andou = fract(fase + uFase) - SAI;
            float quer = 0.0, ponta = 1.0;
            // Molde: umas poucas partículas vão na frente e desenham só a borda de um
            // núcleo pequeno. Os filamentos chegam depois, para crescê-lo e preenchê-lo.
            bool molde = h2.z < 0.10;
            if (uAvanco > 0.0 && molde && andou > CHEGA - SAI) quer = 1.0;
            if (uLigado > 0.5 && andou > 0.0 && andou < uAvanco) {
                float v = min(andou / (CHEGA - SAI), 1.0);
                quer  = mix(v, v * v * (3.0 - 2.0 * v), 0.55);
                ponta = smoothstep(0.0, 0.05 * (1.0 - smoothstep(0.20, 0.30, uAvanco)) + 1e-4, uAvanco - andou);
            }

            bool  salta = uReinicia > 0.5 || gl_FragCoord.y > uLinhasNovas;
            float op = salta ? 0.0 : V.w, opAlvo = 1.0;
            if (uReinicia > 0.5) op = 1.0;
            // Trocar casca ↔ núcleo sem passar pela ponte: some aqui, reaparece lá.
            // (Com a conexão rompida NÃO salta: volta voando e vira névoa.)
            if (!salta && uLigado > 0.5 && abs(quer - P.w) > 0.25) {
                opAlvo = 0.0;
                if (op < 0.04) salta = true; else quer = P.w;
            }
            float s = quer;
            // conexão rompida: w deixa de ser etapa e vira "memória" de quem veio da ponte
            float volta = uLigado > 0.5 ? 0.0 : smoothstep(0.02, 0.35, P.w);
            float etapa = uLigado > 0.5 ? s : (salta ? 0.0 : P.w * exp(-uDt * 1.1));
            float sj = clamp(s + (h2.z - 0.5) * 0.10 * smoothstep(0.0, 0.15, s) * smoothstep(1.0, 0.85, s), 0.0, 1.0);  // borra a boca do funil

            // ── a seda: dobra a esfera sobre si mesma ──────────────────────
            // Onde a superfície dobra, as partículas se acumulam numa linha
            // brilhante (cáustica): são esses os filamentos.
            // Casca e núcleo têm desenho e relógio próprios (a casca corre mais). Cada
            // partícula troca de um para o outro num ponto só seu da ponte, então a
            // passagem é gradual e o cálculo continua sendo um só.
            bool  noNucleo = s > mix(0.3, 0.7, h2.x);
            vec3  dna = noNucleo ? uPadrao + vec3(1.7, -0.9, 1.2) : uPadrao;
            float t   = noNucleo ? uTempo : uTempo * uRitmo;
            // Uma parte quase não se dobra: é ela que fecha o contorno fino.
            float seda  = mix(uSeda, max(uSeda, 7.0), smoothstep(0.5, 1.0, s));   // núcleo sempre nítido, mesmo com a casca esfumaçada
            float dobra = (h2.y < 1.05 / seda ? 0.22 : 1.0) * mix(1.0, 0.66, uCalma) * mix(1.0, uFios, s);
            vec3 q = normalize(S + 1.25 * dobra * ruido(S * 1.05 + dna + vec3(0.0, t * 0.085, 0.0)));
            q = normalize(q + 0.40 * dobra * ruido(q * 2.3 + dna.yzx - vec3(t * 0.11, 0.0, 0.0)));
            vec3 lento = ruido(q * 0.95 + dna.zxy + 5.0 + vec3(0.0, 0.0, t * 0.07));
            vec3 veu   = ruido(q * 1.75 + dna + 11.0 + vec3(t * 0.10, 0.0, 0.0));
            float solta = pow(h.x, seda) * (molde ? 0.5 : 1.0);   // maioria ~0 (seda); poucas ~1 (fumaça)

            // ── posição-alvo ───────────────────────────────────────────────
            float raio  = membrana(sj);
            float dRaio = (membrana(min(sj + 0.01, 1.0)) - membrana(max(sj - 0.01, 0.0)))
                        / (min(sj + 0.01, 1.0) - max(sj - 0.01, 0.0));
            float incl  = dRaio / max(uDist, 0.005);
            float ca    = clamp(-incl, -0.62, 0.62);
            float ao    = dot(q, uEixo);
            vec3  perp  = q - uEixo * ao;  perp /= max(length(perp), 1e-3);
            // Enquanto o núcleo se forma, a ponte corre em fios torcidos; quando ele fica
            // pronto, os fios se soltam na superfície lisa de sempre.
            if (s > 0.0 && uCobre < 1.0) {
                vec3  lado = vec3(-uEixo.y, uEixo.x, 0.0);
                float volta1 = atan(perp.z, dot(perp, lado));
                float junta = 0.92 * smoothstep(0.0, 0.5, 1.0 - uCobre) * smoothstep(0.02, 0.25, s);
                volta1 += junta / 5.0 * sin(5.0 * volta1 + 9.0 * s - 2.2 * uTempo + 7.0 * lento.y);
                perp = lado * cos(volta1) + vec3(0.0, 0.0, sin(volta1));
            }
            vec3  anel  = ca * uEixo + sqrt(1.0 - ca * ca) * perp;
            float anelar  = step(h2.x, smoothstep(1.4, 2.6, uDist));   // perto demais não há tubo, só esferas aninhadas
            float naPonte = anelar * smoothstep(1.0, 0.6, abs(incl)) * (1.0 - smoothstep(0.84, 1.0, s)) * smoothstep(0.0, 0.02, s);
            // Núcleo em formação. O molde é um laço de seda visto de frente (só a borda),
            // que se abre em esfera. Sobre ele, a superfície se estende a partir de onde os
            // filamentos entram e vai dando a volta, em fiapos desiguais, até fechar.
            if (s > 0.5 && molde) q = normalize(mix(S, q, mix(0.65, 1.0, uMolde)) * vec3(1.0, 1.0, uMolde));
            else if (s > 0.5 && uCobre < 1.0) {
                float fiapo = 1.3 * veu.y + 0.9 * lento.y + 0.5 * (h.y - 0.5);
                float ang = acos(clamp(-ao, -1.0, 1.0)) * clamp(uCobre + fiapo * (1.0 - uCobre), 0.05, 1.0);
                q = perp * sin(ang) - uEixo * cos(ang);
            }
            vec3  dir   = normalize(mix(q, anel, naPonte));

            float dentro = mix(1.0, pow(h.z, 0.4), step(h.y, uRecheio) * smoothstep(0.8, 1.0, s) * (molde ? uMolde : 1.0));
            float crista = max(0.0, lento.z - 0.09) * mix(1.15, 0.45, uCalma) * (1.0 - naPonte);
            vec3  alvo = uEixo * (uDist * sj)
                       + raio * dentro * dir * (1.0 + crista * h.z * sqrt(h.z))
                       + raio * (veu * solta * 0.55 + (h2 - 0.5) * (0.006 + 0.07 * solta));
            if (molde && s > 0.5) alvo += raio * 0.75 * (1.0 - uMolde) * lento;   // o laço ondula, não é um círculo perfeito

            // quem está do lado de lá não atravessa a esfera à vista: dissolve
            float cruza = smoothstep(0.0, 0.05, s) * (1.0 - smoothstep(0.22, 0.40, s)) * smoothstep(0.35, -0.25, ao);
            opAlvo *= 1.0 - cruza;
            // orbes sobrepostas: quase não há caminho a percorrer, então a ponte se apaga
            opAlvo *= mix(1.0, mix(0.10, 1.0, smoothstep(0.3, 2.4, uDist)), smoothstep(0.02, 0.15, s) * smoothstep(1.0, 0.9, s));
            opAlvo *= ponta;                          // a ponta do tentáculo esmaece enquanto ele cresce
            // Feixes mais densos presos às próprias partículas: ao andar pela ponte, deixam
            // ver os filamentos correndo para dentro do núcleo.
            float feixe = sin(69.115 * fase + 11.0 * lento.y) * sin(43.982 * fase + 9.0 * veu.y);   // 11 e 7 voltas inteiras: emenda no fim do ciclo
            opAlvo *= 1.0 + 0.75 * feixe * smoothstep(0.03, 0.20, s) * smoothstep(1.0, 0.85, s);

            // ── mola amortecida ────────────────────────────────────────────
            vec3 pos = P.xyz * uEscala - uDesloc, vel = V.xyz;
            if (salta) { pos = alvo; vel = vec3(0.0); }
            else {
                // rigidez varia suavemente pela superfície: umas regiões seguem a
                // janela, outras ficam para trás → a casca estica em "bicos"
                // (conectada, a ponte segura a forma)
                vec3  falta = alvo - pos;
                float longe = min(length(falta), 1.4);
                float k = mix(44.0, 90.0, uLigado) * exp(lento.x * mix(2.6, 1.5, uLigado)) * mix(1.0, 0.8, solta);
                // ponte rompida: cada partícula volta no seu ritmo e passa do ponto → névoa
                k = mix(k, 14.0 + 30.0 * h2.x, volta);
                k = clamp(k, 10.0, 180.0);
                float c = 0.86 * sqrt(k);             // < 2·√k ⇒ passa do ponto e volta
                vec3 ac = k * falta - c * vel;
                if (longe > 0.04) ac += mix(10.0, 42.0, volta) * longe * ruido(pos * 1.6 + dna + uTempo * 0.5);
                vel += ac * uDt;
                pos += vel * uDt;
            }
            op += (opAlvo - op) * (1.0 - exp(-uDt * 7.0));

            saidaPos = vec4(pos, etapa);
            saidaVel = vec4(vel, op);
        }`;

    // ── DESENHO DAS PARTÍCULAS ─────────────────────────────────────────────
    const PONTO_VERT = `
        uniform sampler2D tPos, tVel;
        uniform vec3  uPadrao;
        uniform vec2  uTela, uCentro;             // tamanho do canvas e centro da orbe, em pixels
        uniform float uRaio, uGanho, uTempo, uDpr, uSeda, uFaiscas, uRitmo, uLuzCentro;
        flat out float vLuz;
        ${GLSL_RUIDO}
        void main() {
            ivec2 ij = ivec2(gl_VertexID % ${LARG}, gl_VertexID / ${LARG});
            vec4 P = texelFetch(tPos, ij, 0), V = texelFetch(tVel, ij, 0);

            // claro de um lado, quase vazio do outro, e isso vai girando devagar
            // (o núcleo não tem lado apagado: fica sempre iluminado)
            float t = P.w < 0.5 ? uTempo * uRitmo : uTempo;
            float mancha = ruido(P.xyz * 0.85 + uPadrao.yzx + 2.0 + vec3(0.0, t * 0.06, 0.0)).x;
            float nucleo = smoothstep(0.80, 1.0, P.w);
            float ponte = smoothstep(0.05, 0.25, P.w) * smoothstep(1.0, 0.90, P.w);
            float luz = V.w * uGanho * mix(mix(mix(0.32, 0.90, nucleo), 1.70, smoothstep(-0.26, 0.30, mancha)), 1.25, ponte);
            luz *= mix(1.0, uLuzCentro, nucleo);
            luz *= 1.0 + 0.22 * clamp(P.z, -1.0, 1.0);

            // fumaça = pontos maiores e mais fracos (mesma luz total, sem granulado)
            float solta = pow(acaso(uvec3(ij, 17)).x, mix(uSeda, max(uSeda, 7.0), nucleo));
            float tam = (2.0 + 4.5 * sqrt(solta)) * mix(1.0, uDpr, 0.5) * mix(1.0, 1.3, nucleo);
            luz *= 4.0 / (tam * tam);

            // faíscas: pouquíssimas partículas brilham sozinhas e piscam
            vec3 h = acaso(uvec3(ij, 91));
            if (h.x < uFaiscas) {
                float pisca = pow(0.5 + 0.5 * sin(uTempo * (0.6 + 2.2 * h.y) + 40.0 * h.z), 5.0);
                luz += V.w * uDpr * uDpr * 0.85 * pisca;
                tam = 2.6 * uDpr;
            }
            vLuz = luz;
            gl_PointSize = tam;
            vec2 px = uCentro + vec2(P.x, -P.y) * uRaio;
            gl_Position = luz < 1e-6 ? vec4(2.0, 2.0, 2.0, 1.0)
                                     : vec4(px.x / uTela.x * 2.0 - 1.0, 1.0 - px.y / uTela.y * 2.0, 0.0, 1.0);
        }`;

    const PONTO_FRAG = `
        uniform vec3 uCor;
        flat in float vLuz;
        out vec4 cor;
        void main() {
            // distribui a luz pelos pixels vizinhos: movimento liso, sem "pular" pixel
            vec2 d = 1.0 - abs(gl_PointCoord * 2.0 - 1.0);
            cor = vec4(uCor * (vLuz * d.x * d.y), 1.0);
        }`;

    // ── ACABAMENTO ─────────────────────────────────────────────────────────
    // A curva exponencial por canal é o que faz o filamento denso clarear para um
    // verde quase branco, enquanto a fumaça fica verde-escura. A saída é transparente
    // onde não há luz: a grade e os pontos do site aparecem por trás.
    const ACABAMENTO = `
        uniform sampler2D tLuz;
        uniform float uNitidez, uGrao, uGlow;
        out vec4 cor;
        float maior(vec3 v) { return max(v.r, max(v.g, v.b)); }
        void main() {
            // Poucas partículas por pixel = granulado; borrar tudo = imagem embaçada.
            // Então cada pixel decide: se o contraste com a vizinhança passa do ruído
            // esperado para esta quantidade de partículas, é traço de verdade (fica
            // nítido e reforçado); se não passa, é só grão numa folha lisa (alisa).
            vec2 px = 1.0 / vec2(textureSize(tLuz, 0)), uv = gl_FragCoord.xy * px;
            vec3 nitido = textureLod(tLuz, uv, 0.0).rgb, perto = vec3(0.0), media = vec3(0.0);
            float peso = 0.0;
            for (int i = 0; i < 4; i++)              // média de 3×3 (pesos 1-2-1)
                perto += 0.25 * textureLod(tLuz, uv + (vec2(i % 2, i / 2) - 0.5) * px, 0.0).rgb;
            for (int i = 0; i < 16; i++) {           // média de 7×7 (cada leitura cai entre 4 pixels)
                vec2 o = vec2(i % 4, i / 4) - 1.5;
                o = sign(o) * mix(vec2(0.5), vec2(2.5), step(1.0, abs(o)));
                float w = exp(-dot(o, o) / 6.0);
                media += w * textureLod(tLuz, uv + o * px, 0.0).rgb;
                peso += w;
            }
            media /= peso;
            float ruido  = sqrt(maior(media) * uGrao / 7.0) + 0.003;
            float sinal  = abs(maior(perto) - maior(media)) / ruido;
            float faisca = smoothstep(3.5, 7.0, maior(nitido) / (maior(media) + 0.02));
            vec3 folha = mix(media, perto, smoothstep(0.06, 0.30, maior(media)));
            vec3 fino  = mix(perto, nitido, 0.35);                              // linha contínua, sem pontilhado
            vec3 traco = fino + uNitidez * max(fino - media, 0.0);              // só clareia: escurecer criaria halo
            vec3 luz = mix(folha, traco, smoothstep(0.5, 1.8, sinal));
            luz = max(luz, faisca * nitido);

            // halo: a própria imagem, cada vez menor e mais borrada
            vec3 halo = vec3(0.0);
            for (int n = 1; n <= 3; n++) {
                vec2 o = 0.75 * exp2(float(n)) * px;
                float l = float(n);
                halo += textureLod(tLuz, uv + o, l).rgb + textureLod(tLuz, uv - o, l).rgb
                      + textureLod(tLuz, uv + vec2(o.x, -o.y), l).rgb + textureLod(tLuz, uv + vec2(-o.x, o.y), l).rgb;
            }
            luz += uGlow * 1.3 * halo / 12.0;

            vec3 c = 1.0 - exp(-luz);
            float m = maior(c);
            c = mix(c, vec3(m), 0.30 * m * m);       // o mais denso puxa para o branco
            vec3 p = fract(gl_FragCoord.xyx * vec3(0.1031, 0.1030, 0.0973));
            p += dot(p, p.yzx + 33.33);
            c = max(vec3(0.0), c + (fract((p.x + p.y) * p.z) - 0.5) / 255.0 * smoothstep(0.0, 0.01, m));   // evita degraus nas sombras
            cor = vec4(c, maior(c));
        }`;

    // ═══ GPU ═══════════════════════════════════════════════════════════════
    let gl = null, pronto = false, perdido = false;
    let FORMATO, fisica, ponto, acabamento;
    let luzTex = null, luzFbo = null, W = 0, H = 0;

    function programa(vert, frag) {
        const p = gl.createProgram();
        for (const [tipo, fonte] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
            const s = gl.createShader(tipo);
            gl.shaderSource(s, '#version 300 es\nprecision highp float; precision highp int; precision highp sampler2D;' + fonte);
            gl.compileShader(s);
            gl.attachShader(p, s);
        }
        gl.linkProgram(p);
        return { p, u: null };
    }
    function finalizar(prog) {
        if (!gl.getProgramParameter(prog.p, gl.LINK_STATUS)) {
            const motivo = gl.getAttachedShaders(prog.p).map(s => gl.getShaderInfoLog(s)).join('\n') + gl.getProgramInfoLog(prog.p);
            throw new Error('orbe: shader não compilou\n' + motivo);
        }
        prog.u = {};
        for (let i = gl.getProgramParameter(prog.p, gl.ACTIVE_UNIFORMS) - 1; i >= 0; i--) {
            const nome = gl.getActiveUniform(prog.p, i).name;
            prog.u[nome] = gl.getUniformLocation(prog.p, nome);
        }
        gl.useProgram(prog.p);
        ['tPos', 'tVel', 'tLuz'].forEach(n => { if (prog.u[n]) gl.uniform1i(prog.u[n], n === 'tVel' ? 1 : 0); });
    }
    function envia(prog, valores) {
        gl.useProgram(prog.p);
        for (const nome in valores) {
            const l = prog.u[nome], v = valores[nome];
            if (l === undefined) continue;
            if (typeof v === 'number') gl.uniform1f(l, v);
            else if (v.length === 2) gl.uniform2f(l, v[0], v[1]);
            else gl.uniform3f(l, v[0], v[1], v[2]);
        }
    }
    function textura(formato, w, h, niveis, filtro) {
        const t = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.texStorage2D(gl.TEXTURE_2D, niveis, formato, w, h);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, niveis > 1 ? gl.LINEAR_MIPMAP_LINEAR : filtro);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filtro);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        return t;
    }
    function criarEstado(formato) {
        const pos = textura(formato, LARG, ALT, 1, gl.NEAREST), vel = textura(formato, LARG, ALT, 1, gl.NEAREST);
        const fbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, pos, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, vel, 0);
        gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
        return { pos, vel, fbo, ok: gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE };
    }
    function apagarEstado(e) { gl.deleteFramebuffer(e.fbo); gl.deleteTexture(e.pos); gl.deleteTexture(e.vel); }

    function ajustarTela() {
        const dpr = Math.min(devicePixelRatio || 1, toque ? 1.5 : 2);
        const w = Math.max(1, Math.round(tela.clientWidth * dpr)), h = Math.max(1, Math.round(tela.clientHeight * dpr));
        if (w === W && h === H && luzTex) return;
        W = tela.width = w;  H = tela.height = h;
        if (luzTex) { gl.deleteTexture(luzTex); gl.deleteFramebuffer(luzFbo); }
        luzTex = textura(gl.RGBA16F, W, H, Math.min(4, 1 + Math.floor(Math.log2(Math.max(W, H)))), gl.LINEAR);
        luzFbo = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, luzFbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, luzTex, 0);
    }

    // Prepara tudo sem travar a página: os shaders compilam em paralelo, e só
    // depois de prontos é que a animação começa.
    function montarGL() {
        pronto = false; luzTex = luzFbo = null;
        const paralelo = gl.getExtension('KHR_parallel_shader_compile');
        const f32 = gl.getExtension('EXT_color_buffer_float');
        if (!f32 && !gl.getExtension('EXT_color_buffer_half_float')) return desistir();
        FORMATO = gl.RGBA16F;
        if (f32) { const teste = criarEstado(gl.RGBA32F); if (teste.ok) FORMATO = gl.RGBA32F; apagarEstado(teste); }
        gl.bindVertexArray(gl.createVertexArray());
        gl.blendFunc(gl.ONE, gl.ONE);
        const lista = [fisica, ponto, acabamento] =
            [programa(TELA_CHEIA, FISICA), programa(PONTO_VERT, PONTO_FRAG), programa(TELA_CHEIA, ACABAMENTO)];
        (function esperar() {
            if (perdido) return;
            if (paralelo && !lista.every(p => gl.getProgramParameter(p.p, paralelo.COMPLETION_STATUS_KHR))) return void setTimeout(esperar, 30);
            try { lista.forEach(finalizar); } catch (e) { console.warn(e.message); return desistir(); }
            ajustarTela();
            pronto = true;
        })();
    }

    // ═══ ORBES ═════════════════════════════════════════════════════════════
    // Quanto do ciclo (em voltas) os filamentos já percorreram "seg" segundos depois de
    // a conexão começar: correm até a outra orbe, enchem o núcleo e seguem no ritmo normal.
    function avancoDaPonte(seg) {
        const viagem = CHEGA - SAI, morada = 1 - CHEGA, ritmo = morada / FORMACAO;
        if (seg < TENTACULO) {
            const fim = Math.min(ritmo, viagem / TENTACULO), inicio = 2 * viagem / TENTACULO - fim;
            return inicio * seg + (fim - inicio) / (2 * TENTACULO) * seg * seg;   // sai rápido e chega já no ritmo
        }
        const cheio = seg - TENTACULO;
        return cheio < FORMACAO ? viagem + ritmo * cheio : viagem + morada + (cheio - FORMACAO) / CICLO;
    }

    class Orbe {
        constructor(slot) {
            this.slot   = slot;
            this.modelo = ORBES[slot % ORBES.length];
            this.padrao = [3.1 + slot * 9.7, 7.7 + slot * 5.3, 1.3 + slot * 12.1];
            this.x = this.y = this.rol = 0;     // centro (px de tela, y para baixo) e rolagem da página dela
            this.antes  = null;                 // os mesmos valores no quadro anterior
            this.raio   = 0;
            this.eixo   = [1, 0];               // direção do parceiro (y para cima)
            this.par    = null;                 // id da orbe para onde esta escoa
            this.ligadoEm = 0;                  // quando essa conexão começou (relógio comum às janelas)
            this.ligadoHa = 0;
            this.idade  = 0;
            this.calma  = 0;                    // conectada, a orbe se aquieta aos poucos
            this.vida   = 1;                    // cai a 0 quando a janela dela fecha
            this.reinicia = true;
            this.linhas = 0;
            this.ganho  = 0;
            this.estados = [criarEstado(FORMATO), criarEstado(FORMATO)];
        }

        passo(dt, tempo, linhas, par) {
            let dist = 1;
            if (par) {
                const dx = par.x - this.x, dy = this.y - par.y, d = Math.hypot(dx, dy);
                // com as orbes quase concêntricas a direção perde o sentido: segura a última
                if (d > 1) {
                    const f = this.ligadoHa === 0 ? 1 : suave(4, 0.35 * this.raio, d), e = this.eixo;
                    e[0] += (dx / d - e[0]) * f;
                    e[1] += (dy / d - e[1]) * f;
                    const n = Math.hypot(e[0], e[1]);
                    if (n < 0.01) { e[0] = dx / d; e[1] = dy / d; } else { e[0] /= n; e[1] /= n; }
                }
                dist = d / this.raio;
                this.ligadoHa += dt;
            } else this.ligadoHa = 0;

            const seg    = par ? Math.max(0, (Date.now() - this.ligadoEm) / 1000 - 0.6) : 0;   // espera a orbe nova surgir
            const avanco = avancoDaPonte(seg);
            const cheio  = limita((avanco - (CHEGA - SAI)) / (1 - CHEGA), 0, 1);               // 0 = ninguém chegou … 1 = completo
            const inicial = NUCLEO_INICIAL * (0.85 + 0.15 * suave(0, TENTACULO, seg));         // já surge crescendo de leve
            this.calma += ((par ? 1 : 0) - this.calma) * (1 - Math.exp(-dt * 1.2));

            const a = this.antes || { x: this.x, y: this.y, rol: this.rol, raio: this.raio };
            const rolou = (this.rol - a.rol) * (1 - ROLAGEM);     // a página carrega a orbe; só uma fração vira balanço
            const [de, para] = this.estados;
            gl.bindFramebuffer(gl.FRAMEBUFFER, para.fbo);
            gl.viewport(0, 0, LARG, linhas);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, de.vel);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, de.pos);
            envia(fisica, {
                uDt: dt, uTempo: tempo, uLinhasNovas: this.linhas, uReinicia: this.reinicia ? 1 : 0,
                uEscala: a.raio / this.raio,
                uDesloc: [(this.x - a.x) / this.raio, (a.y - this.y - rolou) / this.raio, 0],
                uEixo: [this.eixo[0], this.eixo[1], 0], uPadrao: this.padrao,
                uDist: dist, uRb: par ? par.raio / this.raio : 1,
                uLigado: par ? 1 : 0, uCalma: this.calma,
                uFase: (tempo / CICLO + avanco - seg / CICLO) % 1, uAvanco: avanco,
                uNucleo: inicial + (1 - inicial) * Math.pow(cheio, 0.8),   // cresce junto com a quantidade que chegou
                uMolde: 0.16 + 0.84 * suave(0.10, 0.85, cheio),
                uCobre: 0.35 + 0.65 * suave(0, 0.75, cheio),
                uSeda: this.modelo.seda, uRecheio: this.modelo.recheio, uFios: this.modelo.fios, uRitmo: VELOCIDADE
            });
            gl.drawArrays(gl.TRIANGLES, 0, 3);
            this.estados.reverse();
            this.antes = { x: this.x, y: this.y, rol: this.rol, raio: this.raio };
            this.reinicia = false;
            this.linhas = linhas;
        }

        desenhar(tempo, origem, porPx) {
            const e = this.estados[0], n = LARG * this.linhas, r = this.raio * porPx;
            // luz por partícula ∝ área/quantidade: o brilho não muda com o tamanho nem com a qualidade
            this.ganho = BRILHO * (1 + 0.3 * this.calma) * r * r / n;
            const surge = suave(0, 0.8, this.idade) * Math.max(0, this.vida);
            gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, e.vel);
            gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, e.pos);
            envia(ponto, {
                uPadrao: this.padrao, uTela: [W, H],
                uCentro: [(this.x - origem.x) * porPx, (this.y - origem.y) * porPx],
                uRaio: r, uGanho: this.ganho, uTempo: tempo, uDpr: limita(porPx, 1, 2),
                uSeda: this.modelo.seda, uRitmo: VELOCIDADE, uLuzCentro: LUZ_CENTRO * this.modelo.luz,
                uFaiscas: 350 / n * Math.min(1, r / 230),
                uCor: this.modelo.cor.map(c => c * surge)
            });
            gl.drawArrays(gl.POINTS, 0, n);
        }

        descartar() { this.estados.forEach(apagarEstado); }
    }

    // ═══ QUALIDADE AUTOMÁTICA ══════════════════════════════════════════════
    // Se o quadro demora, simula e desenha menos partículas; com folga, volta a
    // subir. Se cortar não adiantou (ex.: economia de energia travando em 30 fps),
    // o gargalo não é aqui: devolve a qualidade e espera cada vez mais para retentar.
    const MINIMO = 0.12;
    const ql = { atual: 1, teto: 1, ms: [], desde: 0, antes: null, pausa: 30000 };
    const medirDesde = quando => { ql.desde = quando; ql.ms.length = 0; };
    function regularQualidade(ms, agora, voltou) {
        if (!ql.desde) return medirDesde(agora + 1200);          // a partida é sempre lenta: não conta
        if (voltou) return medirDesde(agora);                    // a janela estava coberta: também não
        if (ms > 1500) {                                         // sem aceleração de vídeo: corta já
            ql.atual = Math.max(MINIMO, ql.atual * 0.35);
            return medirDesde(agora);
        }
        const t = agora - ql.desde;
        if (t < 400) return;                                     // pausa, ou o tranco logo após cada troca
        ql.ms.push(ms);
        if (t < 1600) return;
        const tipico = ql.ms.sort((a, b) => a - b)[ql.ms.length >> 1];   // mediana: ignora engasgos
        let espera = 0;
        if (ql.antes && tipico > ql.antes.tipico * 0.92) {
            ql.atual = ql.teto = ql.antes.atual;
            ql.antes = null;
            espera = ql.pausa;
            ql.pausa *= 4;
        } else if (tipico > 24 && ql.atual > MINIMO) {
            ql.antes = { tipico, atual: ql.atual };
            ql.teto  = Math.max(MINIMO, ql.atual * 0.9);
            ql.atual = Math.max(MINIMO, ql.atual * limita(20 / tipico, 0.35, 0.65));
        } else {
            ql.antes = null;
            if (tipico < 18) ql.atual = Math.min(ql.teto, ql.atual * 1.1);
        }
        medirDesde(agora + espera);
    }

    // ═══ LOOP PRINCIPAL ════════════════════════════════════════════════════
    const orbes = new Map();        // id da janela → Orbe
    let ultimo = 0, voltou = true, limpo = true;
    let mexeu = 0, solta = 0;       // últimos instantes em que algo se moveu / em que uma ponte se rompeu
    let retrato = '';

    // Retângulo do canvas que pode ter luz neste quadro (ou null, se nada está à vista)
    function areaAcesa(origem, porPx, agora) {
        const agitado = agora - mexeu < 900 || agora - solta < 3500, margem = agitado ? 4 : 2.2;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        const inclui = o => {
            const x = (o.x - origem.x) * porPx, y = (o.y - origem.y) * porPx, m = o.raio * porPx * margem;
            x0 = Math.min(x0, x - m); x1 = Math.max(x1, x + m);
            y0 = Math.min(y0, y - m); y1 = Math.max(y1, y + m);
        };
        for (const o of orbes.values()) inclui(o);
        x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
        x1 = Math.min(W, Math.ceil(x1));  y1 = Math.min(H, Math.ceil(y1));
        return x1 > x0 && y1 > y0 ? { x: x0, y: H - y1, w: x1 - x0, h: y1 - y0 } : null;
    }

    function quadro(agora) {
        requestAnimationFrame(quadro);
        if (!pronto || perdido || fechando) return;

        const outras = lerOutras();
        negociar(outras);
        const minha = { ...eu, ...minhaPosicao() };
        publicar();
        const vivas = outras.concat(minha).sort((a, b) => a.birth - b.birth || (a.id < b.id ? -1 : 1));

        // Algo se mexeu? Então acompanha a taxa do monitor; em repouso, ~60 quadros bastam.
        const foto = vivas.map(w => [w.id, Math.round(w.x), Math.round(w.y), Math.round(w.r)].join()).join('|');
        if (foto !== retrato) { retrato = foto; mexeu = agora; }
        const ms = agora - ultimo;
        if (ms < (agora - mexeu > 1200 ? 13 : 1)) return;

        // ── orbes acompanham as janelas vivas ──────────────────────────────
        const reiniciar = voltou || ms > 1500;      // nada de assistir às partículas correndo atrás do atraso
        const dt = Math.min(ms / 1000, 1 / 24);
        for (const w of vivas) {
            let o = orbes.get(w.id);
            if (o && o.slot !== w.slot) { o.descartar(); orbes.delete(w.id); o = null; }
            if (!o) { o = new Orbe(w.slot); orbes.set(w.id, o); }
            o.x = w.x; o.y = w.y; o.rol = w.rol || 0;
            const r = w.r * o.modelo.raio;
            o.raio = o.raio && !reiniciar ? o.raio + (r - o.raio) * (1 - Math.exp(-dt * 8)) : r;
            if (reiniciar) o.reinicia = true;
        }
        for (const [id, o] of orbes) {
            const viva = vivas.some(w => w.id === id);
            o.idade += dt;
            o.vida = viva ? Math.min(1, o.vida + dt * 3) : o.vida - dt * 2.8;
            if (o.vida <= 0) { o.descartar(); orbes.delete(id); }
        }

        // ── cada orbe escoa para a próxima, em anel ────────────────────────
        // Com duas janelas: uma dentro da outra, nos dois sentidos.
        vivas.forEach((w, i) => {
            const prox = vivas.length > 1 ? vivas[(i + 1) % vivas.length] : null;
            const o = orbes.get(w.id), par = prox ? prox.id : null;
            if (par === o.par) return;
            if (o.par) solta = agora;
            // Viu o par surgir: a conexão começa agora. Chegou depois (acabou de abrir ou
            // estava coberta): entra no ponto em que ela já está nas outras janelas.
            o.ligadoEm = !prox ? 0 : o.linhas === 0 || reiniciar ? Math.max(w.birth, prox.birth) : Date.now();
            o.par = par;
            mexeu = agora + 5000;                   // a formação do núcleo merece todos os quadros
        });

        // ── nada à vista (página rolada): não gasta a placa ────────────────
        const origem = origemDaPagina(), porPx = W / tela.clientWidth / zoom;
        const area = areaAcesa(origem, porPx, agora);
        if (!area) {
            if (!limpo) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); limpo = true; }
            voltou = true;                          // ao voltar, aparece já no lugar
            ultimo = agora;
            return;
        }
        regularQualidade(ms, agora, voltou);
        voltou = false; limpo = false; ultimo = agora;
        const tempo = (Date.now() - eu.epoca) / 1000;

        // ── física ─────────────────────────────────────────────────────────
        gl.disable(gl.BLEND);
        for (const o of orbes.values()) {
            const r = o.raio * porPx, ideal = DENSIDADE * r * r / LARG * ql.atual * Math.min(1, 2 / orbes.size);
            const linhas = limita(Math.ceil(ideal / 32) * 32, 32, ALT);
            // (uma orbe que está sumindo guarda o par, e com ele a forma, até apagar;
            //  a que ficou perde o par na hora e recolhe a ponte)
            o.passo(dt, tempo, linhas, orbes.get(o.par) || null);
        }

        // ── luz ────────────────────────────────────────────────────────────
        gl.bindFramebuffer(gl.FRAMEBUFFER, luzFbo);
        gl.viewport(0, 0, W, H);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.BLEND);
        let grao = 0;
        for (const o of orbes.values()) { o.desenhar(tempo, origem, porPx); grao = Math.max(grao, o.ganho); }
        gl.disable(gl.BLEND);

        // ── acabamento, só na área acesa ───────────────────────────────────
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, luzTex);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(area.x, area.y, area.w, area.h);
        envia(acabamento, { uNitidez: NITIDEZ, uGrao: grao, uGlow: GLOW });
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.SCISSOR_TEST);
    }

    // ═══ PARTIDA ═══════════════════════════════════════════════════════════
    function comecar() {
        gl = tela.getContext('webgl2', {
            alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
            powerPreference: 'high-performance'
        });
        if (!gl) return desistir();
        tela.addEventListener('webglcontextlost', e => { e.preventDefault(); perdido = true; });
        tela.addEventListener('webglcontextrestored', () => { perdido = false; orbes.clear(); voltou = true; montarGL(); });

        eu.birth = eu.epoca = Date.now();
        estimarZoom();
        negociar(lerOutras());
        publicar();
        montarGL();

        // Quando uma janela fica totalmente coberta por outra, o navegador pausa o
        // requestAnimationFrame dela. O worker continua "batendo o coração", então
        // empilhar as janelas não desfaz a conexão.
        const bater = () => setInterval(publicar, 400);
        try {
            const w = new Worker(URL.createObjectURL(
                new Blob(['setInterval(() => postMessage(0), 400)'], { type: 'text/javascript' })));
            w.onmessage = publicar;
            w.onerror = bater;
        } catch (e) { bater(); }

        window.addEventListener('pagehide', () => { fechando = true; retirar(); });
        window.addEventListener('pageshow', () => { fechando = false; voltou = true; });
        document.addEventListener('visibilitychange', () => { voltou = true; publicar(); });

        let espera = 0;
        window.addEventListener('resize', () => {
            estimarZoom();
            clearTimeout(espera);
            espera = setTimeout(() => { if (pronto && !perdido) ajustarTela(); }, 120);
        });
        requestAnimationFrame(quadro);
    }

    // Não disputa com o carregamento do site: só começa quando a página está pronta
    const agendar = () => (window.requestIdleCallback || (f => setTimeout(f, 150)))(comecar, { timeout: 1200 });
    if (document.readyState === 'complete') agendar();
    else window.addEventListener('load', agendar);
})();
