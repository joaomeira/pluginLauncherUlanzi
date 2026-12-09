# Launcher para Ulanzi Studio

[![Available on Ulanzi Community Store](https://raw.githubusercontent.com/narlei/ulanzicommunitystore/main/docs/badges/ulanzi-community-store.svg)](https://ulanzicommunitystore.narlei.com)

Plugin para o **Ulanzi Studio** (Ulanzi Deck D200 e compatíveis) que abre programas pelo botão **sem precisar procurar o `.exe`**: ele lista o que está instalado no PC e você só pesquisa e clica.

- **Programas comuns**: tudo o que aparece no menu Iniciar.
- **Apps da Microsoft Store** (WhatsApp, Spotify, Calculadora…), que não têm um `.exe` para escolher.
- **Jogos da Steam**, com a capa do jogo no botão.
- **Qualquer caminho**: arquivo, pasta, `.exe` ou site.

## O botão

- Usa o **ícone do próprio programa** (ou a capa do jogo), com o nome embaixo (opcional).
- Ganha uma **borda verde** quando o programa está aberto.
- **Se já estiver aberto**: traz a janela para a frente, abre outra vez ou fecha (liga/desliga).
- **Ao segurar**: nada, fechar o programa ou forçar o fechamento.
- Programas comuns aceitam **argumentos** e **abrir como administrador**.

## Instalação

Instale pela [Ulanzi Community Store](https://ulanzicommunitystore.narlei.com) ou baixe o `br.com.meyrx.ulanzi.launcher.ulanziPlugin.zip` da [última versão](https://github.com/joaomeira/pluginLauncherUlanzi/releases/latest), extraia em `%APPDATA%\Ulanzi\UlanziDeck\Plugins\` e reinicie o Ulanzi Studio (feche pela bandeja). Só Windows.

## Desenvolvimento

- `node dev/mock.mjs` — testa sem o Ulanzi real (abre e fecha o Mapa de Caracteres do Windows).
- `node dev/store-images.mjs` — gera as imagens da loja em `resources/`.
- `powershell -ExecutionPolicy Bypass -File dev\deploy.ps1` — instala a versão do repositório no Ulanzi Studio.

## Licença

MIT. As pastas `libs` e `plugin/ulanzi-api` são do [SDK da Ulanzi](https://github.com/UlanziTechnology/UlanziDeckPlugin-SDK) e seguem a licença Apache 2.0 delas.
