# W FIRE ASCEND — pipeline de assets 3D com orçamento R$ 0

## O que foi preparado nesta versão
- O estilo visual inicial foi alterado para **Realista (PBR)**, mantendo os outros estilos selecionáveis.
- Materiais do cenário no modo Real agora usam mapas compartilhados de cor, roughness e normal, com detalhe procedural leve e reutilização de textura para evitar criar centenas de materiais.
- Pisos dos mapas e da plataforma também usam mapas PBR compartilhados.
- Estrutura de pastas e manifesto prontos para receber modelos GLB/GLTF gratuitos, sem baixar conteúdo de licença desconhecida.
- `worker.js`, regras de jogo, matchmaking e demais sistemas foram preservados.

## Fluxo gratuito recomendado

### 1. Criar referências e converter para 3D
Use o [Microsoft TRELLIS.2 no Hugging Face](https://huggingface.co/spaces/microsoft/TRELLIS.2) para transformar uma imagem de referência em um modelo GLB texturizado, quando o Space estiver operacional e com cota gratuita disponível. A demonstração pode entrar em fila, ficar indisponível ou ter limites de uso; não é uma garantia de geração ilimitada.

**Prioridade de assets:**
1. Armas individuais (rifle principal, pistola, sniper).
2. Props de cenário (caixas, barris, contêineres, cobertura, postes).
3. Peças modulares de mapa (parede, porta, janela, escada).
4. Personagem completo por último: personagens exigem rig, esqueleto e animações compatíveis, não basta um GLB estático.

### 2. Completar com modelos prontos
- [Sketchfab](https://sketchfab.com/): filtrar por **Downloadable** e conferir a licença de cada modelo. Preferir CC0 ou CC BY; guardar o crédito/autoria e a licença junto do arquivo. Não presumir que todo modelo gratuito permite uso comercial.
- [Poly Haven](https://polyhaven.com/): texturas e HDRIs CC0 para superfícies e iluminação.
- [ambientCG](https://ambientcg.com/): materiais PBR CC0; conferir a página de licença e baixar resoluções adequadas ao jogo.

### 3. Preparar no Blender
Use [Blender](https://www.blender.org/) (gratuito e open source):
- aplicar transforms (Ctrl+A → Rotation & Scale);
- corrigir origem e escala em metros;
- remover faces internas e geometria escondida;
- reduzir polígonos (Decimate quando apropriado);
- manter texturas em 512–1024 px para props comuns e 1K–2K apenas para itens próximos da câmera;
- exportar GLB com materiais PBR;
- manter nome, autor, URL e licença em `assets/ASSET_CREDITS.md`.

## Pastas
- `assets/models/weapons/` — armas e acessórios.
- `assets/models/characters/` — personagens e equipamentos.
- `assets/models/environment/` — módulos de mapa e props.
- `assets/textures/` — base color, roughness, normal e AO.
- `assets/asset-manifest.json` — inventário dos assets e status de integração.

## Limites técnicos importantes
O jogo atual usa Three.js antigo empacotado localmente e ainda não inclui GLTFLoader nem modelos externos. Por isso, esta entrega prepara a organização e melhora o material PBR procedural, mas **não finge que modelos GLB já estão integrados**. A integração de cada modelo exige adicionar um loader compatível, validar escala/orientação, colisão, desempenho e fallback antes de substituir a geometria atual.

O PC de desenvolvimento é modesto: manter poucos materiais, texturas pequenas, sombras configuráveis e modelos com baixo número de triângulos. A geração TRELLIS.2 local não é recomendada nesse hardware; use a demonstração hospedada se estiver disponível.

## Regra de custo e licenças
Nenhuma chamada paga ou crédito será usada. Não adicionar asset sem verificar licença. Em caso de licença CC BY, incluir atribuição em `assets/ASSET_CREDITS.md`.
