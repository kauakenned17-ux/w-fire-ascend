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
