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
