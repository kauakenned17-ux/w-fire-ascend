# W FIRE ASCEND — primeiro lote de disparos

Integração experimental de áudio para a branch `audio-sfx-preview-2026-12`.

## Mapeamento

| Arma do jogo | Arquivo otimizado | Gravação de origem |
|---|---|---|
| Pulse P9 | `wfa_pistol_pulse.ogg.b64` | Walther PPQ — `X_39P.wav` |
| Zip SMG | `wfa_smg_zip.ogg.b64` | PPSh — `P_30P.wav` |
| Assault AR | `wfa_rifle_ar.ogg.b64` | AR-15 — `D_32P.wav` |
| Breacher | `wfa_shotgun_breacher.ogg.b64` | Model 12 — `K_22P.wav` |
| Longbolt | `wfa_sniper_bolt.ogg.b64` | Savage 10 — `T_27P.wav` |

## Formato e desempenho

- Clipes curtos, mono, 48 kHz, OGG/Opus.
- Os cinco arquivos comprimidos somam aproximadamente 26 KB.
- Os recursos são solicitados após a primeira ativação do áudio e decodificados em memória uma única vez.
- As demais armas continuam com o sintetizador procedural atual.
- Se um arquivo não carregar ou ainda estiver carregando, o áudio procedural atual é usado como fallback.
- O carregamento não bloqueia o início da partida.

Os arquivos `.ogg.b64` guardam o conteúdo OGG em Base64 para facilitar a criação dos arquivos na branch; o cliente decodifica o conteúdo antes de criar o AudioBuffer.

## Licença — pendente

O arquivo `Prepared SFX Library.7z` enviado para esta integração não continha licença, README de direitos ou atribuição do autor. **Não mesclar esta branch na versão oficial nem distribuir/publicar estes samples** até confirmar por escrito que a biblioteca permite uso comercial e redistribuição em jogo. Registrar o autor, URL e licença confirmados em `assets/ASSET_CREDITS.md`.

## Escopo

Preview isolado. Não altera `worker.js`, gameplay, balanceamento, interface, mapas, nem os sons das outras dez armas.
