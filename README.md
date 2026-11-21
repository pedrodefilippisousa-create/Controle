# Controle

Controle financeiro pessoal: gastos, cartões e faturas, fixos e assinaturas,
limites por categoria, metas e investimentos. Roda no navegador, funciona
offline e pode ser instalado no celular como app (PWA). Sem build: são arquivos
estáticos.

## Rodar no computador

Os módulos JS não carregam abrindo o `index.html` direto do disco; é preciso um
servidor local. Qualquer um serve:

```sh
python3 -m http.server 8765
# abra http://localhost:8765
```

No VS Code, a extensão **Live Preview** (Microsoft) faz isso sozinha:
botão direito no `index.html` → *Show Preview*.

## Publicar (para usar no celular)

O repositório é privado; o app é publicado pelo **Cloudflare Pages** (grátis,
HTTPS, aceita repositório privado e republica sozinho a cada push na `main`):

1. Em [dash.cloudflare.com](https://dash.cloudflare.com), *Workers & Pages →
   Create → Pages → Connect to Git* e autorize só o repositório `Controle`.
2. Branch `main`, *Framework preset*: **None**, *Build command*: vazio,
   *Build output directory*: `/`.
3. Abra o endereço `*.pages.dev` no celular e use *Compartilhar → Adicionar à
   Tela de Início* (iPhone) ou *Instalar app* (Android).

Ao publicar mudanças, suba o número de `VERSION` em `sw.js` para os aparelhos
pegarem a versão nova.

## Segurança

- **Onde ficam os dados:** no navegador de cada aparelho e, se a sincronização
  estiver ligada, na sua tabela do Supabase. O site publicado só tem o código.
- **Cabeçalhos (`_headers`):** o Cloudflare aplica uma Content-Security-Policy
  que só permite código do próprio site, fontes do Google e conexões com o
  Supabase; bloqueia o app dentro de iframes de outros sites e força HTTPS.
- **Supabase:** cada usuário só lê e grava a própria linha (RLS). Depois de
  criar a sua conta, desligue novos cadastros em *Authentication → Sign In /
  Providers → Allow new users to sign up*, para ninguém mais criar conta no seu
  projeto. Use uma senha que você não usa em outro lugar.
- **Backup:** exporte o .json em Ajustes de vez em quando; ele tem todos os seus
  dados, então guarde em lugar privado.

## Sincronizar entre aparelhos (opcional)

Sem configurar nada, os dados ficam só no aparelho (e no backup .json que você
exportar em Ajustes). Para sincronizar celular e computador:

1. Crie um projeto grátis em [supabase.com](https://supabase.com).
2. No **SQL Editor**, rode o conteúdo de `supabase.sql`. Ele cria a tabela e as
   regras que deixam cada usuário ver só os próprios dados.
3. Em **Project Settings → API**, copie a *Project URL* e a chave *anon public*.
4. No app, em **Ajustes → Sincronização**, cole os dois, salve e crie sua conta
   com e-mail e senha. Faça o mesmo login nos outros aparelhos.

Para não precisar colar em cada aparelho, preencha `window.APP_CONFIG` em
`config.js` antes de publicar. A chave anon é pública por natureza; quem protege
os dados é o RLS do `supabase.sql`.

Cada aparelho guarda tudo localmente e envia as mudanças 1,5 s depois de cada
edição. Se dois aparelhos editarem offline, vale a edição mais recente de cada
item, e exclusões não voltam.

## Importar extrato e fatura

Em **Lançamentos → Importar** (ou **Contas e cartões → Importar fatura**),
escolha o destino (um cartão ou uma conta) e o arquivo CSV ou OFX exportado no
app ou site do banco. A prévia mostra cada linha com a categoria sugerida; dá
para trocar a categoria (vale para o mesmo estabelecimento nas outras linhas) e
desmarcar o que não quiser.

- **Fatura de cartão:** o app escolhe a fatura pelas datas, e você pode trocar.
  Pagamentos da fatura vêm desmarcados; estornos abatem o total. Uma compra
  "2 de 5" entra como parcelada a partir da parcela 2, e as próximas já
  aparecem nas faturas futuras.
- **Extrato de conta:** pagamento de fatura vem desmarcado (ele já conta pelo
  cartão), assim como aplicações e resgates.
- **Sem duplicar:** cada linha importada fica marcada; importar o mesmo arquivo
  de novo, ou a fatura do mês seguinte com a parcela 3 de 5, não duplica nada.
- **Categorias aprendem:** quando você corrige a categoria de um
  estabelecimento, as próximas importações usam a sua escolha.

Se o arquivo vier com colunas que o app não reconhece, abra **Colunas do
arquivo** na prévia e indique qual é a data, a descrição e o valor.

## Trazer os dados do app antigo

No `controle-financeiro.html`, exporte o backup .json. Aqui, em
**Ajustes → Backup → Importar backup**, escolha o arquivo. Rendas fixas passam a contar
a partir do mês da importação, e cartões antigos recebem fechamento no dia 25 e
vencimento no dia 5 (ajuste em Contas e cartões).

## Estrutura

```
index.html, config.js, sw.js, manifest.webmanifest
css/app.css
js/main.js        rotas e casca do app
js/store.js       dados, persistência, merge entre aparelhos, importação
js/sync.js        Supabase
js/calc.js        faturas, saldos, resumo do mês, carteira
js/forms.js       formulários (folhas)
js/importer.js    leitura de CSV/OFX, sugestão de categoria, prévia
js/import-form.js tela de importação
js/ui.js          componentes compartilhados
js/views/*.js     uma tela por arquivo
js/vendor/        Preact + htm e supabase-js, embutidos para funcionar offline
```
