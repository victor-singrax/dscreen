# DScreen

**Compartilhe sua tela e câmera em poucos cliques**, direto pelo navegador ou pela **Activity do Discord**. Abra uma sala, chame seus amigos e comece a transmitir pelo próprio DScreen. Quem entra pelo site na sala do mesmo canal pode assistir junto de quem abriu a Activity.

O OBS é uma opção adicional para quem já usa cenas e fontes próprias. Para transmitir pelo DScreen, basta o navegador.

## Comece aqui

**No site**

1. Abra o link da instância, digite um nick e entre ou crie uma sala.
2. Clique em **Compartilhar tela** e escolha o que mostrar. Se quiser, ligue a câmera ou o microfone.
3. Use **Copiar convite** para mandar o link aos amigos. Quem só vai assistir pode abrir o convite, digitar um nick e entrar.

**No Discord**

1. Entre no canal e abra o **DScreen** no iniciador de apps do Discord.
2. Clique em **Transmitir**. Na aba que abrir, escolha a tela ou ligue a câmera.
3. Deixe essa aba aberta e volte para o Discord. A conversa continua na call.

Veja o [guia de uso](#usar-o-dscreen) para conhecer os controles do player.

**Quer montar sua própria instância?** Vá direto para [Hospedar em um servidor](#hospedar-em-um-servidor). Depois, se quiser usar no Discord, siga o [guia da Activity](#configurar-a-activity-no-discord). O [guia do OBS](#opção-adicional-transmitir-pelo-obs) fica à parte para quem quiser usar essa opção.

## Por que eu fiz este projeto

Eu criei o DScreen como um projeto pessoal para usar com meus amigos no meu servidor do Discord. Queria que qualquer amigo pudesse abrir uma sala, compartilhar a tela em poucos cliques e continuar conversando com a galera na call. A integração com o OBS veio como alternativa para quem queria usar uma cena montada. Na minha instalação, o projeto roda numa máquina virtual da Oracle Cloud para ficar disponível 24/7. Você pode hospedar sua própria instância no provedor que quiser, em um VPS ou em um servidor seu, desde que ele tenha conectividade pública e atenda aos requisitos abaixo.

**Uso de IA.** Usei assistentes de IA durante toda a criação do DScreen, desde a concepção até a implementação, os ajustes de interface, a configuração da infraestrutura, os testes e a documentação. A ideia e as decisões sobre como eu queria usar o app partiram da minha experiência com meus amigos. O código e a documentação publicados são resultado desse processo de desenvolvimento assistido por IA.

## Sumário

- [Usar o DScreen](#usar-o-dscreen)
- [Opção adicional: transmitir pelo OBS](#opção-adicional-transmitir-pelo-obs)
- [Rodar localmente](#rodar-localmente)
- [Hospedar em um servidor](#hospedar-em-um-servidor)
- [Configurar a Activity no Discord](#configurar-a-activity-no-discord)
- [Diagnóstico](#diagnóstico)
- [Tecnologias e arquitetura](#tecnologias-e-arquitetura)
- [Licença](#licença)

## Usar o DScreen

| Recurso | Sala comum do site | Sala integrada ao Discord |
| --- | --- | --- |
| Entrar | Nick e, se configurada, senha da sala | Conta do Discord na Activity ou nick na página da sala |
| Conversar | Microfone no DScreen | Call do Discord |
| Publicar tela e câmera | Controles dentro da sala | **Transmitir** abre a aba de captura |
| Transmitir com OBS | WHIP ou RTMP | RTMP |

### Pelo navegador

1. Abra a página da instância e escolha um nick.
2. Selecione uma sala e clique em **Entrar na sala**. Para começar uma nova, use **Criar sala** e escolha se ela deve ter senha.
3. Use **Compartilhar tela** para escolher uma aba, janela ou monitor. Para incluir áudio da fonte, marque a opção correspondente no seletor do navegador, quando ela estiver disponível.
4. Use **Ligar câmera** e **Ligar microfone** conforme precisar. Para incluir áudio em uma captura de jogo ou vídeo, escolha a fonte no seletor de compartilhamento. O microfone da sala é independente desse áudio.
5. Use **Copiar convite** para compartilhar o endereço da sala. Se ela tiver senha, envie a senha separadamente.

### Na Activity do Discord

1. Abra o DScreen pelo **Iniciador de apps** no canal do Discord. Autorize o perfil básico quando solicitado.
2. Clique em **Transmitir** e permita que o Discord abra a aba de captura.
3. Na aba, clique em **Escolher tela e transmitir** ou em **Ligar câmera**. Você pode usar os dois ao mesmo tempo.
4. Mantenha a aba aberta e volte para o Discord. Para encerrar cada fonte, use o controle correspondente na aba.
5. Para compartilhar a sala com alguém que vai assistir pelo navegador, use **Abrir no navegador** e copie o endereço. A conversa continua na call do Discord. A aba de captura não usa o microfone.

No player, arraste a câmera pela alça superior e redimensione pelo canto inferior quando câmera e tela do mesmo transmissor estiverem juntas. O ajuste é de quem está assistindo. A barra inferior tem volume por transmissão, **M** alterna o mudo, **F** alterna a tela cheia onde disponível e **Preencher/Ajustar** muda o enquadramento. Quando há mais de uma transmissão, use **Múltiplas telas** para selecionar o que assistir. Se o navegador bloquear o áudio automático, use **Ativar áudio**.

O nick não é uma identidade verificada. Salas comuns protegidas exibem seu nome na lista, mas exigem senha para entrar. As salas integradas ficam acessíveis por nick no site da instância. Para uso restrito, controle o acesso à instância inteira, considerando que o proxy do Discord precisa alcançar o endereço configurado na Activity.

## Opção adicional: transmitir pelo OBS

Use esta opção se quiser transmitir uma cena do OBS para o DScreen. O administrador precisa habilitar os serviços opcionais de OBS na [hospedagem](#hospedar-em-um-servidor). As fontes da sua cena determinam o que entra na transmissão.

### WHIP para baixa latência

Disponível nas salas comuns do site. Com WHIP, o LiveKit repassa as faixas compatíveis sem transcodificação. A resolução e o bitrate enviados são definidos no OBS.

1. Entre na sala e abra **Transmitir pelo OBS**.
2. Selecione **WHIP · baixa latência** e clique em **Gerar chave**.
3. No OBS, abra **Configurações → Transmissão**, selecione o serviço **WHIP** e cole **Servidor** e **Token Bearer** nos campos correspondentes.
4. Adicione uma fonte de vídeo e as fontes de áudio que você quer enviar. Clique em **Iniciar transmissão**.

Use uma versão do OBS que ofereça WHIP. Comece com **H.264** para vídeo e com o áudio Opus da saída WHIP. Uma sugestão inicial é **2.500 kbps** para 720p30 ou **6.500 kbps** para 1080p60. Ajuste conforme sua conexão e quem vai assistir. A redução de latência depende do encoder, da rede e da reprodução. [Guia WHIP do OBS](https://obsproject.com/kb/whip-streaming-guide) · [Transcodificação no LiveKit](https://docs.livekit.io/transport/media/ingress-egress/ingress/transcode/)

### RTMP no site ou nas salas integradas

1. Abra **Transmitir pelo OBS** na sala do site ou **OBS** na Activity.
2. Selecione **RTMP**, quando houver um seletor de protocolo. Escolha **720p · 30 FPS** ou **1080p · 60 FPS** e gere a chave.
3. No OBS, em **Configurações → Transmissão**, selecione **Personalizado** e cole **Servidor** e **Chave de transmissão**.
4. Use vídeo **H.264** com **CBR** e áudio **AAC estéreo**, por exemplo, a **128 kbps**. Confirme que a resolução e os FPS de saída do OBS correspondem ao perfil escolhido.
5. Inicie a transmissão. Nas salas integradas, o mesmo vídeo aparece para os espectadores na Activity e na versão web da sala.

| Perfil | Bitrate inicial no OBS | Alvo de vídeo após a transcodificação |
| --- | ---: | ---: |
| 1280 × 720 a 30 FPS | 2.500 kbps | 1.900 kbps |
| 1920 × 1080 a 60 FPS | 6.500 kbps | 6.000 kbps |

A chave é vinculada à sala e vale por até seis horas. Para trocar de protocolo ou de perfil RTMP, pare no OBS, revogue a chave e gere outra. Guarde a chave ou o token como credencial. O exemplo usa RTMP sem TLS, portanto o envio por RTMP não é criptografado no trajeto até a instância.

## Rodar localmente

Requisitos para desenvolvimento: **Node.js 22 ou mais recente**, npm e Docker com Compose. O modo local abaixo sobe as salas comuns sem Discord e OBS. As credenciais de desenvolvimento são exclusivas de localhost.

```sh
git clone https://github.com/victor-singrax/dscreen.git
cd dscreen
cp .env.example .env
docker compose -f compose.dev.yaml up -d
npm ci
npm run dev
```

Abra **http://localhost:5173**. O Vite encaminha a API local à porta 3001, e o LiveKit fica acessível na porta 7880 da máquina de desenvolvimento.

```sh
npm test
npm run build
docker compose -f compose.dev.yaml down
```

## Hospedar em um servidor

O exemplo usa Docker Compose em **Linux** com rede do host. Use um servidor alcançável pela internet e dois nomes DNS sob seu controle. Em uma rede doméstica, confirme que você pode encaminhar as portas e receber conexões externas. A VPS ou VM pode ser da Oracle, de outro provedor ou sua. Considere CPU e saída de rede, principalmente com RTMP, que recodifica na máquina.

### 1. DNS e firewall

Crie registros para **`dscreen.example.com`** (site, API, Activity e sinalização WHIP) e **`rtc.example.com`** (sinalização WebRTC). Substitua os dois nomes em todos os arquivos de exemplo. Aponte ambos para o IP público do servidor. Se o DNS tiver opção de proxy, comece com os registros em modo **somente DNS**.

| Entrada na VM | Para quê |
| --- | --- |
| TCP 80 e 443 | HTTP/HTTPS, certificados do Caddy e WebSocket seguro |
| UDP 7882 | Mídia WebRTC do LiveKit, inclusive o WHIP sem transcodificação deste exemplo |
| TCP 7881 | Alternativa de transporte WebRTC por TCP |
| UDP 3478 | TURN/UDP do LiveKit |
| TCP 1935 | Entrada do OBS via RTMP, se habilitada |

Libere as portas necessárias no firewall da máquina e no firewall do provedor. Na Oracle, confira a **Security List** ou o **Network Security Group** associado à interface. Preserve a porta que você usa para administrar o servidor. Mantenha **3001, 6379, 7880, 18080, 18081 e 19090** fora das regras públicas. O exemplo usa WHIP sem transcodificação, com mídia recebida pelo LiveKit na porta 7882. A porta de mídia separada do Ingress é usada em outras topologias, como WHIP com transcodificação. [Portas do LiveKit](https://docs.livekit.io/transport/self-hosting/ports-firewall/) · [LiveKit Ingress em infraestrutura própria](https://docs.livekit.io/transport/self-hosting/ingress/)

### 2. Configurar a instância

Na raiz do repositório, prepare os arquivos de configuração. Execute como o usuário que fará o deploy.

```sh
umask 077
cp infra/.env.example infra/.env
cp infra/.env.discord.example infra/.env.discord
cp infra/livekit.example.yaml infra/livekit.yaml
chmod 600 infra/.env infra/.env.discord infra/livekit.yaml
sudo install -d -m 700 -o 1000 -g 1000 data
```

1. Edite `infra/.env` para apontar aos seus domínios. `API_DOMAIN` e `LIVEKIT_DOMAIN` são nomes sem protocolo. `ALLOWED_ORIGINS` usa `https://` e `LIVEKIT_URL` usa `wss://`.
2. Gere uma chave e um segredo próprios. Você pode usar `openssl rand -hex 12` para a chave e `openssl rand -hex 32` para o segredo. Use os mesmos valores em `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET` no `.env` e na seção `keys` de `infra/livekit.yaml`. Mantenha esses valores fora do Git.
3. Deixe `LIVEKIT_INTERNAL_URL=http://127.0.0.1:7880` e `ROOMS_FILE=/data/rooms.json` se usar o Compose fornecido. A API roda como UID 1000 no container e precisa escrever em `data/`.
4. Se quiser a integração com Discord, preencha o arquivo `.env.discord` conforme a seção [Developer Portal](#configurar-a-activity-no-discord). Para usar só o site, deixe as variáveis vazias.

### 3. Ativar OBS opcionalmente

Em `infra/.env`, ajuste `COMPOSE_FILE` para a combinação desejada. O Compose lê esse arquivo quando executado de dentro de `infra/`.

| Modo | Valor de `COMPOSE_FILE` |
| --- | --- |
| Site, com Activity opcional | `compose.yaml` |
| OBS nas salas comuns | `compose.yaml:compose.obs.yaml` |
| OBS nas salas comuns e nas salas integradas | `compose.yaml:compose.obs.yaml:compose.obs-discord.yaml` |

Se habilitar OBS, acrescente o conteúdo de `infra/livekit.obs.yaml.example` **uma vez** a `infra/livekit.yaml` e substitua os endereços em `rtmp_base_url` e `whip_base_url` pelo nome público do site. O endereço WHIP deve terminar em `/whip`. Em `infra/.env`, defina `OBS_WHIP_ENABLED=true` para mostrar WHIP nas salas comuns. A combinação das salas integradas também precisa do `.env.discord` preenchido.

### 4. Subir e testar

```sh
cd infra
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -fsS https://dscreen.example.com/api/health
```

O Caddy obtém os certificados HTTPS quando o domínio está acessível. Valide com duas pessoas em redes diferentes. Teste sala comum, tela com áudio, câmera e, se ativados, Activity, RTMP e WHIP. Para acompanhar o servidor, use `docker compose logs --tail=100 api caddy livekit`. Acrescente `ingress` e `obs-relay` quando esses serviços estiverem habilitados.

Faça backup de **`data/`** (salas e hashes de senhas), das configurações privadas e, se precisar preservar o estado do OBS, do volume Redis. Reiniciar a API encerra as sessões do relay em memória. Peça aos participantes para reabrir a Activity ou a aba da sala. Evite expor publicamente logs que possam conter identificadores de sessões, endereços ou credenciais temporárias.

## Configurar a Activity no Discord

### No Developer Portal

1. Abra o [Discord Developer Portal](https://discord.com/developers/applications) e crie uma aplicação em **New Application**. Escolha o nome e o ícone que você quer mostrar aos seus amigos.
2. Copie o **Application ID** em **General Information** e obtenha o **Client Secret** em **OAuth2**. No servidor, edite `infra/.env.discord`. Preencha `DISCORD_CLIENT_ID` com o ID, `DISCORD_CLIENT_SECRET` com o segredo e `DISCORD_PUBLIC_ORIGIN` com a origem pública do site, por exemplo `https://dscreen.example.com`, sem caminho. Guarde o segredo apenas no servidor.
3. Em **OAuth2 → Redirects**, registre a origem HTTPS do site e salve. A autorização da Activity é conduzida pelo Embedded App SDK.
4. Em **Activities → URL Mappings**, crie o mapeamento com **Prefix** `/` e **Target** `dscreen.example.com`, sem `https://`. O mapeamento raiz atende à página e às chamadas da API e WebSocket usadas pela Activity. Use o domínio do site, não o domínio `rtc`.
5. Em **Activities → Settings**, habilite **Enable Activities**. O Discord cria o comando de entrada padrão **Launch** ao habilitar Activities. Esse comando abre a Activity pelo iniciador de apps. [Guia de Activities do Discord](https://docs.discord.com/developers/activities/building-an-activity) · [Comando de entrada](https://docs.discord.com/developers/activities/development-guides/user-actions#setting-up-an-entry-point-command)

### Adicionar a um servidor e liberar para amigos

1. Em **Installation**, habilite **Guild Install**. Habilite também **User Install** se quiser distribuir a Activity para contas individuais.
2. Escolha **Discord Provided Link** em **Install Link**. Em **Default Install Settings**, inclua o escopo **`applications.commands`** no contexto usado. O DScreen não precisa de bot conectado nem de permissões de administrador para funcionar.
3. Abra o link de instalação, escolha adicionar ao servidor e selecione o servidor. Faça isso com a conta proprietária do servidor ou com permissão **Gerenciar servidor**.
4. Em aplicações privadas ou ainda em teste, convide os amigos pela opção de teste disponível no Portal. Instalar no servidor e poder encontrar uma Activity privada no iniciador são controles distintos do Discord. Ative o **Modo desenvolvedor** no cliente Discord se precisar acessar a área de Activities em desenvolvimento.
5. Abra a Activity no iniciador de apps de um canal do servidor e teste com outra conta que tenha acesso. O DScreen usa o perfil básico para mostrar nome e avatar e consulta o contexto do canal quando o Discord o fornece. A sala web correspondente aparece na lista do site. [Distribuição e testes de Activities](https://support-dev.discord.com/hc/en-us/articles/21204493235991-How-Can-Users-Discover-and-Play-My-Activity) · [Contextos de instalação](https://docs.discord.com/developers/resources/application#installation-context)

Se editar as credenciais depois de subir a instância, aplique as alterações com `docker compose up -d --force-recreate api`, executado dentro de `infra/`. Se o serviço `obs-relay` estiver habilitado, inclua-o no mesmo comando.

## Diagnóstico

| Sintoma | O que conferir |
| --- | --- |
| Site carrega, mas a sala fica conectando | Certificado do domínio `rtc`, porta UDP 7882, TCP 7881, endereço WSS e regras de rede do provedor. |
| OBS RTMP não conecta | Porta TCP 1935, endereço com `rtmp://`, chave ativa e serviços LiveKit, Redis e Ingress em execução. |
| OBS WHIP falha | Opção WHIP disponível no OBS, URL `https://…/whip`, Token Bearer, LiveKit com o URL-base configurado e UDP 7882 acessível. |
| OBS aparece no site, mas não na sala do Discord | Gere a chave dentro da sala integrada e confirme o overlay `compose.obs-discord.yaml` e o serviço `obs-relay`. |
| A Activity não aparece no iniciador | Confirme o comando **Launch**, contexto de instalação e acesso da conta a testes ou à versão distribuída. |
| A Activity abre em branco ou falha no login | Confira o mapeamento `/`, o certificado HTTPS, ID e segredo correspondentes, o redirecionamento OAuth2 e a configuração da API. |
| O navegador não pede permissão para a câmera | Verifique se o sistema e o navegador detectam uma câmera física ou virtual. Para usar a câmera virtual do OBS, inicie-a antes de ligar a câmera no DScreen. |
| Não dá para ouvir o vídeo | Ative o áudio no player, confira o volume da tela e confirme que a fonte de áudio foi incluída na captura ou na cena do OBS. |

## Tecnologias e arquitetura

| Camada | Tecnologias |
| --- | --- |
| Interface | React, TypeScript, Vite, CSS, ícones Lucide e fontes DM Sans e Space Grotesk |
| API | Node.js, Fastify, CORS, limites de requisição e WebSocket |
| Salas comuns | LiveKit Server, SDKs JavaScript do LiveKit, componentes React, WebRTC e TURN |
| Activity | Discord Embedded App SDK, OAuth2 e API REST do Discord |
| Mídia nas salas integradas | WebCodecs no navegador, VP8 e Opus sobre WebSocket |
| OBS | OBS Studio, RTMP ou WHIP, LiveKit Ingress e Redis |
| Ponte do OBS para o Discord | Go, SDK do LiveKit para Go, Pion WebRTC/RTP e Gorilla WebSocket |
| Hospedagem | Docker, Docker Compose e Caddy com HTTPS |
| Persistência e testes | Arquivo JSON com escrita atômica para salas, scrypt para hashes de senhas e Node Test Runner com tsx |

```text
Navegador em sala comum ─── WebRTC ────────────────────── LiveKit
OBS em sala comum ───────── WHIP ou RTMP ── Ingress ────── LiveKit
OBS em sala integrada ───── RTMP ─────────── Ingress ───── LiveKit
                                                            │
                                                   Ponte OBS em Go
                                                            │
Aba de captura ─── VP8/Opus ─── Relay WebSocket ─── Activity e navegador
```

O relay entrega o vídeo das salas integradas da mesma forma pelo site e pela Activity. A ponte em Go recebe as faixas do OBS pelo LiveKit, reagrupa os pacotes RTP e encaminha os quadros codificados para esse relay. O DScreen não implementa gravação nem criptografia de ponta a ponta. O host é responsável pela operação da própria instância e deve tratar o tráfego de mídia e os dados de sala como privados.

`src/` contém a interface. `server/` contém as salas, a autenticação da Activity e o relay. `obs-relay/` contém a ponte em Go. `infra/` contém os exemplos de hospedagem. IA foi usada no desenvolvimento do projeto. O aplicativo não depende de um serviço de IA para funcionar.

## Licença

[MIT](LICENSE). Projeto de **Victor Sales Marques**. [GitHub @victor-singrax](https://github.com/victor-singrax)
