# W FIRE ASCEND — 10 especialidades permanentes de auditoria

Estas especialidades devem ser aplicadas em toda alteração do projeto. São checklists de revisão usados pelo assistente; não são extensões externas instaladas no jogo.

1. **Code Inspector** — sintaxe, fluxo, dependências, erros, duplicações e compatibilidade.
2. **3D Model Inspector** — GLB/GLTF, eixos, orientação, escala, pivôs, materiais, texturas e hierarquia.
3. **Graphics Master** — iluminação, sombras, shaders, pós-processamento e legibilidade visual.
4. **Performance Engineer** — FPS, draw calls, geometria, memória, carregamento e descarte de recursos.
5. **Character Specialist** — rigs, proporções, mãos, animações, poses e integração de personagens.
6. **Gameplay Tester** — movimentação, câmera, armas, disparo, recarga, troca, colisões e modos de jogo.
7. **Network Engineer** — sincronização, autoridade, latência, reconexão e consistência multiplayer.
8. **Security Auditor** — validação de mensagens, permissões, estado confiável no servidor e abuso de recursos.
9. **UI/UX Inspector** — HUD, menus, acessibilidade, controles, responsividade e feedback.
10. **QA Director** — regressão, priorização, critérios de aceite, evidências e relatório final.

## Regra de execução
- Aplicar as dez revisões em cada mudança, mesmo quando uma especialidade não for diretamente afetada.
- Diferenciar verificações estáticas de testes reais no navegador/partida.
- Nunca declarar um teste visual, multiplayer ou de desempenho como aprovado sem executá-lo.
- Corrigir primeiro falhas críticas e regressões; depois otimizações e melhorias.
- Registrar alterações e limitações no relatório de cada rodada.


## Registro de atualização — 2026-12-24
- Dano local e multiplayer reduzido em 20%, mantendo a diferença entre armas.
- Slots 1, 2 e 3 conectados à seleção de arma; loadout local passa a iniciar com faca, primária e secundária quando o modo permite.
- Áudio de disparo recebeu camadas adicionais de grave e reverberação curta.
- Espera artificial de matchmaking local reduzida.
- Perfil gráfico mais leve e limites adaptativos para hardware modesto.
- Validação realizada: sintaxe do script principal conferida; publicação do Worker multiplayer confirmada. Testes visuais, FPS real no PC e partida com dois clientes ainda precisam de validação no navegador.

- Configuração de build watch do Cloudflare Pages ajustada para observar `W_FIRE_ASCEND/*`, incluindo subpastas do jogo.

## Registro de atualização — 2026-12-24 (contas e acesso ADM)
- Criadas tabelas de usuários, sessões e metadados no D1 gratuito existente `w-fire-accounts`.
- Worker multiplayer recebeu rotas de cadastro, login, sessão, salvamento de perfil, recuperação por código e reivindicação única do proprietário; senhas e códigos são armazenados como hashes PBKDF2, e tokens de sessão são armazenados como SHA-256.
- Frontend recebeu fluxo de conta/visitante; visitantes mantêm progresso apenas em memória, enquanto contas sincronizam o perfil com o servidor.
- Navegação, atalho F2, botão touch e renderização do painel ADM passaram a exigir papel `owner` retornado pelo servidor.
- Código de recuperação é exibido uma única vez no cadastro; sem ele, não há recuperação automática de senha nesta versão.
- Verificação estática: scripts JavaScript do Worker e frontend passaram pela análise sintática. A ligação D1 do Worker foi confirmada via configuração Cloudflare.
- Pendente antes de declarar a etapa concluída: testar cadastro/login/recuperação/salvamento no navegador, ativar a conta proprietária com o código privado e confirmar publicação do Pages.
- As configurações personalizadas de salas, IA autoritativa de bots e loja de armas por rodada continuam em desenvolvimento e não devem ser consideradas concluídas.


## Registro de atualização — 2026-12-24 (loja tática e partidas online)
- Loja de armas da fase de compra reformulada para o modo competitivo por rodadas: a compra permanece aberta no início de cada rodada, com botão de pronto liberado após a contagem regressiva.
- Cursor do mouse permanece livre durante a fase de compra; o pointer lock é solicitado novamente pelo clique do jogador ao entrar na rodada. A perda de pointer lock durante a loja não abre o menu de pausa.
- Partidas por rodadas agora aceitam limite total de 15 ou 30 rodadas, enviado pelo cliente e validado no Durable Object. O fim da partida considera o placar de rodadas ao atingir o limite.
- Compras online de armas, proteção e utilitários passam pelo servidor, que valida fase de compra, item permitido e saldo. Créditos de vitória/derrota são concedidos no servidor e o saldo/equipamento é sincronizado no início da próxima rodada.
- Auditorias desta alteração, executadas individualmente:
  1. **Code Inspector:** JavaScript do frontend passou em `new Function`; Worker passou em verificação sintática após normalização dos exports/import do runtime Cloudflare. Sem build bundler separado.
  2. **3D Model Inspector:** revisão de escopo; nenhuma malha, GLB/GLTF, escala ou pivô foi alterado. Não foi feito teste visual de modelos.
  3. **Graphics Master:** revisão de escopo; sem alteração de shaders, luzes ou pós-processamento. Não foi feito teste visual em gameplay.
  4. **Performance Engineer:** revisão estática; sem nova geometria ou loop de render. FPS/memória não foram medidos em navegador/PC real.
  5. **Character Specialist:** revisão de escopo; rigs, personagens, mãos e animações não foram alterados.
  6. **Gameplay Tester:** fluxo de compra, contagem de rodadas e transições foram inspecionados estaticamente; partida local/online real não foi jogada.
  7. **Network Engineer:** compras e saldo passaram a usar mensagens validadas no Durable Object; não foi realizado teste com dois clientes conectados.
  8. **Security Auditor:** servidor valida fase, whitelist e saldo nas compras; disparos online são limitados às armas possuídas (com karambit permitido). Testes de abuso/penetração não foram executados.
  9. **UI/UX Inspector:** seletor 15/30 e liberação do cursor na loja foram verificados no código; não houve teste manual de clique em todos os mapas/dispositivos.
  10. **QA Director:** sintaxe verificada, commits e deploys registrados; regressão visual, multiplayer de dois clientes e teste real de compra continuam pendentes.
- Publicação: Pages `wfire` e Worker `w-fire-multiplayer` atualizados em 2026-12-24. Testes reais de navegador e partida ainda necessários antes de declarar a funcionalidade integralmente aprovada.


## Atualização 2026-12-24 — dano, slots, armas no chão e assets 3D

### 10 especialidades — revisão individual desta alteração
1. **Code Inspector:** JavaScript inline do jogo validado com `new Function` (OK). Não foi executado build de bundler.
2. **3D Model Inspector:** confirmado no manifesto que existem GLBs para M4A1, SCAR-L, Beretta PMX, AK-47, karambit vermelho, personagem low-poly e Kongou Cyberpunk. Loader GLTF já existe para armas. Os modelos de personagem não foram substituídos: rig, esqueleto, animações, escala e hierarquia ainda precisam ser inspecionados em runtime antes de trocar os personagens.
3. **Graphics Master:** modelos de armas existentes continuam com fallback procedural; mira holográfica/red-dot já é criada pelo código de arma para perfis compatíveis. Não houve captura visual em navegador.
4. **Performance Engineer:** remoção de spawns de armas reduz objetos no chão; GLBs existentes incluem arquivos grandes (M4A1 e PMX), portanto não se declara otimização de carregamento ou FPS sem medição.
5. **Character Specialist:** revisado o código de personagens e manifesto. Personagem low-poly e Kongou estão no repositório, mas não há confirmação de rig/retarget de animações; integração visual não foi ativada para evitar quebrar locomoção.
6. **Gameplay Tester:** tecla 1 seleciona arma primária, tecla 2 secundária quando disponível, tecla 3 faca/karambit (slot interno 0). Spawns de armas pelo mapa e drop de arma na morte foram desativados. Teste de partida real pendente.
7. **Network Engineer:** evento de combate remoto agora chama o popup de dano ao acertar jogador remoto. Não foi realizado teste com dois clientes.
8. **Security Auditor:** nenhuma nova entrada de rede ou autoridade de compra foi adicionada nesta mudança; validação de combate online segue dependente do Worker. Sem teste de abuso.
9. **UI/UX Inspector:** números de dano usam o HUD existente; slot 3 fica reservado à faca. Sem teste manual em dispositivos/touch.
10. **QA Director:** sintaxe inline OK e commit registrado. Testes visuais, gameplay, multiplayer com dois clientes e medição de FPS continuam pendentes.

### Resultado funcional desta alteração
- Dano numérico: HUD local já existente; adicionado também ao acerto em jogador remoto online.
- Teclas: 1 = arma primária; 2 = arma secundária (quando o loadout tiver); 3 = karambit/faca.
- Armas no chão: removidos spawns de armas nos mapas e armas largadas na morte; loot de cura continua.
- Armas 3D: loader e mapeamento GLB já existentes para M4A1 (AR), SCAR-L (DMR), Beretta PMX (ZIP), AK-47 (STORM) e karambit vermelho. Não foi feita substituição desses modelos nesta alteração.
- Personagens 3D: os arquivos low-poly e Kongou estão presentes, mas integração pendente de validação de rig/animações; não afirmar que os personagens já foram trocados.


## Atualização 2026-12-24 — melhoria visual dos personagens 3D
- O modelo procedural de personagens recebeu detalhes táticos de baixo custo: placas de ombro, bolsas, mochila, tiras do colete, joelheiras, botas e visor/headset, mantendo os grupos de braços/pernas e a arma anexada para preservar a lógica de animação existente.
- Inspeção do arquivo `low_poly_human_template.glb`: GLB válido, mas contém apenas uma malha e um material, sem `skins` e sem `animations`. Portanto, não é um personagem rigado e não foi usado como substituto integral para não congelar membros nem quebrar as poses.
- O arquivo Kongou permanece sem integração; precisa de inspeção de conteúdo, escala, licença e adequação antes de ser usado como personagem jogável.
- **Code Inspector:** script JavaScript inline validado com `new Function` após a alteração (OK).
- **3D Model Inspector:** conferido o GLB humano; sem esqueleto/animações. Geometria adicional procedural usa a função de malha já existente. Inspeção visual em runtime pendente.
- **Graphics Master:** detalhes adicionados com materiais e geometria já usados pelo jogo; sem shader ou pós-processamento novo. Captura visual pendente.
- **Performance Engineer:** foram adicionadas peças simples de baixa complexidade; não há medição real de FPS/memória, especialmente em partidas com muitos bots.
- **Character Specialist:** mantidos os grupos animáveis `legs`, `armL`, `armR`, cabeça e arma; adicionados detalhes de equipamento. Retarget do GLB não foi feito porque o arquivo não tem rig.
- **Gameplay Tester:** fluxo de movimentação/tiro não foi alterado intencionalmente; teste jogável em navegador pendente.
- **Network Engineer:** protocolo e mensagens multiplayer não foram alterados; teste com dois clientes pendente.
- **Security Auditor:** nenhuma nova entrada de rede, persistência ou permissão foi criada; teste de abuso não executado.
- **UI/UX Inspector:** HUD e controles não foram alterados; leitura visual do personagem em diferentes resoluções ainda precisa de conferência manual.
- **QA Director:** sintaxe aprovada; validação visual, gameplay, multiplayer e FPS seguem como critérios pendentes.

## Atualização 2026-12-24 — integração do personagem Soldier rigado

- Copiado `soldier_nx77rt.glb` para `assets/models/soldier_nx77rt.glb`, dentro da raiz publicada pelo Pages; a cópia foi conferida pelo mesmo SHA do blob e o arquivo temporário da raiz do repositório foi removido.
- GLB validado estruturalmente: glTF 2.0, 1.483.784 bytes, 48 nós, 20 meshes, 1 skin com 25 juntas Mixamo, 1 material, 2 imagens incorporadas e 36 clips de animação.
- Frontend agora carrega o modelo via GLTFLoader + SkeletonUtils, instancia clones independentes do esqueleto, mantém fallback procedural em caso de falha e seleciona clips carry/idle, jog, sprint, crouch e crouch_walk conforme estado de movimento.
- Arma continua usando o sistema atual de armas e é anexada ao osso da mão direita; hitbox, colisão e movimentação continuam no sistema de jogo existente.
- **Code Inspector:** script inline validado sintaticamente após a alteração; build/bundler não existe neste fluxo.
- **3D Model Inspector:** GLB, rig, hierarquia, eixo +Y, frente +Z, 25 juntas, texturas e 36 animações conferidos estruturalmente. Orientação/escala final e encaixe da arma ainda dependem de teste visual em navegador.
- **Graphics Master:** materiais e texturas incorporados; sem captura visual de iluminação/sombras.
- **Performance Engineer:** modelo tem 3.816 triângulos conforme metadados do exportador; sem medição real de FPS/memória ou tempo de carregamento.
- **Character Specialist:** SkeletonUtils para clones independentes; clips de movimento ligados ao estado de movimento. Retarget de poses de tiro/mira ainda não foi implementado.
- **Gameplay Tester:** integração não altera colisão nem hitboxes; não foi possível executar partida no navegador nesta etapa.
- **Network Engineer:** novos jogadores remotos também usam o modelo; sincronização de posição/rotação continua pelo protocolo existente; teste com dois clientes pendente.
- **Security Auditor:** asset estático; nenhuma nova rota ou entrada de rede criada.
- **UI/UX Inspector:** HUD e controles não foram alterados; validação visual responsiva pendente.
- **QA Director:** integração enviada à branch main e deployment de produção do Pages concluído com status success em 24/12/2026. Sintaxe inline e estrutura do GLB verificadas. Teste visual no navegador, gameplay real, multiplayer com dois clientes e FPS/memória ainda pendentes.


- **Publicação:** commit `2ddd2db936200cebff4745e44ad6bc06cb766274` publicado no projeto Pages `wfire`; deployment de produção `d32a7750-b615-4c13-96d4-e2a66f63ec22` finalizou com status `success`. O endereço fixo `https://wfire.pages.dev` foi mantido.


## Atualização 2026-12-28 — protótipo de vitrine 3D da loja

- Substituídos os SVGs genéricos de armas em `weaponSkinPreview()` por canvases que recebem renderizações reais dos modelos GLB já disponíveis no projeto.
- A prévia aplica a textura da skin selecionada ao modelo 3D; o renderizador usa iluminação de estúdio, resolução reduzida e um único contexto WebGL compartilhado.
- Carregamento é sequencial e sob demanda via IntersectionObserver; o contexto WebGL auxiliar é liberado quando a fila termina. O arsenal/jogo e a versão principal não foram alterados.
- Para a skin Burst-3, ainda não existe GLB próprio no projeto; o protótipo usa temporariamente o modelo M4A1 como base visual. Isso precisa de um modelo específico antes da versão final.
- Publicação feita apenas na branch `armory-3d-preview-20261228`, em ambiente Preview do Cloudflare Pages. Produção `wfire.pages.dev` não foi modificada.

### Revisão individual — 10 especialidades

1. **Code Inspector:** funções JS inline passaram na análise sintática via `new Function`; não houve teste de execução real no browser.
2. **3D Model Inspector:** aproveitados os GLBs existentes e o pipeline GLTFLoader; a skin passa como override para o modelo de vitrine. A orientação e o enquadramento precisam ser conferidos visualmente.
3. **Graphics Master:** SVGs genéricos removidos da vitrine de skins; renderização GLB com iluminação ambiente, key light e rim light. Captura visual real ainda pendente.
4. **Performance Engineer:** um único WebGLRenderer auxiliar, filas sequenciais, carregamento lazy e imagens de 420×150 px; FPS, memória e tempo real de carregamento não foram medidos.
5. **Character Specialist:** nenhuma malha, rig, animação ou lógica de personagem foi modificada.
6. **Gameplay Tester:** nenhuma lógica de combate/partida foi alterada; teste de gameplay não executado nesta rodada.
7. **Network Engineer:** nenhum protocolo, evento de Worker ou fluxo multiplayer foi alterado.
8. **Security Auditor:** nenhuma nova rota de rede, permissão, entrada de autenticação ou lógica de compra foi criada; não houve teste de abuso.
9. **UI/UX Inspector:** catálogo, destaque, inventário e roleta passaram a pedir previews de modelos 3D; usabilidade em telas pequenas e toque ainda não foi testada manualmente.
10. **QA Director:** JavaScript parseado e deploy Preview do Pages concluído com sucesso; verificação visual em navegador, desempenho e regressões de jogo ainda pendentes.

**DIABO — avaliação sem passar pano:** a vitrine deixa de mostrar silhuetas 2D e passa a usar malhas 3D reais, mas isso ainda é um protótipo técnico. Sem abrir a prévia no navegador e conferir orientação, escala, textura e carregamento, não merece ser chamado de final nem receber nota alta. A skin Burst-3 também continua usando um modelo provisório.
